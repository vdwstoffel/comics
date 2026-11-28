import type { Paperback } from '../lib/paperback.js'
import { bookNames, groupRun, normaliseName, seriesNamed } from '../lib/storyGroups.js'
import type { PaperbackGroup } from '../lib/storyGroups.js'
import { arcIdsOfIssues } from '../models/arcs.js'
import { getRunPaperbacks } from '../models/paperbacks.js'
import { runVolumes } from './paperbackLookup.js'
import { heldOrReadArc, withLibraryState } from './arcView.js'
import type { ArcIssueView } from './arcView.js'
import type { ComicVineClient } from '../lib/comicvine.js'
import type { Db, Edition } from '../types.js'

export interface PaperbackView {
  /** 'prh:<work id>' or 'cv:<issue id>'. */
  key: string
  /** Its volume number in the run's line of paperbacks; null for a one-off. */
  vol: number | null
  title: string
  /** The title without the run's name a line repeats on every book - "Vol. 3: Resolute" -
   *  for where the run is already named. A one-off's whole title. */
  short: string
  onSale: string | null
  blurb: string
  /** Its page on Penguin Random House, or on Comic Vine for one PRH no longer lists. */
  url: string
  coverUrl: string | null
  /** The run's issues in it. */
  issues: PaperbackGroup['issues']
  /** How many of the run's issues it collects that Comic Vine does not list yet. */
  toCome: number
  /** A crossover's own book - "Amazing Spider-Man/Venom: Death Spiral" - prints other
   *  series' issues as well as the run's: everything its list names, in reading order. */
  readingOrder?: ArcIssueView[]
}

/** "Amazing Spider-Man Vol. 3: Resolute" is "Vol. 3: Resolute" under the run's own name. */
export function shortTitle(title: string): string {
  return /\bVol(?:ume|\.)?\s*\d+.*$/i.exec(title)?.[0] ?? title
}

/**
 * Everything a crossover's own book prints, in the order it is read, or nothing for a book
 * that prints only the run.
 *
 * Penguin Random House says what is in the book - "Amazing Spider-Man (2025) #23-27, Venom
 * (2025) #255-257, ..." - but not which comic each of those is, nor in what order they are
 * read. Comic Vine's arc knows both, so it is looked up for that and for nothing else: an
 * issue is drawn only when the book's own list names it, and the arc groups nothing. A
 * book whose list names no other series - Batman Vol. 5: Zero Year, though every issue in
 * it is a crossover's - never asks.
 */
async function readingOrderOf(
  db: Db,
  cv: ComicVineClient | null,
  book: Paperback,
  group: PaperbackGroup,
  run: { names: Set<string>; volumeIds: Set<number> },
): Promise<ArcIssueView[] | undefined> {
  if (![...seriesNamed(book)].some((name) => !run.names.has(name))) return undefined
  const own = new Set(group.issues.map((i) => i.id))
  // Comic Vine files reprints of a run under the run's own name, and "Batman #25" in one
  // is no other series' part.
  const isRun = (issue: { volumeId?: number; volumeName?: string }) =>
    (issue.volumeId != null && run.volumeIds.has(issue.volumeId)) || run.names.has(normaliseName(issue.volumeName ?? ''))

  for (const arcId of arcIdsOfIssues(db, [...own]).get(group.issues[0].id) ?? []) {
    const arc = await heldOrReadArc(db, cv, arcId)
    if (!arc || ![...own].every((id) => arc.issues.some((a) => a.id === id))) continue
    const printed = arc.issues.filter((a) => (isRun(a) ? own.has(a.id) : bookNames(book, a)))
    if (printed.some((a) => !isRun(a))) return withLibraryState(db, printed)
  }
  return undefined
}

/**
 * A run's stories: the paperbacks that collect it, from what the last look found. Nothing
 * here looks anything up on Penguin Random House - that is the stories route's business.
 * `cv` is asked only for a crossover's arc that is not held yet; null keeps to what is.
 */
export async function runStories(db: Db, cv: ComicVineClient | null, edition: Edition): Promise<PaperbackView[]> {
  const volumeId = edition.comicvineId
  if (volumeId == null) return []
  const run = runVolumes(db, edition)
  const books = getRunPaperbacks(db, volumeId)
  const runIs = {
    names: new Set(run.map((v) => normaliseName(v.name))),
    volumeIds: new Set([volumeId, ...edition.cvParts.map((p) => p.volumeId), ...edition.cvAnnuals.map((a) => a.volumeId)]),
  }

  const groups: PaperbackView[] = []
  for (const g of groupRun(run, books)) {
    const book = books.find((b) => b.key === g.key)!
    const readingOrder = await readingOrderOf(db, cv, book, g, runIs)
    groups.push({
      key: g.key,
      vol: g.vol,
      title: g.title,
      short: g.vol != null ? shortTitle(g.title) : g.title,
      onSale: g.onSale,
      blurb: g.blurb,
      url: g.url,
      coverUrl: g.coverUrl,
      issues: g.issues,
      toCome: g.toCome,
      ...(readingOrder ? { readingOrder } : {}),
    })
  }
  return groups
}
