import type { ApiFollow, ApiLibraryBook, ApiUpcoming } from '../api'
import type { FollowSoon } from './followStatus'
import { upcomingForEdition } from './upcomingForEdition'

/*
 * What the Following shelf works out about each follow, shared with the home page's
 * Coming soon strip so the two can never disagree about what is next.
 */

/**
 * What the solicitation calendar knows about the issue after this follow's last.
 *
 * Only a run can be answered: the calendar is a list of volumes and issue numbers, and an
 * arc is neither - its next part could be solicited under any title in the line. Saying
 * "no further details" for one is not a shrug, it is the whole truth available.
 *
 * Every publisher's weeks together, as the volume page reads them: which publisher
 * solicited an issue is not something this line says, and DC's list is empty anyway.
 */
export function soonFor(follow: ApiFollow, upcoming: ApiUpcoming | undefined): FollowSoon {
  // No data covers both "still loading" and "Marvel could not be read". Neither is being
  // told that nothing is coming, and only that may be repeated to a reader.
  if (!upcoming) return { state: 'pending' }
  if (!follow.edition) return { state: 'none' }

  // Sorted by week already, so the first row is the soonest - which is the only one a
  // single line has room for, and the only one "next" can mean.
  const weeks = upcoming.publishers.flatMap((p) => p.weeks)
  const [next] = upcomingForEdition(weeks, follow.edition)
  if (!next) return { state: 'none' }

  // The solicitation's own row, read back by the id it was matched on. upcomingForEdition
  // answers the matching rule and hands back only what that rule reads, because the
  // volume page shares it and wants no art there; the art is this page's business alone.
  const row = weeks.flatMap((w) => w.issues).find((i) => i.sourceId === next.sourceId)
  return {
    state: 'next',
    week: next.week,
    cover: row?.coverUrl ? { url: row.coverUrl, siteUrl: row.siteUrl } : undefined,
  }
}

/**
 * The unread comics this follow holds: its edition's, its arc's, or its reading list's -
 * or, for a story of a best-of, the story's, which the server hands over as a list's.
 * A run's are those the shelf gives its edition, which takes in the annuals it has
 * claimed - they live in editions of their own, and the Unread shelf draws them with it.
 */
export function booksFor(follow: ApiFollow, books: ApiLibraryBook[]): ApiLibraryBook[] {
  if (follow.kind === 'volume') return books.filter((b) => b.shelfEditionId === follow.refId)
  if (follow.kind === 'arc') return books.filter((b) => b.arcs.includes(follow.name))
  // In the order the list reads rather than the shelf's, so the cover is the next one up.
  const order = new Map((follow.list?.issueIds ?? []).map((id, i) => [id, i]))
  return books
    .filter((b) => b.comicvineId != null && order.has(b.comicvineId))
    .sort((a, b) => order.get(a.comicvineId!)! - order.get(b.comicvineId!)!)
}

/**
 * The next release Wednesday: the first week the calendar holds.
 *
 * The server keeps the head of its window even when that week is empty and trims only the
 * tail, so the earliest week it serves is always the Wednesday after the one Latest
 * releases is showing. Read off the calendar rather than the browser's clock, so the
 * heading can never claim a week the tiles under it do not print.
 */
export function nextReleaseWeek(upcoming: ApiUpcoming | undefined): string | undefined {
  const weeks = upcoming?.publishers.flatMap((p) => p.weeks.map((w) => w.week)) ?? []
  return weeks.length > 0 ? weeks.reduce((a, b) => (b < a ? b : a)) : undefined
}
