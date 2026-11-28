import { interleaveAnnuals } from '../lib/runAnnuals.js'
import { upcomingBooks } from '../lib/storyGroups.js'
import { findBookByIssue } from '../models/books.js'
import { getRunPaperbacks } from '../models/paperbacks.js'
import { getProgress } from '../models/progress.js'
import { runVolumes } from './paperbackLookup.js'
import { heldAnnuals } from './runAnnuals.js'
import { heldRun } from './runParts.js'
import { runStories, shortTitle } from './runStories.js'
import type { Db, Edition } from '../types.js'

/**
 * Where you are in a run, told as the story you are in: "Vol. 3: Resolute · 2 of 7 read".
 * What the covers grid's "You're here" says, for the shelves, which hold a comic of the run
 * and not the run itself.
 */
export interface StoryLine {
  title: string
  read: number
  total: number
  /** How many of the story's issues Comic Vine does not list yet. */
  toCome: number
}

/**
 * The story `issueId` is in - or, with none, the story you are in: the first issue of the
 * run you have not finished, a gap included, or the last issue once you have read them
 * all. The same rule the run page opens its carousel on.
 *
 * Read from what is held and never looked up: a shelf of thirty runs must not set off
 * thirty looks at Penguin Random House or Comic Vine. A run never looked up, an issue no
 * paperback collects yet, and a comic outside the run all have no story, and say nothing.
 *
 * An issue split between two books - "#11 (A story)" in one, "(B-E stories)" in the other -
 * is in the book that holds it whole, else the first of the run's line, as the grid
 * reaches it.
 */
export async function storyLineAt(db: Db, edition: Edition, issueId?: number): Promise<StoryLine | null> {
  const held = heldRun(db, edition)
  if (!held) return null
  const run = interleaveAnnuals(held.issues, heldAnnuals(db, edition, held.issues))
  const inRun = new Set(run.map((issue) => issue.id))
  const isRead = (id: number) => {
    const book = findBookByIssue(db, id)
    return book != null && getProgress(db, book.id).completed
  }

  const anchor = issueId ?? (run.find((issue) => !isRead(issue.id)) ?? run[run.length - 1])?.id
  if (anchor == null || !inRun.has(anchor)) return null

  const stories = await runStories(db, null, edition)
  const holding = stories.filter((s) => s.issues.some((i) => i.id === anchor))
  const story = holding.find((s) => s.issues.some((i) => i.id === anchor && i.part == null)) ?? holding[0]
  if (!story) return null

  // Counted as the grid counts a story's covers: the run's issues it holds, and in a
  // crossover's own book the other series' issues it prints between them.
  const own = new Set(story.issues.map((i) => i.id))
  const entries = story.readingOrder
    ? story.readingOrder.flatMap((issue) => {
      if (own.has(issue.id)) return inRun.has(issue.id) ? [isRead(issue.id)] : []
      return inRun.has(issue.id) ? [] : [issue.readState === 'read']
    })
    : story.issues.filter((i) => inRun.has(i.id)).map((i) => isRead(i.id))

  return {
    title: story.short,
    read: entries.filter(Boolean).length,
    total: entries.length,
    toCome: story.toCome,
  }
}

/** The story after the ones that are out: "Vol. 6: Far Off", on sale in April. */
export interface NextStory {
  title: string
  /** When its paperback is on sale - months after the issues in it. */
  onSale: string | null
}

/**
 * The next story of a run, before any of it is out: the first paperback announced for
 * issues Comic Vine does not list yet. What a run you are caught up on has to say for
 * itself beyond "waiting". From what past looks found, as the lines are.
 */
export function nextStory(db: Db, edition: Edition): NextStory | null {
  if (edition.comicvineId == null) return null
  const [next] = upcomingBooks(runVolumes(db, edition), getRunPaperbacks(db, edition.comicvineId))
  return next ? { title: next.vol != null ? shortTitle(next.title) : next.title, onSale: next.onSale } : null
}
