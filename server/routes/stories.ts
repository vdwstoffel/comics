import { createComicVine } from '../lib/comicvine.js'
import type { Paperback } from '../lib/paperback.js'
import { bookNames, groupRun, normaliseName, seriesNamed } from '../lib/storyGroups.js'
import type { PaperbackGroup } from '../lib/storyGroups.js'
import { getEdition } from '../models/editions.js'
import { arcIdsOfIssues } from '../models/arcs.js'
import { getRunPaperbacks, getRunPaperbackCheck } from '../models/paperbacks.js'
import { getComicVineKey } from '../models/settings.js'
import { createPaperbackLookups, runVolumes, RECHECK_AFTER_MS } from '../services/paperbackLookup.js'
import type { LookupOptions } from '../services/paperbackLookup.js'
import { heldOrReadArc, withLibraryState } from '../services/arcView.js'
import type { ArcIssueView } from '../services/arcView.js'
import type { ComicVineClient } from '../lib/comicvine.js'
import type { App, Db } from '../types.js'

interface IdParams { id: string }

interface PaperbackView {
  /** 'prh:<work id>' or 'cv:<issue id>'. */
  key: string
  /** Its volume number in the run's line of paperbacks; null for a one-off. */
  vol: number | null
  title: string
  onSale: string | null
  blurb: string
  /** Its page on Penguin Random House, or on Comic Vine for one PRH no longer lists. */
  url: string
  coverUrl: string | null
  /** The run's issues in it. */
  issues: PaperbackGroup['issues']
  /** A crossover's own book - "Amazing Spider-Man/Venom: Death Spiral" - prints other
   *  series' issues as well as the run's: everything its list names, in reading order. */
  readingOrder?: ArcIssueView[]
}

/**
 * Everything a crossover's own book prints, in the order it is read, or nothing for a book
 * that prints only the run.
 *
 * Penguin Random House says what is in the book - "Amazing Spider-Man (2025) #23-27, Venom
 * (2025) #255-257, ..." - but not which comic each of those is, nor in what order they are
 * read. Comic Vine's arc knows both, so it is looked up for that and for nothing else: an
 * issue is drawn only when the book's own list names it, and the arc groups nothing. A
 * book whose list names no other series - Batman Vol. 5: Zero Year, though every issue in
 * it is a crossover's - never asks.
 */
async function readingOrderOf(
  db: Db,
  cv: ComicVineClient | null,
  book: Paperback,
  group: PaperbackGroup,
  run: { names: Set<string>; volumeIds: Set<number> },
): Promise<ArcIssueView[] | undefined> {
  if (![...seriesNamed(book)].some((name) => !run.names.has(name))) return undefined
  const own = new Set(group.issues.map((i) => i.id))
  // Comic Vine files reprints of a run under the run's own name, and "Batman #25" in one
  // is no other series' part.
  const isRun = (issue: { volumeId?: number; volumeName?: string }) =>
    (issue.volumeId != null && run.volumeIds.has(issue.volumeId)) || run.names.has(normaliseName(issue.volumeName ?? ''))

  for (const arcId of arcIdsOfIssues(db, [...own]).get(group.issues[0].id) ?? []) {
    const arc = await heldOrReadArc(db, cv, arcId)
    if (!arc || ![...own].every((id) => arc.issues.some((a) => a.id === id))) continue
    const printed = arc.issues.filter((a) => (isRun(a) ? own.has(a.id) : bookNames(book, a)))
    if (printed.some((a) => !isRun(a))) return withLibraryState(db, printed)
  }
  return undefined
}

/**
 * A run's stories: the paperbacks that collect it, as Penguin Random House lists them - or
 * Comic Vine, for a book PRH no longer lists. A
 * way of laying out the covers grid and nothing more - none of it is written onto a comic,
 * and an issue no paperback holds is simply in none.
 */
export default async function storyRoutes(app: App, opts: LookupOptions = {}) {
  const lookups = createPaperbackLookups(app.db, opts)
  const cv = createComicVine({ apiKey: () => getComicVineKey(app.db) })

  app.get<{ Params: IdParams; Querystring: { refresh?: string } }>('/api/editions/:id/stories', async (req, reply) => {
    const edition = getEdition(app.db, Number(req.params.id))
    if (!edition) return reply.code(404).send({ error: 'edition not found' })
    const volumeId = edition.comicvineId
    if (volumeId == null) return { checking: false, checkedAt: null, groups: [] }

    // Looked up behind the page, never in front of it: what was found last time is
    // answered now, and the page asks again while `checking` says a look is under way.
    const checkedAt = getRunPaperbackCheck(app.db, volumeId)
    const refresh = req.query?.refresh === '1'
    const due = checkedAt == null || Date.now() - new Date(checkedAt).getTime() > RECHECK_AFTER_MS
    if (refresh || due) lookups.start(edition.id, volumeId, refresh)

    const run = runVolumes(app.db, edition)
    const books = getRunPaperbacks(app.db, volumeId)
    const runIs = {
      names: new Set(run.map((v) => normaliseName(v.name))),
      volumeIds: new Set([volumeId, ...edition.cvParts.map((p) => p.volumeId), ...edition.cvAnnuals.map((a) => a.volumeId)]),
    }
    const key = getComicVineKey(app.db) ? cv : null

    const groups: PaperbackView[] = []
    for (const g of groupRun(run, books)) {
      const book = books.find((b) => b.key === g.key)!
      const readingOrder = await readingOrderOf(app.db, key, book, g, runIs)
      groups.push({
        key: g.key,
        vol: g.vol,
        title: g.title,
        onSale: g.onSale,
        blurb: g.blurb,
        url: g.url,
        coverUrl: g.coverUrl,
        issues: g.issues,
        ...(readingOrder ? { readingOrder } : {}),
      })
    }

    return { checking: lookups.isLookingUp(volumeId), checkedAt, groups }
  })
}
