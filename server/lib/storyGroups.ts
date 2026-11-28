import { collectingText, parseCollecting, blurbText } from './collectingLine.js'
import type { Paperback } from './paperback.js'

/**
 * Which of a run's issues each paperback holds - the stories a run is made of.
 *
 * A paperback's collecting line names runs by name and year and issues by number; a run
 * is Comic Vine volumes, issues and ids. This is the step between: it decides which claims
 * are about the run on screen and turns them into issue ids, and it is where the
 * publisher's own slips are settled - two volumes claiming the same issue, a hardcover and
 * a paperback of the same book, an omnibus that reprints five paperbacks at once.
 */

/** One volume a run is read from: its own, one of its parts, or one of its annuals. */
export interface RunVolume {
  name: string
  startYear: number | null
  issues: Array<{ id: number; number?: string; coverDate?: string }>
  /** One of the run's annuals, numbered on its own rather than as the run is. */
  annual?: boolean
}

export interface PaperbackIssue {
  id: number
  /** "A story", "B-E stories", "material" - set when the book holds only some of it. */
  part: string | null
}

export interface PaperbackGroup {
  key: string
  /** Its volume number in the line that speaks for the run; null for any other book. */
  vol: number | null
  title: string
  onSale: string | null
  blurb: string
  url: string
  coverUrl: string | null
  issues: PaperbackIssue[]
  /** How many of the run's issues it collects that Comic Vine does not list yet: a
   *  paperback is announced months before the last of its issues is out. */
  toCome: number
}

/** A name as two spellings of it can agree: no "The", no case, no punctuation. */
export function normaliseName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/^\s*the\s+/, '')
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function numberKey(n: string | undefined): string {
  return (n ?? '').trim().toLowerCase().replace(/^0+(?=\d)/, '')
}

/** "Batman Vol. 4: Zero Year" is Batman's: what a claim naming no series is about. */
function seriesFromTitle(title: string): string {
  return /^(.*?)(?:\s+Vol(?:ume)?\b|:|\s+\()/i.exec(title)?.[1] ?? title
}

/**
 * A numbered line of paperbacks - "X-Men By Jed Mackay Vol. 3: ..." is volume 3 of the line
 * "X-Men By Jed Mackay" - or null for a one-off.
 */
export function lineOf(title: string): { key: string; prefix: string; vol: number } | null {
  // "Vol. 3" on Penguin Random House, "Volume 3" as often as not on Comic Vine.
  const m = /^(.*?)\s*\bVol(?:ume|\.)?\s*(\d+)/i.exec(title)
  return m ? { key: normaliseName(m[1]), prefix: m[1].replace(/[:\s]+$/, ''), vol: Number(m[2]) } : null
}

const yearOf = (date: string | undefined | null) => (date ? Number(date.slice(0, 4)) : NaN)

// How far past the last issue out a book announced for issues not out yet may start: two
// years of a monthly run, which is further ahead than any paperback is solicited.
const MAX_AHEAD = 24

/**
 * Whether issues none of which is out yet carry on from where the run stops - the next
 * paperback of X-Men, which stops at #30, collects #31-35. What says such a book is this
 * run's rather than the one before it a year off: Venom (2026) stops at #2, and "Venom
 * (2025) #250-254" is no part of it.
 */
function carriesOn(numbers: string[], highest: number): boolean {
  const lowest = Math.min(...numbers.map((n) => Number.parseFloat(n)).filter((n) => !Number.isNaN(n)))
  return Number.isFinite(lowest) && lowest > highest && lowest - highest <= MAX_AHEAD
}

/**
 * Whether a book could be collecting these issues, when its line gives no year to say
 * which run it means - DC's habit. "Batman #15-19" is in three Batman runs; the book that
 * collects this run's comes out after them and within a few years of them, not a decade
 * before or after. Missing dates do not rule a book out.
 */
function onSaleFits(onSale: string | null, issues: RunVolume['issues']): boolean {
  const sale = yearOf(onSale)
  const covers = issues.map((i) => yearOf(i.coverDate)).filter((y) => !Number.isNaN(y))
  if (Number.isNaN(sale) || covers.length === 0) return true
  return sale >= Math.min(...covers) && sale <= Math.max(...covers) + 3
}

/** Every series a book's collecting line names, spelled as names agree. */
export function seriesNamed(book: Paperback): Set<string> {
  const text = collectingText(book.about)
  const claims = text ? parseCollecting(text) : []
  return new Set(claims.flatMap((c) => (c.series ? [normaliseName(c.series)] : [])))
}

/**
 * Whether a book's collecting line names this issue, of whatever series - what says a
 * crossover's own book prints another series' part.
 */
export function bookNames(book: Paperback, issue: { volumeName?: string; number?: string }): boolean {
  const text = collectingText(book.about)
  if (!text || !issue.volumeName) return false
  const name = normaliseName(issue.volumeName)
  return parseCollecting(text).some((c) =>
    c.series != null && normaliseName(c.series) === name && c.numbers.some((n) => numberKey(n) === numberKey(issue.number)))
}

/** An issue a book names by number that the run does not list yet, keyed as names agree. */
interface Unlisted { key: string; number: string }

interface RunClaims {
  /** What it holds of the run, as issue ids. Empty when it collects none of it. */
  issues: PaperbackIssue[]
  /** The issues it names whole that Comic Vine does not list yet. */
  unlisted: Unlisted[]
}

/**
 * A book's claims on this run. An issue it names whole that the run does not list yet is
 * kept apart rather than dropped: X-Men Vol. 5 is announced as "#26-30" while Comic Vine
 * stops at #25, and those five are the end of the story. Only where the claim is plainly
 * about this run - a year that agrees, or issues of it that the run does list.
 */
function claimsOnRun(book: Paperback, run: RunVolume[]): RunClaims {
  const out: RunClaims = { issues: [], unlisted: [] }
  const text = collectingText(book.about)
  if (!text) return out
  const claims = parseCollecting(text)
  // In a line that gives years, a story out of an issue named without one is a giveaway
  // - "Amazing Spider-Man #1000/Queen in Black #1 CGD 2026 (Amazing Spider-Man story)" -
  // never the run's own #1000. A whole run named without one is only the line being terse:
  // "Collecting IMMORTAL THOR #1-5 and material from THOR ANNUAL (2023) #1."
  const dated = claims.some((c) => c.year != null)
  // The run's own numbering, across the volumes Comic Vine split it into: Thor (2025) is
  // "Thor" to #6 and "Mortal Thor" from #7, and Marvel's "Thor (2025) #6-10" is both.
  const numbered = run.filter((v) => !v.annual)
  const highest = Math.max(...numbered.flatMap((v) => v.issues.map((i) => Number.parseFloat(i.number ?? '')))
    .filter((n) => !Number.isNaN(n)))
  for (const claim of claims) {
    if (claim.year == null && dated && claim.part != null) continue
    const name = normaliseName(claim.series ?? seriesFromTitle(book.title))
    const listed = new Set<string>()
    let ours = false
    for (const volume of run) {
      if (normaliseName(volume.name) !== name) continue
      // One year either way: Marvel dates a run by its first cover, Comic Vine sometimes by
      // its first store date - Marvel's "Avengers (2012)" is Comic Vine's Avengers (2013).
      if (claim.year != null && (volume.startYear == null || Math.abs(claim.year - volume.startYear) > 1)) continue
      // Its own volume first, so a run whose parts each start at #1 is never read across.
      const others = volume.annual ? [] : numbered.filter((v) => v !== volume)
      const hits = claim.numbers.flatMap((n) => {
        const is = (i: { number?: string }) => numberKey(i.number) === numberKey(n)
        const own = volume.issues.filter(is)
        return own.length > 0 ? own : others.flatMap((v) => v.issues.filter(is))
      })
      if (hits.length === 0) {
        // None of it is out: a year that agrees, and numbers that carry on from where the
        // run stops, are what says it is this run's.
        if (claim.year == null || volume.annual || !carriesOn(claim.numbers, highest)) continue
      } else if (claim.year == null && !onSaleFits(book.onSale, hits)) {
        // Without a year, only issues of it that fit the book's date say so.
        continue
      }
      ours = true
      for (const issue of hits) {
        out.issues.push({ id: issue.id, part: claim.part })
        listed.add(numberKey(issue.number))
      }
    }
    if (!ours || claim.part != null) continue
    for (const n of claim.numbers) {
      if (!listed.has(numberKey(n))) out.unlisted.push({ key: `${name}#${numberKey(n)}`, number: n })
    }
  }
  return out
}

interface Resolved {
  book: Paperback
  line: ReturnType<typeof lineOf>
  claims: PaperbackIssue[]
  unlisted: Unlisted[]
}

/**
 * Every book that names the run at all - by issues it lists, or by issues still to come -
 * with a hardcover and its paperback, or two printings, taken as the one book they are.
 */
function resolveBooks(run: RunVolume[], books: Paperback[]): Resolved[] {
  const seen = new Set<string>()
  return books
    .map((book) => {
      const { issues: claims, unlisted } = claimsOnRun(book, run)
      return { book, line: lineOf(book.title), claims, unlisted }
    })
    .filter((r) => r.claims.length > 0 || r.unlisted.length > 0)
    .filter((r) => {
      const key = r.line ? `${r.line.key}#${r.line.vol}` : normaliseName(r.book.title)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
}

/** The numbered line with the most books in it, which speaks for the run; null for none. */
function primaryLineOf(resolved: Resolved[]): string | null {
  const lines = new Map<string, number>()
  for (const r of resolved) if (r.line) lines.set(r.line.key, (lines.get(r.line.key) ?? 0) + 1)
  return [...lines.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

/**
 * The run's paperbacks, each with the issues it holds. Books that hold none are left out.
 *
 * One line of paperbacks speaks for the run: the numbered line with the most books in it.
 * Where two of its volumes claim the same issue - X-Men's Vol. 6 says #31-36 and Vol. 7
 * says #36-40 - the earlier volume keeps it. Books outside that line (a crossover book, a
 * one-off, an omnibus reprinting five of the line's volumes) take only what the line
 * leaves, the smallest first.
 *
 * An issue split between books - "#11 (A story)" in one, "#11 (B-E stories)" in another
 * - is in each, marked with its part. But a part is dropped wherever some book has the
 * whole issue: Immortal Thor Vol. 3's "#1 (G.O.D.S. bonus page)" does not pull #1 out of
 * Vol. 1.
 */
export function groupRun(run: RunVolume[], books: Paperback[]): PaperbackGroup[] {
  const resolved = resolveBooks(run, books).filter((r) => r.claims.length > 0)
  const primary = primaryLineOf(resolved)

  const wholeCount = (r: (typeof resolved)[number]) => r.claims.filter((c) => c.part == null).length
  const ordered = [
    ...resolved.filter((r) => r.line?.key === primary).sort((a, b) => a.line!.vol - b.line!.vol),
    ...resolved
      .filter((r) => r.line?.key !== primary)
      .sort((a, b) => wholeCount(a) - wholeCount(b) || (a.book.onSale ?? '').localeCompare(b.book.onSale ?? '')),
  ]

  const wholeIn = new Map<number, string>()
  for (const r of ordered) {
    for (const c of r.claims) if (c.part == null && !wholeIn.has(c.id)) wholeIn.set(c.id, r.book.key)
  }
  // An issue still to come that two volumes both claim is the earlier one's, as a listed
  // one is.
  const toComeIn = new Map<string, string>()
  for (const r of ordered) {
    for (const u of r.unlisted) if (!toComeIn.has(u.key)) toComeIn.set(u.key, r.book.key)
  }

  const groups: PaperbackGroup[] = []
  for (const r of ordered) {
    const issues = new Map<number, PaperbackIssue>()
    for (const c of r.claims) {
      if (c.part == null) {
        if (wholeIn.get(c.id) === r.book.key) issues.set(c.id, { id: c.id, part: null })
      } else if (!wholeIn.has(c.id) && !issues.has(c.id)) {
        issues.set(c.id, { id: c.id, part: c.part })
      }
    }
    if (issues.size === 0) continue
    groups.push({
      key: r.book.key,
      vol: r.line?.key === primary ? r.line.vol : null,
      title: r.book.title,
      onSale: r.book.onSale,
      blurb: blurbText(r.book.about),
      url: r.book.url,
      coverUrl: r.book.coverUrl,
      issues: [...issues.values()],
      toCome: r.unlisted.filter((u) => toComeIn.get(u.key) === r.book.key).length,
    })
  }
  return groups
}

/** A book announced for issues of the run that Comic Vine does not list yet - the story to come. */
export interface UpcomingBook {
  key: string
  /** Its volume number in the line that speaks for the run; null for any other book. */
  vol: number | null
  title: string
  onSale: string | null
  /** How many of the run's issues it collects that no listed book already holds. */
  toCome: number
}

/**
 * The books still to come: announced for issues of the run Comic Vine does not list yet,
 * and holding none it does. X-Men Vol. 6 is solicited as "#31-36" while the run stops at
 * #30 - that is the next story, before any of it is out. The run's own line first, in
 * volume order, then anything else by when it is on sale.
 *
 * A year in the collecting line is what says such a book is this run's, there being no
 * listed issue to check its date against - so DC's books, which give none, never are.
 */
export function upcomingBooks(run: RunVolume[], books: Paperback[]): UpcomingBook[] {
  const resolved = resolveBooks(run, books)
  const listed = resolved.filter((r) => r.claims.length > 0)
  const primary = primaryLineOf(listed) ?? primaryLineOf(resolved)
  // An issue a listed book already names is that book's to come, not the next one's.
  const named = new Set(listed.flatMap((r) => r.unlisted.map((u) => u.key)))
  const upcoming = resolved
    .filter((r) => r.claims.length === 0)
    .map((r) => ({
      key: r.book.key,
      vol: r.line?.key === primary ? r.line.vol : null,
      title: r.book.title,
      onSale: r.book.onSale,
      toCome: r.unlisted.filter((u) => !named.has(u.key)).length,
    }))
    .filter((b) => b.toCome > 0)
  return [
    ...upcoming.filter((b) => b.vol != null).sort((a, b) => a.vol! - b.vol!),
    ...upcoming.filter((b) => b.vol == null).sort((a, b) => (a.onSale ?? '').localeCompare(b.onSale ?? '')),
  ]
}
