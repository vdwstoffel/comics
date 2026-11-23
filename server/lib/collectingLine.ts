import { decodeEntities } from './html.js'

/**
 * Reading which issues a paperback reprints out of its publisher's blurb.
 *
 * Marvel ends every blurb with a line of its own - `COLLECTING: Amazing Spider-Man (2025)
 * #6-10` - and DC says the same thing in a sentence, when it says it at all. Neither is a
 * field: it is a sentence somebody typed, with the slips that come with that (a doubled
 * label, a `TBA`, credits run straight on after the last number). So this reads
 * generously and claims little: a piece it cannot make sense of claims nothing, and
 * deciding whether a claim is about the run on screen is left to the caller, which knows
 * the run.
 */

/** One run's issues as a line names them. */
export interface Claim {
  /** As the line spells it. Null for "Collects issues #21-24", which names no series. */
  series: string | null
  /** Marvel gives one, DC almost never does. */
  year: number | null
  /** Ranges written out: "#28-31" is four issues. */
  numbers: string[]
  /** What of the issue is here when it is not all of it: "A story", "B-E stories", or
   *  "material" for "material from" and "a story from". Null for the whole issue. */
  part: string | null
}

// "collects", "Collecting:", "COLLECTING:" - but not "collected" or "collection", which
// Comic Vine and the blurbs use in passing ("collected in a new edition"). And Comic Vine's
// own way of saying it about a DC book: "In these tales from BATMAN #0, 18-20, 28, 34".
const MARKER = /\b(?:collect(?:s|ing)\b:?|(?:tales|stories) from\b)\s*/gi

// Something that can only be an issue list: a #number, or a number straight after a year.
const LOOKS_LIKE_ISSUES = /#\s*\d|\(\d{4}\)\s*#?\s*\d/

/** A blurb's paragraphs as plain text. Its HTML breaks with <br> and closes with </p>. */
function paragraphs(html: string): string[] {
  return html
    .split(/<br\s*\/?>|<\/p\s*>|<\/div\s*>|\n/i)
    .map((p) => decodeEntities(p.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

/**
 * The text after the blurb's last "collects" that is followed by an issue number, or null.
 *
 * The last rather than the first, because a label is sometimes repeated after a sentence
 * of prose ("Collects: the entire run of ... Collects: Detective Comics #0-26").
 */
export function collectingText(html: string): string | null {
  let found: string | null = null
  for (const p of paragraphs(html)) {
    for (const m of p.matchAll(MARKER)) {
      const rest = p.slice((m.index ?? 0) + m[0].length).trim()
      if (LOOKS_LIKE_ISSUES.test(rest)) found = rest
    }
  }
  return found
}

/** The blurb to show: its paragraphs, minus the one that is only the collecting line. */
export function blurbText(html: string): string {
  return paragraphs(html)
    .filter((p) => !/^collect(?:s|ing)\b/i.test(p))
    .join('\n\n')
}

const NUMBER = String.raw`\d+(?:\.\d+)?`
const RUN = new RegExp(String.raw`^#?\s*(${NUMBER})(?:\s*-\s*#?\s*(${NUMBER}))?`)

function expand(from: string, to: string | undefined): string[] {
  if (to === undefined) return [from]
  const a = Number(from)
  const b = Number(to)
  // A range of point issues, or one written backwards, is two issues rather than a guess.
  if (!Number.isInteger(a) || !Number.isInteger(b) || b < a || b - a > 500) return [from, to]
  return Array.from({ length: b - a + 1 }, (_, i) => String(a + i))
}

/**
 * The line split at the points where one claim ends and the next begins: every semicolon,
 * and a comma, "and" or "as well as" that follows a number or a closing parenthesis. Only
 * there - "Batman and Robin #9" and "Logan: Black, White & Blood (2026)" are one name each.
 */
function pieces(line: string): string[] {
  return line
    .split(/\s*;\s*/)
    .flatMap((s) => s.split(/(?<=[\d)#])\s*,\s*/))
    .flatMap((s) => s.split(/(?<=[\d)])\s+(?=(?:and|as well as)\s)/i))
}

/** The claims in a collecting line, in the order it makes them. */
export function parseCollecting(text: string): Claim[] {
  const line = text.replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim()
  const claims: Claim[] = []
  // What a bare "#12" or "and 29-33" carries on from.
  let current = null as { series: string | null; year: number | null } | null

  for (const raw of pieces(line)) {
    // A label, kept or doubled, and any prose before it: only what follows the last counts.
    let s = raw.replace(/[.\s]+$/, '').replace(/^.*\bcollect(?:s|ing)\b:?\s*/i, '').trim()
    s = s.replace(/^(?:and|as well as)\s+/i, '')
    let part: string | null = null
    const from = /^(?:material|(?:a )?story) from\s+/i
    if (from.test(s)) {
      part = 'material'
      s = s.replace(from, '')
    }
    // "Collects stories from Batman #85-94" is DC's way of saying the issues, whole.
    s = s.replace(/^stories from\s+/i, '')

    let series: string | null
    let year: number | null
    let rest: string
    const issues = /^issues?\s+(#?\s*\d.*?)(?:\s+of\s+(.+))?$/i.exec(s)
    const withYear = /^(.*?)\s*\((\d{4})\)\s*(.*)$/.exec(s)
    const withHash = /^(.*?)\s*(#.*)$/.exec(s)
    if (issues) {
      series = issues[2]?.trim() ?? current?.series ?? null
      year = issues[2] ? null : current?.year ?? null
      rest = issues[1]
    } else if (/^#?\s*\d/.test(s)) {
      series = current?.series ?? null
      year = current?.year ?? null
      rest = s
    } else if (withYear) {
      series = withYear[1]
      year = Number(withYear[2])
      rest = withYear[3]
    } else if (withHash) {
      series = withHash[1]
      year = null
      rest = withHash[2]
    } else {
      continue
    }

    const run = RUN.exec(rest.trim())
    if (!run) continue
    const after = rest.trim().slice(run[0].length)
    // "Amazing Spider-Man #1000/Queen in Black #1 CGD 2026" is a giveaway printed back to
    // back with another, not the run's #1000.
    if (after.startsWith('/')) continue
    const note = /^\s*\(([^)]*)\)/.exec(after)
    if (note) part = note[1].trim()

    series = series?.replace(/[:\s]+$/, '').trim() || null
    claims.push({ series, year, numbers: expand(run[1], run[2]), part })
    if (series) current = { series, year }
  }
  return claims
}
