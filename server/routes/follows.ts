import { createComicVine } from '../lib/comicvine.js'
import { addFollow, listFollows, removeFollow } from '../models/follows.js'
import type { Follow, FollowKind } from '../models/follows.js'
import { getEdition } from '../models/editions.js'
import { listBooksByEdition } from '../models/books.js'
import { getComicVineKey } from '../models/settings.js'
import { findLiveByIssue } from '../models/downloadQueue.js'
import { resolveArcId } from '../services/arcIdentity.js'
import { getReadingListById, getListLength, setListLength, issuesIn } from '../models/readingLists.js'
import { findStory } from '../models/bestOfStories.js'
import type { ListLength } from '../readingLists/types.js'
import { nextWantedIssue, attemptFollow } from '../services/following.js'
import { lastReadReader } from '../services/followLastRead.js'
import { fetchSourcePage } from '../lib/comicIndexSource.js'
import type { App } from '../types.js'

interface FollowBody {
  kind?: string; editionId?: number; name?: string; listId?: number; length?: unknown; storyId?: number
}
interface FollowParams { kind: string; refId: string }

export interface FollowRouteOpts {
  /** Injected so tests never touch the network. */
  fetchPage?: (url: string) => Promise<string>
}

const KINDS: FollowKind[] = ['volume', 'arc', 'list', 'story']
const isKind = (v: unknown): v is FollowKind => KINDS.includes(v as FollowKind)

const LENGTHS: ListLength[] = ['core', 'full']
const isLength = (v: unknown): v is ListLength => LENGTHS.includes(v as ListLength)

/**
 * The highest plain issue number held in an edition, or null when it holds none. The same
 * rule as `plainNumber` in src/lib/upcomingForEdition.ts, which reads what this returns:
 * "Annual 1" and "7.LR" are not places in a count.
 */
function lastHeldNumber(app: App, editionId: number): number | null {
  const plain = listBooksByEdition(app.db, editionId)
    .map((book) => book.number?.trim() ?? '')
    .filter((n) => /^\d+(\.\d+)?$/.test(n))
    .map(Number)
  return plain.length ? Math.max(...plain) : null
}

export default async function followRoutes(app: App, opts: FollowRouteOpts = {}) {
  const { fetchPage = fetchSourcePage } = opts
  const cv = createComicVine({ apiKey: () => getComicVineKey(app.db) })

  /**
   * What each follow is waiting for. A volume follow whose edition has gone, or was never
   * matched to Comic Vine, is dropped here rather than drawn as a tile that can never do
   * anything - and so is a list follow whose list has left the code. Arc follows are never
   * dropped: an unknown arc reads as caught up.
   */
  app.get('/api/follows', async () => {
    const views = []
    const lastRead = lastReadReader(app.db)
    for (const follow of listFollows(app.db)) {
      const outcome = nextWantedIssue(app.db, follow)
      if (outcome.state === 'unresolved') {
        removeFollow(app.db, follow.kind, follow.refId)
        continue
      }
      // The names the solicitation calendar matches a run on - `cvStartYear` above all,
      // which is what tells a relaunch from the run before it, and the last issue you hold,
      // which is what overrules it when the calendar dates the volume differently. The shelf
      // does the matching itself, against a calendar only the browser has; the server's part
      // is to say which volume this follow is, in every name that volume answers to.
      const edition = follow.kind === 'volume' ? getEdition(app.db, follow.refId) : undefined
      // A list's comics are known only by Comic Vine id, and the shelf has to find them
      // among your unread ones to draw the tile - in the order the list reads, so the
      // cover is the next one up. `unresolved` above already dropped a list that is gone.
      // A story of a best-of is drawn the same way, as a list of its own issues that
      // opens the best-of's page.
      const list = follow.kind === 'list' ? getReadingListById(follow.refId) : undefined
      const story = follow.kind === 'story' ? findStory(follow.refId) : undefined

      views.push({
        kind: follow.kind,
        refId: follow.refId,
        name: follow.name,
        state: outcome.state,
        // What the shelf sorts on when asked for what you read last.
        lastReadAt: lastRead(follow),
        ...(edition
          ? {
              edition: {
                name: edition.name,
                seriesName: edition.seriesName,
                cvName: edition.cvName,
                cvStartYear: edition.cvStartYear,
                lastHeldNumber: lastHeldNumber(app, edition.id),
              },
            }
          : {}),
        ...(list
          ? { list: { slug: list.slug, issueIds: issuesIn(list, getListLength(app.db, list.id)).map((i) => i.cv) } }
          : {}),
        ...(story
          ? { list: { slug: story.bestOf.slug, issueIds: story.story.issues.map((i) => i.cv) } }
          : {}),
        ...(outcome.state === 'wanted'
          ? {
              want: {
                id: outcome.issue.id,
                number: outcome.issue.number ?? null,
                name: outcome.issue.name ?? null,
                // What Find searches the index for, and the floor it searches from.
                // Comic Vine's name for the volume rather than the follow's own, because
                // for an arc the two are different things: the follow is named after the
                // crossover and the gap belongs to whichever run carries that tie-in.
                seriesName: outcome.volumeName,
                coverDate: outcome.issue.coverDate ?? null,
              },
              // Whether the thing it wants is already on its way, which is a different
              // sentence from "waiting" and the one a reader actually wants to read.
              queued: findLiveByIssue(app.db, outcome.issue.id) !== undefined,
            }
          : {}),
      })
    }
    return { follows: views }
  })

  /**
   * Follow a run, an arc, a reading list or a story of a best-of, each addressed the way
   * it is addressed everywhere else: a volume by its edition id, an arc by the name its page
   * is reached under, a list by the id its file declares, a story by its first issue's Comic
   * Vine id.
   *
   * Attempts once on the way out. Following a run you are already part-way through
   * should do the obvious thing immediately rather than making you re-read an issue to
   * trigger it.
   */
  app.post<{ Body: FollowBody }>('/api/follows', async (req, reply) => {
    const body = req.body || {}
    if (!isKind(body.kind)) return reply.code(400).send({ error: 'follow a volume, an arc, a reading list or a story' })

    let follow: Follow
    if (body.kind === 'volume') {
      const edition = getEdition(app.db, Number(body.editionId))
      if (!edition) return reply.code(404).send({ error: 'edition not found' })
      // The whole mechanism rests on an issue list and a match rule, and both need the
      // volume. Accepting this follow would leave it permanently inert, which looks
      // exactly like a bug.
      if (edition.comicvineId == null) {
        return reply.code(409).send({ error: 'match this volume to Comic Vine before following it' })
      }
      follow = addFollow(app.db, 'volume', edition.id, edition.cvName || edition.name)
    } else if (body.kind === 'list') {
      const list = getReadingListById(Number(body.listId))
      if (!list) return reply.code(404).send({ error: 'no such reading list' })
      // You pick a story of a best-of to follow, never the whole of it.
      if (list.bestOf) return reply.code(400).send({ error: 'follow one of its stories instead' })
      // A list is followed in a length, and following it again in the other one is how
      // you switch. Saved before the attempt below, which has to queue from it.
      const length = body.length ?? 'core'
      if (!isLength(length)) return reply.code(400).send({ error: "length is 'core' or 'full'" })
      setListLength(app.db, list.id, length)
      follow = addFollow(app.db, 'list', list.id, list.name)
    } else if (body.kind === 'story') {
      const found = findStory(Number(body.storyId))
      if (!found) return reply.code(404).send({ error: 'no such story' })
      follow = addFollow(app.db, 'story', Number(body.storyId), found.story.name)
    } else {
      const name = (body.name ?? '').trim()
      if (!name) return reply.code(400).send({ error: 'which arc?' })
      const resolved = await resolveArcId(app.db, cv, name)
      if ('code' in resolved) return reply.code(resolved.code).send({ error: resolved.error })
      follow = addFollow(app.db, 'arc', resolved.id, name)
    }

    // Never lets a failed fetch fail the follow: the row is already saved, and the next
    // sweep tries again.
    try {
      await attemptFollow(app, follow, fetchPage)
    } catch (err) {
      app.log.warn({ err, kind: follow.kind, refId: follow.refId }, 'follow attempt failed')
    }
    return { follow }
  })

  app.delete<{ Params: FollowParams }>('/api/follows/:kind/:refId', async (req, reply) => {
    const { kind, refId } = req.params
    if (!isKind(kind)) return reply.code(400).send({ error: 'follow a volume, an arc, a reading list or a story' })
    if (!removeFollow(app.db, kind, Number(refId))) {
      return reply.code(404).send({ error: 'not following that' })
    }
    return { unfollowed: true }
  })
}
