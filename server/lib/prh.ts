import { decodeEntities } from './html.js'
import { MARVEL_USER_AGENT } from './marvelCalendar.js'
import type { Paperback } from './paperback.js'

/**
 * Penguin Random House's site, read for one thing: which paperbacks collect a run.
 *
 * PRH distributes Marvel's and DC's books, lists them months before they come out, and
 * prints Marvel's own `COLLECTING:` line in every blurb - which makes it the only place
 * that knows the stories of a run still being published (checked 2026-11-22 against seven
 * runs; Comic Vine's records of the same paperbacks lag by months, and Metron, League of
 * Comic Geeks and the Grand Comics Database refuse automated fetches).
 *
 * What it gives is a grouping to show, never a comic's metadata: nothing read here is
 * written onto a book.
 */

export const PRH_ORIGIN = 'https://www.penguinrandomhouse.com'

export function searchUrl(query: string): string {
  return `${PRH_ORIGIN}/search/site?q=${encodeURIComponent(query).replace(/%20/g, '+')}`
}

/** A book's page. The slug is not needed: PRH redirects the bare id to the full address. */
export function bookUrl(workId: number): string {
  return `${PRH_ORIGIN}/books/${workId}/`
}

/**
 * The books a search found, in its order.
 *
 * Results link to their book relatively; the site menu around them links absolutely, to
 * two promoted books' readers' guides, on every page. Only the relative ones are results.
 */
export function parseSearchResults(html: string): number[] {
  const ids = [...html.matchAll(/href="\/books\/(\d+)\/[^"]*"/g)].map((m) => Number(m[1]))
  return [...new Set(ids)]
}

interface DataWork {
  workId?: number | string
  isbn?: number | string | null
  title?: string
  onSaleDate?: { date?: string } | null
  format?: { code?: string } | null
  aboutTheBook?: string | null
}

/**
 * The book a page is about, or null when the page carries none.
 *
 * Everything is in one `data-work` attribute: JSON, escaped once for the attribute - and
 * its blurb escaped once more inside that, so `<b>` arrives as `&amp;lt;b&amp;gt;`.
 */
export function parseBookPage(html: string): Paperback | null {
  const attr = /data-work="([^"]*)"/.exec(html)
  if (!attr) return null
  let work: DataWork
  try {
    work = JSON.parse(decodeEntities(attr[1])) as DataWork
  } catch {
    return null
  }
  const workId = Number(work.workId)
  if (!Number.isInteger(workId) || !work.title) return null
  const isbn = work.isbn != null && /^\d{10,13}$/.test(String(work.isbn)) ? String(work.isbn) : null
  return {
    key: `prh:${workId}`,
    title: decodeEntities(work.title),
    onSale: work.onSaleDate?.date?.slice(0, 10) ?? null,
    format: work.format?.code ?? null,
    about: decodeEntities(work.aboutTheBook ?? ''),
    isbn,
    url: bookUrl(workId),
    // PRH serves every book's cover by its ISBN alone.
    coverUrl: isbn ? `https://images.penguinrandomhouse.com/cover/${isbn}` : null,
  }
}

/**
 * Fetch one page. Under the agent Marvel's calendar already uses - it says plainly who is
 * calling and why, and PRH answers it (measured 2026-11-22).
 */
export async function fetchPrhPage(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'user-agent': MARVEL_USER_AGENT } })
  if (!res.ok) throw new Error(`Penguin Random House ${res.status} ${res.statusText}`.trim())
  return res.text()
}
