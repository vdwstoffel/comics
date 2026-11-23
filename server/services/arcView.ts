import type { ComicVineClient, CvArcIssue, CvStoryArc } from '../lib/comicvine.js'
import { cacheArc, getCachedArc } from '../models/arcCache.js'
import { getArcOrder } from '../models/arcOrder.js'
import { applySavedOrder } from '../lib/arcOrder.js'
import { ownedIssueIds } from '../models/arcs.js'
import { findMatchForIssue } from './issueMatching.js'
import { getBook } from '../models/books.js'
import { deriveReadState } from '../models/progress.js'
import type { Db } from '../types.js'

/**
 * An arc as a page shows it: read once from Comic Vine and cached, put in the order you
 * arranged, and each issue marked with what the library holds of it. Shared by the arc
 * page and by a run's story groups, which fold an arc's other series into the run, so the
 * two can never disagree about an arc's order or what you own of it.
 */

export interface LoadedArc {
  arc: CvStoryArc
  fetchedAt: string
  /** The run we hold is older than the policy allows, because Comic Vine would not answer. */
  stale: boolean
  /** The order is one you arranged, not the one dates computed. */
  ordered: boolean
}

/**
 * An arc's run, from the cache when we hold a fresh one and from Comic Vine otherwise.
 *
 * Reading a run costs one request for the arc plus a chunked read of its issues' dates, so
 * without this both the arc page and every issue's "Part 2 of 6" line would spend that on
 * every single view, against a budget of 200 requests an hour. `refresh` forces a re-read
 * for a running arc that has gained an issue since.
 *
 * Returns undefined only when Comic Vine will not answer AND we hold nothing at all -
 * a run of any age beats no run.
 */
export async function loadArc(
  db: Db,
  cv: ComicVineClient,
  arcId: number,
  refresh = false,
): Promise<LoadedArc | undefined> {
  const found = await readArc(db, cv, arcId, refresh)
  if (!found) return undefined

  // Your arrangement is applied HERE rather than in either handler, so the arc page and
  // the "Part 2 of 6" line under an issue's Read button can never disagree about the run.
  // An empty arrangement leaves the computed order exactly as it was.
  const saved = getArcOrder(db, arcId)
  return {
    ...found,
    ordered: saved.length > 0,
    arc: { ...found.arc, issues: applySavedOrder(found.arc.issues, saved) },
  }
}

/** The run as Comic Vine has it, cache first. Knows nothing about how you arranged it. */
async function readArc(
  db: Db,
  cv: ComicVineClient,
  arcId: number,
  refresh: boolean,
): Promise<Omit<LoadedArc, 'ordered'> | undefined> {
  if (!refresh) {
    const fresh = getCachedArc(db, arcId)
    if (fresh) return { ...fresh, stale: false }
  }
  try {
    const arc = await cv.getStoryArc(arcId)
    const fetchedAt = new Date().toISOString()
    cacheArc(db, arcId, arc, fetchedAt)
    return { arc, fetchedAt, stale: false }
  } catch {
    const anyAge = getCachedArc(db, arcId, Infinity)
    return anyAge ? { ...anyAge, stale: true } : undefined
  }
}

/** An arc issue as a tile needs it: owned with its read state, or missing with its match. */
export type ArcIssueView = CvArcIssue & {
  owned: boolean
  bookId?: number
  readState?: 'unread' | 'reading' | 'read'
  percent?: number
  match?: { indexId: number; title: string } | null
}

/**
 * Each issue with what the library holds of it. An issue you own carries its read state,
 * so the arc draws the same badges the edition grid does; one you do not own has no read
 * state to report.
 */
export function withLibraryState(db: Db, issues: CvArcIssue[]): ArcIssueView[] {
  const owned = ownedIssueIds(db)
  return issues.map((issue) => {
    const bookId = owned.get(issue.id)
    // Only what you are missing is worth matching; a match for a comic you already
    // have would be computed and thrown away. The match keys on the issue's OWN
    // volume name rather than the arc's: most of what an arc is missing is tie-ins,
    // which belong to other volumes entirely.
    if (bookId == null) {
      return { ...issue, owned: false, match: findMatchForIssue(db, issue.volumeName ?? null, issue) }
    }
    const book = getBook(db, bookId)
    if (!book) return { ...issue, owned: true, bookId }
    const { readState, percent } = deriveReadState(db, book)
    return { ...issue, owned: true, bookId, readState, percent }
  })
}

/**
 * An arc for a page that only lists it beside something else - a run's story groups. What
 * we hold at any age, so a run page costs Comic Vine nothing for an arc it has seen once;
 * Comic Vine only for an arc never read at all, and only when a client is given.
 */
export async function heldOrReadArc(db: Db, cv: ComicVineClient | null, arcId: number): Promise<CvStoryArc | undefined> {
  const held = getCachedArc(db, arcId, Infinity)
  if (held) return { ...held.arc, issues: applySavedOrder(held.arc.issues, getArcOrder(db, arcId)) }
  return cv ? (await loadArc(db, cv, arcId))?.arc : undefined
}
