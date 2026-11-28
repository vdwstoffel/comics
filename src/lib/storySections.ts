import type { ApiArcIssue, ApiStoryGroup, ApiStoryLine, ApiVolumeIssue } from '../api'

/**
 * One cover in a story: an issue of the run, or - in a crossover's own book - another
 * series' issue the book prints with it.
 */
export type StoryEntry =
  | { kind: 'issue'; issue: ApiVolumeIssue; part: string | null }
  | { kind: 'other'; issue: ApiArcIssue }

export interface StorySection {
  key: string
  /** A paperback, or what no paperback holds. */
  kind: 'paperback' | 'rest'
  title: string
  /** The title without the run's name: "Vol. 3: Resolute". */
  short: string
  onSale: string | null
  blurb: string | null
  /** How many of the book's issues Comic Vine does not list yet. */
  toCome: number
  /** The book's page; none for what no paperback holds. */
  href: string | null
  coverUrl: string | null
  entries: StoryEntry[]
  /** How many of its covers you have read, of how many. */
  read: number
  total: number
  /** It holds the first issue of the run you have not read. */
  here: boolean
}

type Shelved = Omit<StorySection, 'read' | 'total' | 'here'> & { first: number; vol: number | null }

/**
 * The books in the order they stand on a shelf. The run's own line goes in volume order:
 * Batman Vol. 6 collects #0, which opens the run, but it is still the sixth book. Every
 * other book - a crossover's, a one-off - stands before the first volume of the line that
 * starts after it does, so the Death Spiral book (#23-27) comes between Vol. 4 and Vol. 5.
 * Two one-offs, or two books opening on the same issue - one each of its stories - go by
 * that issue, then by which came out first.
 */
function inShelfOrder(books: Shelved[]): Shelved[] {
  const byFirst = (a: Shelved, b: Shelved) => a.first - b.first || (a.onSale ?? '').localeCompare(b.onSale ?? '')
  const line = books.filter((b) => b.vol != null).sort((a, b) => a.vol! - b.vol! || byFirst(a, b))
  const others = books.filter((b) => b.vol == null).sort(byFirst)
  const shelf: Shelved[] = []
  for (const book of line) {
    while (others.length > 0 && others[0].first < book.first) shelf.push(others.shift()!)
    shelf.push(book)
  }
  return [...shelf, ...others]
}

/** What the last section, of issues in no paperback, is called. */
export const REST_TITLE = 'Not in a collection yet'

/**
 * The run's covers laid out by the paperbacks that collect them, in the order of each
 * book's first issue in the run. An issue split between two books is in both. What no
 * book holds comes last, in run order. Empty when there are no books, which leaves the
 * grid as it always was.
 *
 * A book's covers are in run order, whatever order its list gives them in - unless it is
 * a crossover's own book, whose covers are in reading order with the other series' issues
 * among them. A story is drawn only from issues the run lists: an id the page does not
 * have - an annual from before the run began - is passed over rather than drawn as a blank.
 *
 * `isRead` says whether an issue of the run is read; it is the page's, which holds the
 * books. Another series' issue carries its own read state.
 */
export function storySections(
  issues: ApiVolumeIssue[],
  groups: ApiStoryGroup[],
  isRead: (issue: ApiVolumeIssue) => boolean = () => false,
): StorySection[] {
  if (groups.length === 0) return []
  const position = new Map(issues.map((issue, n) => [issue.id, n]))
  const byId = new Map(issues.map((issue) => [issue.id, issue]))
  const placed = new Set<number>()
  const books: Shelved[] = []

  for (const group of groups) {
    const held = group.issues
      .filter((i) => byId.has(i.id))
      .sort((a, b) => position.get(a.id)! - position.get(b.id)!)
    if (held.length === 0) continue
    for (const i of held) placed.add(i.id)
    const parts = new Map(held.map((i) => [i.id, i.part]))
    const entries: StoryEntry[] = group.readingOrder
      ? group.readingOrder.flatMap((issue): StoryEntry[] => {
        if (parts.has(issue.id)) return [{ kind: 'issue', issue: byId.get(issue.id)!, part: parts.get(issue.id) ?? null }]
        // An issue of the run the book does not hold is not drawn here; one of another
        // series is the book's.
        return byId.has(issue.id) ? [] : [{ kind: 'other', issue }]
      })
      : held.map((i) => ({ kind: 'issue', issue: byId.get(i.id)!, part: i.part }))
    // Placed by the first issue it holds whole: Vol. 6's "material from" an annual that
    // came out mid-run must not pull #1000-1002 back ahead of #28.
    const anchor = held.find((i) => i.part == null) ?? held[0]
    books.push({
      key: `book-${group.key}`, kind: 'paperback', title: group.title, short: group.short ?? group.title,
      onSale: group.onSale, blurb: group.blurb || null, toCome: group.toCome ?? 0,
      href: group.url, coverUrl: group.coverUrl ?? null,
      first: position.get(anchor.id)!, vol: group.vol ?? null, entries,
    })
  }

  const sections: Array<Omit<StorySection, 'read' | 'total' | 'here'>> = inShelfOrder(books)
    .map(({ first: _first, vol: _vol, ...section }) => section)
  const rest = issues.filter((issue) => !placed.has(issue.id))
  if (rest.length > 0) {
    sections.push({
      key: 'rest', kind: 'rest', title: REST_TITLE, short: REST_TITLE, onSale: null, blurb: null,
      toCome: 0, href: null, coverUrl: null,
      entries: rest.map((issue) => ({ kind: 'issue', issue, part: null })),
    })
  }

  // You're here: the first issue of the run you have not read, in the first story that
  // holds it - an issue split between two books is reached in the first.
  const next = issues.find((issue) => !isRead(issue))
  let hereGiven = false
  return sections.map((section) => {
    const read = section.entries.filter((e) => (e.kind === 'issue' ? isRead(e.issue) : e.issue.readState === 'read')).length
    const here = !hereGiven && next != null && section.entries.some((e) => e.kind === 'issue' && e.issue.id === next.id)
    if (here) hereGiven = true
    return { ...section, read, total: section.entries.length, here }
  })
}

/**
 * The story you are in, as a line above the run: the one "You're here" marks, or - once the
 * run is read to its end - the story of its last issue, which is where "3 not out yet" is
 * still worth saying. Null where that is in no paperback.
 */
export function storyYouAreIn(sections: StorySection[], issues: ApiVolumeIssue[]): ApiStoryLine | null {
  const last = issues[issues.length - 1]
  // Nothing is "here" only when every issue of the run is read.
  const section = sections.find((s) => s.here)
    ?? sections.find((s) => s.entries.some((e) => e.kind === 'issue' && e.issue.id === last?.id))
  if (!section || section.kind !== 'paperback') return null
  return { title: section.short, read: section.read, total: section.total, toCome: section.toCome }
}

/** The books each issue of the run is in, by Comic Vine id - what the carousel names. */
export function booksOfIssues(sections: StorySection[]): Map<number, Array<{ title: string; href: string | null; blurb: string | null }>> {
  const books = new Map<number, Array<{ title: string; href: string | null; blurb: string | null }>>()
  for (const section of sections) {
    if (section.kind !== 'paperback') continue
    for (const entry of section.entries) {
      if (entry.kind !== 'issue') continue
      books.set(entry.issue.id, [...(books.get(entry.issue.id) ?? []), { title: section.title, href: section.href, blurb: section.blurb }])
    }
  }
  return books
}
