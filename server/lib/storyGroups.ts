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

/** A book's claims on this run, as issue ids. Empty when it collects none of it. */
function claimsOnRun(book: Paperback, run: RunVolume[]): PaperbackIssue[] {
  const text = collectingText(book.about)
  if (!text) return []
  const claims = parseCollecting(text)
  // In a line that gives years, a story out of an issue named without one is a giveaway
  // - "Amazing Spider-Man #1000/Queen in Black #1 CGD 2026 (Amazing Spider-Man story)" -
  // never the run's own #1000. A whole run named without one is only the line being terse:
  // "Collecting IMMORTAL THOR #1-5 and material from THOR ANNUAL (2023) #1."
  const dated = claims.some((c) => c.year != null)
  const out: PaperbackIssue[] = []
  for (const claim of claims) {
    if (claim.year == null && dated && claim.part != null) continue
    const name = normaliseName(claim.series ?? seriesFromTitle(book.title))
    for (const volume of run) {
      if (normaliseName(volume.name) !== name) continue
      // One year either way: Marvel dates a run by its first cover, Comic Vine sometimes by
      // its first store date - Marvel's "Avengers (2012)" is Comic Vine's Avengers (2013).
      if (claim.year != null && (volume.startYear == null || Math.abs(claim.year - volume.startYear) > 1)) continue
      const hits = claim.numbers.flatMap((n) => volume.issues.filter((i) => numberKey(i.number) === numberKey(n)))
      if (hits.length === 0) continue
      if (claim.year == null && !onSaleFits(book.onSale, hits)) continue
      for (const issue of hits) out.push({ id: issue.id, part: claim.part })
    }
  }
  return out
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
  // A hardcover and its paperback, or two printings, are one book twice.
  const seen = new Set<string>()
  const resolved = books
    .map((book) => ({ book, line: lineOf(book.title), claims: claimsOnRun(book, run) }))
    .filter((r) => r.claims.length > 0)
    .filter((r) => {
      const key = r.line ? `${r.line.key}#${r.line.vol}` : normaliseName(r.book.title)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })

  const lines = new Map<string, number>()
  for (const r of resolved) if (r.line) lines.set(r.line.key, (lines.get(r.line.key) ?? 0) + 1)
  const primary = [...lines.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null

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
    })
  }
  return groups
}
