import {
  listReadingLists, getReadingListBySlug, issuesIn, hasExtras, nextListIssue,
  getListLength, findReadingListIssue, phaseIssues,
} from '../models/readingLists.js'
import type { ListLength, ReadingList } from '../readingLists/types.js'
import { ownedIssueIds } from '../models/arcs.js'
import { finishedIssueIds } from '../models/progress.js'
import { issueLabel } from '../services/issueDownload.js'
import type { PickedRowBody } from '../services/issueDownload.js'
import { storyIssueView, downloadStoryIssue } from '../services/storyIssue.js'
import { fetchSourcePage } from '../lib/comicIndexSource.js'
import type { App } from '../types.js'

interface SlugParams { slug: string }

/** The next issue in each length, by Comic Vine id, or null when you have read it all. */
function nextIn(list: ReadingList, finished: Set<number>) {
  const next = (length: ListLength) => nextListIssue(list, length, finished)?.cv ?? null
  return { core: next('core'), full: next('full') }
}

/** A best-of's stories, and how many you have finished - every issue read. Null for a list. */
function storiesOf(list: ReadingList, finished: Set<number>) {
  if (!list.bestOf) return null
  const done = list.phases.filter((phase) => phaseIssues(phase).every((i) => finished.has(i.cv)))
  return { total: list.phases.length, read: done.length }
}

export interface ReadingListRouteOpts {
  /** Injected so tests never touch the network. */
  fetchPage?: (url: string) => Promise<string>
}

export default async function readingListRoutes(app: App, opts: ReadingListRouteOpts = {}) {
  const { fetchPage = fetchSourcePage } = opts

  /**
   * The shelf: each list's row. Its size in both lengths, so you can weigh what you would
   * be starting; where you are, counted in the length you read it in, since that is the run
   * you are working through; and the comic to open next, by the rule a follow uses.
   */
  app.get('/api/lists', async () => {
    const owned = ownedIssueIds(app.db)
    const finished = finishedIssueIds(app.db)
    return {
      lists: listReadingLists().map((list) => {
        const length = getListLength(app.db, list.id)
        const run = issuesIn(list, length)
        const read = run.filter((i) => finished.has(i.cv)).length
        const next = nextListIssue(list, length, finished)
        const nextBook = next && owned.get(next.cv)
        return {
          id: list.id,
          slug: list.slug,
          name: list.name,
          universe: list.universe ?? null,
          years: list.years ?? null,
          description: list.description ?? null,
          cover: list.cover ?? null,
          size: { core: issuesIn(list, 'core').length, full: issuesIn(list, 'full').length },
          length,
          total: run.length,
          read,
          // A best-of is chosen by the story, so the shelf counts those too.
          stories: storiesOf(list, finished),
          // Only once you have started - an unread list is opened, not continued - and only
          // when it is a comic you have, as on the list's page: a gap has nothing to open.
          next: read > 0 && next && nextBook != null
            ? { bookId: nextBook, label: issueLabel(next.volume, next.number) ?? next.volume }
            : null,
        }
      }),
    }
  })

  /**
   * The whole list, every tie-in marked, which is how the page draws it whatever length
   * you follow in - the length decides only what it counts and where you are. Where you
   * are is the one thing it cannot work out alone, so the next issue comes from here, in
   * both lengths, by the same rule a follow uses.
   */
  app.get<{ Params: SlugParams }>('/api/lists/:slug', async (req, reply) => {
    const list = getReadingListBySlug(req.params.slug)
    if (!list) return reply.code(404).send({ error: 'no such reading list' })

    const owned = ownedIssueIds(app.db)
    return {
      list: {
        id: list.id,
        slug: list.slug,
        name: list.name,
        universe: list.universe ?? null,
        years: list.years ?? null,
        description: list.description ?? null,
        cover: list.cover ?? null,
        bestOf: list.bestOf ?? null,
      },
      length: getListLength(app.db, list.id),
      hasExtras: hasExtras(list),
      next: nextIn(list, finishedIssueIds(app.db)),
      // Every phase as sections, so the page has one shape to draw: a phase the guide does
      // not split is a single section with no name of its own.
      phases: list.phases.map((phase) => ({
        name: phase.name,
        note: phase.note ?? null,
        teaser: phase.teaser ?? null,
        cover: phase.cover ?? null,
        // What a best-of's story is followed under. A list's phase is not followed alone.
        storyId: phase.storyId ?? null,
        sections: (phase.sections ?? [{ name: null, note: undefined, issues: phase.issues }]).map((section) => ({
          name: section.name,
          note: section.note ?? null,
          issues: section.issues.map((entry) => storyIssueView(app.db, owned, entry)),
        })),
      })),
    }
  })

  /** Download the one scraped release that is this missing list issue - see downloadStoryIssue. */
  app.post<{ Params: { cvIssueId: string }; Body: PickedRowBody }>(
    '/api/lists/issues/:cvIssueId/download',
    async (req, reply) => {
      const entry = findReadingListIssue(Number(req.params.cvIssueId))
      if (!entry) return reply.code(404).send({ error: 'issue not in any reading list' })

      return downloadStoryIssue(app, reply, entry, req.body, fetchPage)
    },
  )
}
