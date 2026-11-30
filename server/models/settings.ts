import { DEFAULT_STAR_WARS_TITLES, applyStarWarsTitles, cleanTitles } from '../lib/universe.js'
import type { Db } from '../types.js'

/**
 * How many downloads may run at once.
 *
 * The ceiling is calibrated to the Comic Vine budget rather than to the file host:
 * each download builds its own throttled client, so N downloads make N times the
 * requests. Five is comfortable against 200 an hour; it is also low enough that a
 * mistyped number cannot open twenty connections to a scraped file host.
 */
export const CONCURRENCY_MIN = 1
export const CONCURRENCY_MAX = 5
export const CONCURRENCY_DEFAULT = 1

const CONCURRENCY_KEY = 'download_concurrency'

export function getSetting(db: Db, key: string): string | undefined {
  const row = db.prepare('SELECT value FROM setting WHERE key = ?').get(key) as
    { value: string } | undefined
  return row?.value
}

export function setSetting(db: Db, key: string, value: string): void {
  db.prepare(
    'INSERT INTO setting (key, value) VALUES (?, ?) ' +
    'ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, value)
}

/**
 * The pool size. Clamped on read as well as on write: a row put there by hand, or
 * written by a future version with a wider range, must not make the pool take
 * unbounded work. Anything unparseable reads as the default rather than NaN.
 */
export function getDownloadConcurrency(db: Db): number {
  const raw = getSetting(db, CONCURRENCY_KEY)
  const n = Number(raw)
  if (raw == null || !Number.isFinite(n)) return CONCURRENCY_DEFAULT
  return Math.min(Math.max(Math.trunc(n), CONCURRENCY_MIN), CONCURRENCY_MAX)
}

/** False, and nothing written, when `n` is not a whole number inside the range. */
export function setDownloadConcurrency(db: Db, n: number): boolean {
  if (!Number.isInteger(n) || n < CONCURRENCY_MIN || n > CONCURRENCY_MAX) return false
  setSetting(db, CONCURRENCY_KEY, String(n))
  return true
}

const COMIC_VINE_KEY = 'comic_vine_api_key'

/**
 * The Comic Vine key as it stands right now.
 *
 * The empty string when unset rather than `undefined`: every guard in the app asks
 * `if (!key)`, and the two shapes would read identically at those sites while differing
 * everywhere else.
 */
export function getComicVineKey(db: Db): string {
  return getSetting(db, COMIC_VINE_KEY) ?? ''
}

/** Trimmed on the way in - a pasted key carries whitespace, and a trailing newline in a
 *  query string is a rejected key with no visible cause. The empty string clears it. */
export function setComicVineKey(db: Db, key: string): void {
  setSetting(db, COMIC_VINE_KEY, key.trim())
}

const HIDE_PAGE_BAR_KEY = 'hide_page_bar'

/**
 * Whether the reader hides the scrubber and page counter while you read.
 *
 * Stored as `'1'`/`'0'` and read as exactly `'1'`: an absent row, or one some other
 * version wrote in some other shape, reads as "shown". Hiding a control is the surprising
 * answer of the two, and it is never the one a value we do not recognise gets to give.
 */
export function getHidePageBar(db: Db): boolean {
  return getSetting(db, HIDE_PAGE_BAR_KEY) === '1'
}

export function setHidePageBar(db: Db, hide: boolean): void {
  setSetting(db, HIDE_PAGE_BAR_KEY, hide ? '1' : '0')
}

const FOLLOWING_LAYOUT_KEY = 'following_layout'

/** How the Following page draws its Available tab. */
export type FollowingLayout = 'covers' | 'rows'

/**
 * How the Following page draws what is available: the grid of covers it always was, or
 * one follow a line, its cover beside the story of the comic on it.
 *
 * Read as `'rows'` only when that is exactly what is stored; anything else - nothing yet,
 * or a shape some other version wrote - is the grid the page has always been.
 */
export function getFollowingLayout(db: Db): FollowingLayout {
  return getSetting(db, FOLLOWING_LAYOUT_KEY) === 'rows' ? 'rows' : 'covers'
}

export function setFollowingLayout(db: Db, layout: FollowingLayout): void {
  setSetting(db, FOLLOWING_LAYOUT_KEY, layout)
}

const DEFAULT_UNIVERSE_KEY = 'default_universe'

/**
 * The universe the library opens on. Null until one is chosen - the library then opens on
 * the universe with the most runs, so this is a preference, never a requirement.
 */
export function getDefaultUniverse(db: Db): string | null {
  return getSetting(db, DEFAULT_UNIVERSE_KEY) || null
}

/** An empty string clears it, back to "the one with the most runs". */
export function setDefaultUniverse(db: Db, universe: string): void {
  setSetting(db, DEFAULT_UNIVERSE_KEY, universe.trim())
}

const STAR_WARS_TITLES_KEY = 'star_wars_titles'

/**
 * The words and phrases that shelve a run under Star Wars. The built-in list until it is
 * edited; a stored value that is not a list of strings reads as the built-in one too, so
 * a damaged row cannot take every Star Wars run off its shelf.
 */
export function getStarWarsTitles(db: Db): string[] {
  const stored = getSetting(db, STAR_WARS_TITLES_KEY)
  if (stored) {
    try {
      const parsed: unknown = JSON.parse(stored)
      if (Array.isArray(parsed) && parsed.every((t) => typeof t === 'string')) return parsed
    } catch { /* falls through to the built-in list */ }
  }
  return DEFAULT_STAR_WARS_TITLES
}

/** Null forgets the edit and puts the built-in list back. Takes effect at once. */
export function setStarWarsTitles(db: Db, titles: string[] | null): string[] {
  if (titles === null) db.prepare('DELETE FROM setting WHERE key = ?').run(STAR_WARS_TITLES_KEY)
  else setSetting(db, STAR_WARS_TITLES_KEY, JSON.stringify(cleanTitles(titles)))
  const inForce = getStarWarsTitles(db)
  applyStarWarsTitles(inForce)
  return inForce
}
