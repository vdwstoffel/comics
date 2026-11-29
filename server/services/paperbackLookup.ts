import { collectingText } from '../lib/collectingLine.js'
import { pickStoryEditions, readCollectedEditions } from '../lib/collectedEditions.js'
import type { StoryEdition } from '../lib/collectedEditions.js'
import { fetchPrhPage, parseBookPage, parseSearchResults, searchUrl, bookUrl } from '../lib/prh.js'
import type { Paperback } from '../lib/paperback.js'
import { groupRun, lineOf, normaliseName } from '../lib/storyGroups.js'
import type { PaperbackGroup, RunVolume } from '../lib/storyGroups.js'
import { createComicVine } from '../lib/comicvine.js'
import type { ComicVineClient } from '../lib/comicvine.js'
import { createMutex } from '../lib/mutex.js'
import { getPaperback, savePaperback, setRunPaperbacks } from '../models/paperbacks.js'
import type { ListPlace } from '../models/paperbacks.js'
import { cacheVolumeRecord, getCachedVolumeRecord } from '../models/volumeRecord.js'
import { getCachedVolumeIssues } from '../models/volumeIssues.js'
import { listBooksByEdition } from '../models/books.js'
import { getEdition } from '../models/editions.js'
import { getComicVineKey } from '../models/settings.js'
import type { Db, Edition } from '../types.js'

/**
 * Finding a run's paperbacks, in the background: on Penguin Random House, and on Comic
 * Vine for the ones PRH no longer lists.
 *
 * A run is looked up when its page is opened and the last look is more than a week old,
 * and when Refresh is pressed. New paperbacks are announced months ahead, every few
 * months, so a week is plenty - and it keeps the reading of someone else's site to a
 * search or two and a dozen pages per run per week, one request at a time.
 */

const DAY = 24 * 60 * 60 * 1000
export const RECHECK_AFTER_MS = 7 * DAY
// A published book's blurb does not change. A preorder's does - "TBA" becomes issue
// numbers - so one is re-read on every weekly look.
const RELEASED_BOOK_MAX_AGE_MS = 60 * DAY
const PREORDER_BOOK_MAX_AGE_MS = 6 * DAY
// A look that failed - PRH down, or its pages changed - is not retried on every view.
const RETRY_FAILED_AFTER_MS = 60 * 60 * 1000
// A search shows ten books. The extra searches for volumes it did not show stop here.
const MAX_GAP_SEARCHES = 8
// Comic Vine keeps a run's paperbacks as issues of a volume of their own, sometimes two.
const MAX_CV_TRADE_VOLUMES = 3

// The run's own list of collected editions: one volume of collected editions can be a whole
// line of books, and is read for the one the list means. Past this many such volumes the
// rest are left as the list describes them.
const MAX_LINE_VOLUMES = 10

type TradeReader = Pick<ComicVineClient,
  'searchIssueNames' | 'listVolumeIssueTexts' | 'getVolume' | 'listIssueTextsByIds' | 'listVolumeFirstIssues'>

export interface LookupOptions {
  /** Injected so tests never touch the network. */
  fetchPage?: (url: string) => Promise<string>
  /** Between requests, so a look reads the site at a person's pace. Tests pass 0. */
  pauseMs?: number
  now?: () => Date
  /** Comic Vine, for the paperbacks PRH no longer lists. Null leaves them out. When not
   *  given, the app's own client - while a key is set. */
  cv?: TradeReader | null
}

/** A run's name as a search wants it: Comic Vine's, without the "The" no cover carries. */
function runName(edition: Edition): string {
  return (edition.cvName ?? edition.name.replace(/\s*\(\d{4}\)\s*$/, '')).replace(/^the\s+/i, '')
}

/**
 * The run as its stories are read against: its own volume, its parts and its annuals,
 * each under the name and year a collecting line would give it. From what the run's page
 * view already cached - nothing here asks Comic Vine - and empty until it has.
 */
export function runVolumes(db: Db, edition: Edition): RunVolume[] {
  if (edition.comicvineId == null) return []
  const own = getCachedVolumeIssues(db, edition.comicvineId, Infinity)
  if (!own) return []
  const other = (annual: boolean) => (part: { volumeId: number; name: string | null; startYear: number | null }): RunVolume[] => {
    const held = getCachedVolumeIssues(db, part.volumeId, Infinity)
    return held && part.name ? [{ name: part.name, startYear: part.startYear, issues: held.issues, ...(annual ? { annual } : {}) }] : []
  }
  return [
    { name: edition.cvName ?? edition.name, startYear: edition.cvStartYear, issues: own.issues },
    ...edition.cvParts.flatMap(other(false)),
    ...edition.cvAnnuals.flatMap(other(true)),
  ]
}

/** The run's two most frequent writers. Two, because a back-up writer is sometimes credited first. */
function writersOf(db: Db, edition: Edition): string[] {
  const counts = new Map<string, number>()
  for (const book of listBooksByEdition(db, edition.id)) {
    const writer = book.writer?.split(/,|&|\band\b/)[0]?.trim()
    if (writer) counts.set(writer, (counts.get(writer) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([w]) => w)
}

/**
 * What to search for: the run's name with each of its writers. A run's name alone finds
 * every X-Men book ever printed; with the writer, its own paperbacks come first.
 */
export function searchQueries(db: Db, edition: Edition): string[] {
  const writers = writersOf(db, edition)
  const name = runName(edition)
  return writers.length > 0 ? writers.map((w) => `${name} ${w}`) : [name]
}

/** The numbered line the run's books mostly belong to, with the volumes of it found. */
function primaryLine(groups: PaperbackGroup[]) {
  const lines = new Map<string, { prefix: string; vols: Set<number>; tags: Set<string> }>()
  for (const g of groups) {
    const line = lineOf(g.title)
    if (!line) continue
    const entry = lines.get(line.key) ?? { prefix: line.prefix, vols: new Set<number>(), tags: new Set<string>() }
    entry.vols.add(line.vol)
    // "Batman Vol. 5: Zero Year - Dark City (The New 52)": the tag a line's titles carry.
    for (const tag of g.title.matchAll(/\(([^)]+)\)\s*$/g)) entry.tags.add(tag[1])
    lines.set(line.key, entry)
  }
  return [...lines.values()].sort((a, b) => b.vols.size - a.vols.size)[0]
}

/**
 * Searches for the books of the run's line a search did not show, most useful first.
 * Results come newest first, ten to a page, so a long line loses its first volumes: having
 * found Vol. 3 to 12, ask for Vol. 1 and Vol. 2 by name. A line whose titles carry a tag -
 * DC's "(The New 52)" - is asked for by its tag and writer before anything else, which on
 * Batman (2011) finds nine volumes in one search; without it "Batman Vol. 1" finds every
 * other Batman's. The tag goes without its "The", which PRH's search weighs against.
 */
function gapQueries(groups: PaperbackGroup[], writers: string[]): string[] {
  const line = primaryLine(groups)
  if (!line) return []
  const tag = [...line.tags][0]?.replace(/^the\s+/i, '')
  const missing: number[] = []
  for (let n = 1; n < Math.max(...line.vols); n++) if (!line.vols.has(n)) missing.push(n)
  if (missing.length === 0) return []
  return [
    ...(tag ? (writers.length > 0 ? writers : ['']).map((w) => `${line.prefix} ${tag} ${w}`.trim()) : []),
    ...missing.map((n) => `${line.prefix} Vol. ${n}${tag ? ` ${tag}` : ''}`),
  ]
}

/**
 * Whether the run has issues no book holds BEFORE the last one a book does - a hole in its
 * middle, which an out-of-print paperback leaves. Issues after the last book are only the
 * ones not collected yet, and Comic Vine knows no more about those than PRH does.
 */
function hasHole(run: RunVolume[], groups: PaperbackGroup[]): boolean {
  const order = run[0]?.issues ?? []
  const held = new Set(groups.flatMap((g) => g.issues.map((i) => i.id)))
  const last = order.reduce((at, issue, n) => (held.has(issue.id) ? n : at), -1)
  return order.slice(0, last).some((issue) => !held.has(issue.id)) || (last === -1 && order.length > 0)
}

/** Comic Vine's records of a run's paperbacks: the issues of its volumes of collected editions. */
async function comicVineTrades(cv: TradeReader, edition: Edition, run: RunVolume[]): Promise<Paperback[]> {
  const name = runName(edition)
  const names = new Set(run.map((v) => normaliseName(v.name)))
  const own = new Set([edition.comicvineId, ...edition.cvParts.map((p) => p.volumeId), ...edition.cvAnnuals.map((a) => a.volumeId)])
  const volumes = new Map<number, string>()
  for (const query of [`${name} Volume 1`, `${name} Vol. 1`]) {
    for (const hit of await cv.searchIssueNames(query)) {
      if (hit.volumeId == null || own.has(hit.volumeId) || !hit.volumeName) continue
      // An issue named "Volume 1: The Court of Owls" in a volume named for the run.
      if (!/^Vol(?:ume|\.)?\s*\d/i.test(hit.name ?? '') || !names.has(normaliseName(hit.volumeName))) continue
      volumes.set(hit.volumeId, hit.volumeName)
    }
  }
  const books: Paperback[] = []
  for (const [volumeId, volumeName] of [...volumes].slice(0, MAX_CV_TRADE_VOLUMES)) {
    for (const issue of await cv.listVolumeIssueTexts(volumeId)) {
      if (!issue.name || !issue.description || !collectingText(issue.description)) continue
      books.push({
        key: `cv:${issue.id}`,
        title: `${volumeName} ${issue.name}`,
        onSale: issue.storeDate ?? issue.coverDate ?? null,
        format: null,
        about: issue.description,
        isbn: null,
        url: issue.siteUrl ?? `https://comicvine.gamespot.com/issue/4000-${issue.id}/`,
        coverUrl: issue.coverUrl ?? null,
      })
    }
  }
  return books
}

/**
 * The books of the run's own "Collected Editions" list on Comic Vine - the ones the run is
 * grouped by: its Epic Collection, then books named for a story (lib/collectedEditions).
 *
 * Each is read from its own record, which says everything it prints - Maximum Carnage is
 * ASM #378-380 and three other series besides - with its cover and its blurb. All of them
 * in a request or two, however long the list: one for the volumes it links, one for the
 * books. A book the list links no record for, or whose record cannot be found, is kept as
 * the list describes it, a name and the issues it holds.
 *
 * Keyed by the run, `cvl:<run volume>:<book>`: two runs' lists can name one book two ways,
 * and the name is what places it in a line.
 */
async function listedBooks(db: Db, cv: TradeReader, edition: Edition, maxAgeMs: number): Promise<Array<{ book: Paperback; place: ListPlace }>> {
  const volumeId = edition.comicvineId!
  // The list is edited by hand, so it is read again with each look rather than once.
  let record = getCachedVolumeRecord(db, volumeId, maxAgeMs)
  if (!record) {
    record = await cv.getVolume(volumeId)
    cacheVolumeRecord(db, volumeId, record)
  }
  const picked = pickStoryEditions(readCollectedEditions(record.descriptionHtml ?? ''), edition.cvName ?? edition.name)
  if (picked.length === 0) return []

  // A volume of one book is that book. A volume that is a line of them is read for the one
  // the list means, by the number it ends on: "... Book 3" is its #3.
  const volumeIds = [...new Set(picked.flatMap((p) => (p.ref?.kind === 'volume' ? [p.ref.id] : [])))]
  const volumes = new Map((await cv.listVolumeFirstIssues(volumeIds)).map((v) => [v.id, v]))
  const lines = new Map<number, Awaited<ReturnType<TradeReader['listVolumeIssueTexts']>>>()
  const issueOf = new Map<StoryEdition, number>()
  for (const p of picked) {
    if (!p.ref) continue
    if (p.ref.kind === 'issue') {
      issueOf.set(p, p.ref.id)
      continue
    }
    const volume = volumes.get(p.ref.id)
    if (!volume) continue
    if (volume.count <= 1) {
      if (volume.firstIssueId != null) issueOf.set(p, volume.firstIssueId)
      continue
    }
    const n = /(?:vol(?:ume|\.)?|book)\s*(\d+)\s*$/i.exec(p.text)?.[1]
    if (n == null) continue
    if (!lines.has(volume.id)) {
      if (lines.size >= MAX_LINE_VOLUMES) continue
      lines.set(volume.id, await cv.listVolumeIssueTexts(volume.id))
    }
    const hit = lines.get(volume.id)!.find((i) => (i.number ?? '').replace(/^0+(?=\d)/, '') === n)
    if (hit) issueOf.set(p, hit.id)
  }
  const texts = new Map((await cv.listIssueTextsByIds([...new Set(issueOf.values())])).map((t) => [t.id, t]))

  return picked.map((p) => {
    const text = texts.get(issueOf.get(p) ?? -1)
    const place: ListPlace = { rank: p.rank, range: p.range }
    if (!text) {
      return {
        place,
        book: {
          key: `cvl:${volumeId}:${normaliseName(p.title).replace(/ /g, '-')}`,
          title: p.title, onSale: null, format: null, about: '', isbn: null, coverUrl: null,
          // Where the list that names it is.
          url: edition.cvSiteUrl ?? `https://comicvine.gamespot.com/volume/4050-${volumeId}/`,
        },
      }
    }
    return {
      place,
      book: {
        key: `cvl:${volumeId}:${text.id}`,
        title: p.title,
        onSale: text.storeDate ?? text.coverDate ?? null,
        format: null,
        about: text.description ?? '',
        isbn: null,
        url: text.siteUrl ?? `https://comicvine.gamespot.com/issue/4000-${text.id}/`,
        coverUrl: text.coverUrl ?? null,
      },
    }
  })
}

/** Look a run up and save what was found. Throws when PRH cannot be read. */
export async function lookupPaperbacks(db: Db, edition: Edition, opts: LookupOptions = {}): Promise<void> {
  const volumeId = edition.comicvineId
  if (volumeId == null) return
  const fetchPage = opts.fetchPage ?? fetchPrhPage
  const pauseMs = opts.pauseMs ?? 700
  const now = opts.now ?? (() => new Date())
  const cv = opts.cv !== undefined
    ? opts.cv
    : getComicVineKey(db) ? createComicVine({ apiKey: () => getComicVineKey(db) }) : null

  let first = true
  const get = async (url: string) => {
    if (!first && pauseMs > 0) await new Promise((r) => setTimeout(r, pauseMs))
    first = false
    return fetchPage(url)
  }

  const fresh = (held: { book: Paperback; fetchedAt: string }) => {
    const today = now().toISOString().slice(0, 10)
    const maxAge = held.book.onSale && held.book.onSale <= today ? RELEASED_BOOK_MAX_AGE_MS : PREORDER_BOOK_MAX_AGE_MS
    return now().getTime() - new Date(held.fetchedAt).getTime() <= maxAge
  }
  const readBook = async (workId: number): Promise<Paperback | null> => {
    const held = getPaperback(db, `prh:${workId}`)
    if (held && fresh(held)) return held.book
    const book = parseBookPage(await get(bookUrl(workId)))
    if (book) savePaperback(db, book, now().toISOString())
    return book
  }

  // The run's own list first: where it has one, it leads (lib/storyGroups). Never failing
  // the look - Penguin Random House's answer stands without it.
  const found = new Map<string, Paperback>()
  const listed = new Map<string, ListPlace>()
  if (cv) {
    try {
      for (const { book, place } of await listedBooks(db, cv, edition, RECHECK_AFTER_MS)) {
        savePaperback(db, book, now().toISOString())
        found.set(book.key, book)
        listed.set(book.key, place)
      }
    } catch (err) {
      console.warn(`paperbacks: the list of collected editions for volume ${volumeId} could not be read:`, err)
    }
  }

  const search = async (query: string) => {
    for (const workId of parseSearchResults(await get(searchUrl(query)))) {
      const book = await readBook(workId)
      // A book that never says what it collects can say nothing about any run.
      if (book && collectingText(book.about)) found.set(book.key, book)
    }
  }

  const run = runVolumes(db, edition)
  const writers = writersOf(db, edition)
  const asked = new Set(searchQueries(db, edition))
  for (const query of asked) await search(query)
  // One at a time, working out the next from what has been found so far: a volume found by
  // one search can carry the tag that finds the rest in the next.
  for (let budget = MAX_GAP_SEARCHES; budget > 0; budget--) {
    const next = gapQueries(groupRun(run, [...found.values()]), writers).find((q) => !asked.has(q))
    if (!next) break
    asked.add(next)
    await search(next)
  }

  // What PRH no longer lists, from Comic Vine. Only for a hole in the middle of the run, and
  // never failing the look: PRH's answer stands on its own.
  if (cv && hasHole(run, groupRun(run, [...found.values()]))) {
    try {
      for (const book of await comicVineTrades(cv, edition, run)) {
        savePaperback(db, book, now().toISOString())
        found.set(book.key, book)
      }
    } catch (err) {
      console.warn(`paperbacks: Comic Vine's trades for volume ${volumeId} could not be read:`, err)
    }
  }

  setRunPaperbacks(db, volumeId, [...found.keys()], now().toISOString(), listed)
}

export interface PaperbackLookups {
  /**
   * Look a run up in the background, unless a look for it is already waiting or running,
   * or the last one failed within the hour (`force` skips only that last wait). Returns at
   * once; the page asks again to see what was found.
   */
  start: (editionId: number, volumeId: number, force?: boolean) => void
  isLookingUp: (volumeId: number) => boolean
}

/**
 * The lookups of one server: one at a time, in the order asked for, so opening five runs
 * in a row reads the site one request after another rather than five at once.
 */
export function createPaperbackLookups(db: Db, opts: LookupOptions = {}): PaperbackLookups {
  const queue = createMutex()
  const pending = new Set<number>()
  const failedAt = new Map<number, number>()

  return {
    start(editionId, volumeId, force = false) {
      if (pending.has(volumeId)) return
      const failed = failedAt.get(volumeId)
      if (!force && failed != null && Date.now() - failed < RETRY_FAILED_AFTER_MS) return
      pending.add(volumeId)
      void queue(async () => {
        // Read again when its turn comes: the run may have been re-matched while it waited.
        const edition = getEdition(db, editionId)
        if (edition?.comicvineId === volumeId) await lookupPaperbacks(db, edition, opts)
      })
        .then(() => failedAt.delete(volumeId))
        .catch((err) => {
          failedAt.set(volumeId, Date.now())
          console.warn(`paperbacks: could not look up volume ${volumeId}:`, err)
        })
        .finally(() => pending.delete(volumeId))
    },
    isLookingUp: (volumeId) => pending.has(volumeId),
  }
}
