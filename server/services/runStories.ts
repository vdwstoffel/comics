import type { Paperback } from '../lib/paperback.js'
import { bookNames, groupRun, normaliseName, seriesNamed } from '../lib/storyGroups.js'
import type { PaperbackGroup, RunVolume } from '../lib/storyGroups.js'
import { interleaveByDate } from '../lib/runAnnuals.js'
import { arcIdsOfIssues } from '../models/arcs.js'
import { getRunPaperbacks } from '../models/paperbacks.js'
import { runVolumes } from './paperbackLookup.js'
import { heldOrReadArc, withLibraryState } from './arcView.js'
import type { ArcIssueView } from './arcView.js'
import type { ComicVineClient, CvArcIssue, CvStoryArc } from '../lib/comicvine.js'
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

// Arcs not held yet are asked of Comic Vine while the page waits, so a page view asks for
// this many at most; the rest are read on a later view.
const ARC_READS_PER_VIEW = 6

/** Reads arcs: any held one, and up to a budget of ones that have to be asked for. */
export function arcReader(db: Db, cv: ComicVineClient | null, budget = ARC_READS_PER_VIEW) {
  let left = budget
  return async (arcId: number) => {
    const held = await heldOrReadArc(db, null, arcId)
    if (held || !cv || left <= 0) return held
    left -= 1
    return heldOrReadArc(db, cv, arcId)
  }
}

/**
 * Everything a book prints, in the order it is read, where that is more than the run - or
 * nothing for a book that prints only the run.
 *
 * Penguin Random House or Comic Vine's record says what is in the book - "Amazing
 * Spider-Man (1963) #289-294, Web of Spider-Man (1985) #29-32, Peter Parker, the
 * Spectacular Spider-Man (1976) #131-132" - but not which comic each of those is, nor in
 * what order they are read. Comic Vine's arcs know both, so they are looked up for that
 * and for nothing else. Every arc the book's own issues are in is read, because a book can
 * hold several stories and only one of them cross over: Epic Collection Vol. 17 is #289-292
 * on its own, then Kraven's Last Hunt through all three titles. Another series' issue is
 * drawn only when the book's own list names it, and stands where its arc reads it -
 * after the run's issue before it there, or ahead of the first that follows. An issue no
 * arc places is not drawn: there is nothing to say which comic it is.
 *
 * A book whose list names no other series - Batman Vol. 5: Zero Year, though every issue in
 * it is a crossover's - never asks.
 */
async function readingOrderOf(
  db: Db,
  readArc: (arcId: number) => Promise<CvStoryArc | undefined>,
  book: Paperback,
  group: PaperbackGroup,
  run: { names: Set<string>; volumeIds: Set<number>; volumes: RunVolume[] },
): Promise<ArcIssueView[] | undefined> {
  if (![...seriesNamed(book)].some((name) => !run.names.has(name))) return undefined
  const own = new Set(group.issues.map((i) => i.id))
  // Comic Vine files reprints of a run under the run's own name, and "Batman #25" in one
  // is no other series' part.
  const isRun = (issue: { volumeId?: number; volumeName?: string }) =>
    (issue.volumeId != null && run.volumeIds.has(issue.volumeId)) || run.names.has(normaliseName(issue.volumeName ?? ''))

  const before = new Map<number, CvArcIssue[]>()
  const after = new Map<number, CvArcIssue[]>()
  const placed = new Set<number>()
  const arcIds = [...new Set([...arcIdsOfIssues(db, [...own]).values()].flat())]
  for (const arcId of arcIds) {
    const arc = await readArc(arcId)
    if (!arc) continue
    let last: number | null = null
    let waiting: CvArcIssue[] = []
    for (const issue of arc.issues) {
      if (isRun(issue)) {
        if (!own.has(issue.id)) continue
        if (waiting.length > 0) before.set(issue.id, [...(before.get(issue.id) ?? []), ...waiting])
        waiting = []
        last = issue.id
      } else if (!placed.has(issue.id) && bookNames(book, issue)) {
        placed.add(issue.id)
        if (last == null) waiting.push(issue)
        else after.set(last, [...(after.get(last) ?? []), issue])
      }
    }
  }
  if (placed.size === 0) return undefined

  // The run's issues in the order the run has them, its annuals where they came out.
  const of = (v: RunVolume) => v.issues.filter((i) => own.has(i.id)).map((i) => ({ ...i, volumeName: v.name }))
  const ordered = interleaveByDate(run.volumes.filter((v) => !v.annual).flatMap(of), run.volumes.filter((v) => v.annual).flatMap(of), (i) => i.coverDate)
  return withLibraryState(db, ordered.flatMap((issue) => [...(before.get(issue.id) ?? []), issue, ...(after.get(issue.id) ?? [])]))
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
    volumes: run,
  }
  const readArc = arcReader(db, cv)

  const groups: PaperbackView[] = []
  for (const g of groupRun(run, books)) {
    const book = books.find((b) => b.key === g.key)!
    const readingOrder = await readingOrderOf(db, readArc, book, g, runIs)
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
