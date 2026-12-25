import type { ReadingListIssue } from '../readingLists/types.js'

/**
 * A character's best stories, as published rankings pick them, each told in full.
 *
 * It sits on the Reading Lists shelf as "Best of Spider-Man", beside the reading lists of
 * its universe, and is read and followed as a list is: server/readingLists/index.ts puts it
 * among them (see asReadingList). Unlike a list it is not one story but many, each standing
 * alone, so its page draws them as paperbacks rather than phases. Like a list it lives in
 * code, and every value in an entry is Comic Vine's, copied by
 * scripts/reading-list-entries.ts; none is typed by hand.
 */

/**
 * An issue of a story. There are no tie-ins here: a part of a story that ran in another
 * series - Kraven's Last Hunt in Web of Spider-Man - is a chapter of it, read in its place.
 */
export type BestOfIssue = Omit<ReadingListIssue, 'extra'>

export interface BestOfStory {
  name: string
  /** A teaser, like the back of the book: the premise, and nothing past the opening issue. */
  description?: string
  /** Comic Vine's cover for the story's first issue. */
  cover?: string
  issues: BestOfIssue[]
}

/** A ranking the picks were drawn from - credited on its page, so they can be checked. */
export interface BestOfSource {
  name: string
  url: string
}

export interface BestOf {
  /**
   * Fixed forever: a follow is stored under it. It shares the reading lists' ids, so it is
   * never one a list has, and never reused.
   */
  id: number
  /** The url: /lists/<slug>. */
  slug: string
  /** Who the rankings are of: "Spider-Man". Its name on the shelf is "Best of Spider-Man". */
  subject: string
  /** The Reading Lists tab it sits under: "Marvel", "DC Comics". */
  universe: string
  sources: BestOfSource[]
  /** In the order they came out - which is the order the page draws and Follow reads. */
  stories: BestOfStory[]
}
