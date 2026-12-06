import type { ApiFollow, ApiLibraryBook } from '../api'
import { booksFor } from './followShelf'
import { bandOf } from './followOrder'

/** One tile of the home page's Continue reading row. */
export interface ContinueItem {
  follow: ApiFollow
  /** The unread comics this follow holds, in the order its tile reads them. */
  held: ApiLibraryBook[]
  /** What the row is ordered by - see `continueReading`. */
  at: string
}

const later = (a: string, b: string | null | undefined) => (b && b > a ? b : a)

/**
 * What you follow that is out: the same follows as Following's Available tab - a run, arc
 * or reading list with comics of it on your shelf, and a run whose next issue is out but
 * not posted yet. Built on follows and nothing else, so a run you stopped following is not
 * here however much of it you read, and a reading list is one tile across its series.
 *
 * Newest first, by the later of two things: when you last finished a comic in it, and when the
 * newest of its unread comics arrived. So the follow you were just in leads, and so does one
 * you had caught up on the moment its next issue lands - however long ago you read the issue
 * before it. A follow with neither goes last; name breaks every tie.
 */
export function continueReading(follows: ApiFollow[], unread: ApiLibraryBook[]): ContinueItem[] {
  return follows
    .map((follow) => ({ follow, held: booksFor(follow, unread) }))
    // Available is decided by the shelf's own rule. The calendar plays no part in it, so
    // it is not asked for.
    .filter(({ follow, held }) => bandOf({ follow, hasTile: held.length > 0, soon: { state: 'pending' } }) === 'available')
    .map(({ follow, held }) => ({
      follow,
      held,
      at: held.reduce((at, b) => later(at, b.addedAt), follow.lastReadAt ?? ''),
    }))
    .sort((a, b) => (
      b.at.localeCompare(a.at)
      || a.follow.name.localeCompare(b.follow.name, undefined, { sensitivity: 'base' })
    ))
}
