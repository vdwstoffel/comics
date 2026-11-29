import { normaliseName } from './storyGroups.js'

/**
 * A run's "Collected Editions" list, as Comic Vine's volume page writes it: a line of books
 * under each heading - "Epic Collection:", "Marvel Masterworks:" - each book a link to its
 * own record and the issues it holds, "Vol. 3: Spider-Man No More (#39-52)".
 *
 * The list is written by hand, by whoever edited the page, and reads like it: headings in
 * <h4>, in <p>, or none at all; a range with no "#", one with no closing bracket, one with
 * none; German and Spanish editions beside the American ones. So this reads leniently and
 * leaves out what it cannot place, rather than guessing.
 */

export interface ListedEdition {
  /** As the list names it: "Vol. 3: Spider-Man No More". */
  text: string
  /** What it is under - "Epic Collection" - or null in a list with no headings. */
  heading: string | null
  /** Its own record on Comic Vine, where the list links one. */
  ref: { kind: 'issue' | 'volume'; id: number } | null
  /** The issues it holds, as the list writes them - "#378-380" - or null where it gives none. */
  range: string | null
}

export interface StoryEdition extends ListedEdition {
  /** 0 for the run's Epic Collection, which groups it first; 1 for a book named for a story. */
  rank: 0 | 1
  /** What to call it, the run's name in front where the list leaves it off. */
  title: string
}

const decode = (s: string) => s
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&rsquo;|&lsquo;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
const textOf = (html: string) => decode(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()

// A whole section that is not the run's own books: other countries', books mostly of other
// series that reprint an issue of this one, and the lines that number a run rather than
// tell it - which the run is grouped by only as Epic Collection, then books named for a story.
const SKIP_HEADING = /non-?\s*u\.?s|translated|from other|also in|other (?:collected|various)|misc|masterworks|omnibus|essential|archives|showcase|firsts|visionaries|\bin hc\b|hardcover|treasury/i
// The same, said of one book.
const SKIP_BOOK = /omnibus|masterworks|\bessential\b|marvel select|unwrapped/i
const LANGUAGE = /\((?:german|spanish|french|italian|portuguese|dutch|russian|japanese|brazilian)\)/i
const EPIC = /epic collection/i

/** The list's section of a volume description: from its heading to the next <h2>. */
function section(html: string): string | null {
  const heading = /<(h[1-5]|p)[^>]*>(?:(?!<\/\1>).)*collected editions(?:(?!<\/\1>).)*<\/\1>/is.exec(html)
  if (!heading) return null
  const rest = html.slice(heading.index + heading[0].length)
  const end = rest.search(/<h2[\s>]/i)
  return end === -1 ? rest : rest.slice(0, end)
}

/**
 * "Vol. 3: Spider-Man No More (#39-52)" is the book and its issues. The range is the first
 * bracket that opens on a number - a title can carry brackets of its own - and runs to the
 * end, a closing bracket or not: "(#181-192" is still #181-192, and "(#1 (A & C Stories),
 * 2-11)" keeps its own inner brackets.
 */
function splitRange(text: string): { title: string; range: string | null } {
  const m = /\s*\((#?\s*-?\d.*)$/.exec(text.trim())
    // "(Vol. 2's #20-29)": a range, if not one of this run's.
    ?? /\s*\(([^()]*#[^()]*)\)\s*$/.exec(text.trim())
  if (!m) return { title: text.trim(), range: null }
  const title = text.slice(0, m.index).trim()
  let range = m[1].trim()
  if (range.endsWith(')') && (range.match(/\(/g)?.length ?? 0) < (range.match(/\)/g)?.length ?? 0)) range = range.slice(0, -1)
  return { title, range: range.trim() }
}

/** Every book in a volume description's list, in the order it gives them. Empty when there is no list. */
export function readCollectedEditions(html: string): ListedEdition[] {
  const body = section(html)
  if (!body) return []
  const out: ListedEdition[] = []
  let heading: string | null = null
  for (const m of body.matchAll(/<(h[2-6]|p|li)[^>]*>(.*?)<\/\1>/gis)) {
    const [, tag, inner] = m
    if (tag.toLowerCase() !== 'li') {
      const text = textOf(inner)
      // A heading is a line on its own; a sentence - "Contains Avengers and New Avengers
      // series." - is a note, and the heading it sits under still stands.
      if (text && text.length <= 60 && !/\.\s*$/.test(text)) heading = text.replace(/:\s*$/, '')
      continue
    }
    const text = textOf(inner)
    // Another country's edition is not a book you are missing.
    if (!text || LANGUAGE.test(text)) continue
    const link = /\/(4000|4050)-(\d+)\//.exec(inner)
    const { title, range } = splitRange(text)
    out.push({
      // "Vol: 24: Invasion of the Spider-Slayers" is how one was typed.
      text: title.replace(/^vol(?:ume)?\s*[.:]?\s*:?\s*(?=\d)/i, 'Vol. '),
      heading,
      ref: link ? { kind: link[1] === '4000' ? 'issue' : 'volume', id: Number(link[2]) } : null,
      range,
    })
  }
  return out
}

const NUMBER_WORDS = new Set(['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'])
const GENERIC = new Set(['the', 'a', 'an', 'of', 'complete', 'collection', 'ultimate', 'deluxe', 'edition', 'epic', 'hc', 'tpb', 'vol', 'volume', 'book', 'part'])

/**
 * Whether a book is named for a story - "Vol. 1: The Court of Owls", "The Complete Clone
 * Saga Epic Book 2", "Brand New Day: The Complete Collection Vol. 1" - rather than for the
 * run or the people who made it: "Venom by Donny Cates Volume 1" is two story books bound
 * together. A book called just what the run is - "Secret Wars" - is the run's own, and
 * counts.
 */
export function namesAStory(title: string, runName: string): boolean {
  // "Venom by Donny Cates: Rex" names Rex; "... by Donny Cates Volume 1" names nobody's story.
  const by = /\bby\b(.*)$/i.exec(title)
  let rest = title
  if (by) {
    const colon = by[1].indexOf(':')
    if (colon === -1) return false
    rest = by[1].slice(colon + 1)
  }
  const run = new Set(normaliseName(runName).split(' '))
  const words = normaliseName(rest).split(' ').filter(Boolean)
  const numbered = words.some((w) => /^\d+$/.test(w) || NUMBER_WORDS.has(w))
  const left = words.filter((w) => !run.has(w) && !GENERIC.has(w) && !NUMBER_WORDS.has(w) && !/^\d+$/.test(w))
  return left.length > 0 || (!numbered && !by)
}

/**
 * The books a run is grouped by, of everything its list names: its Epic Collection first,
 * then books named for a story. Each comes with what to call it - the list writes "Vol. 3:
 * Spider-Man No More" under its heading, which on its own does not say whose.
 *
 * A range the list gives for another volume - "Revenge of the Green Goblin (Vol. 2's
 * #20-29)" - is dropped, so it can never be read as this run's #20-29. The book stays; its
 * own record says what it holds.
 */
export function pickStoryEditions(entries: ListedEdition[], runName: string): StoryEdition[] {
  const out: StoryEdition[] = []
  const seen = new Set<string>()
  for (const entry of entries) {
    if (entry.heading && SKIP_HEADING.test(entry.heading)) continue
    if (SKIP_BOOK.test(entry.text)) continue
    const epic = EPIC.test(entry.heading ?? '') || EPIC.test(entry.text)
    if (!epic && !namesAStory(entry.text, runName)) continue
    // "Vol. 3: Spider-Man No More" says neither whose nor which line; the heading and the
    // run's name do.
    const title = /^vol(?:ume|\.)?\s*\d/i.test(entry.text)
      ? `${runName}${epic && !EPIC.test(entry.text) ? ' Epic Collection' : ''} ${entry.text}`
      : entry.text
    const key = normaliseName(title)
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      ...entry,
      range: entry.range && /\bvol/i.test(entry.range) ? null : entry.range,
      rank: epic ? 0 : 1,
      title,
    })
  }
  return out
}
