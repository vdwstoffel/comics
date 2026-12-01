import type { ReadingListIssue } from '../readingLists/types.js'

/**
 * A character's best stories, as published rankings pick them, each told in full.
 *
 * A story is shown where its issues are filed, not where it was ranked: each series page
 * draws the stories that ran in it (see storiesFor), so the Spider-Man rankings put
 * Kraven's Last Hunt on Amazing, Web of and Spectacular, and The Death of Jean DeWolff on
 * Spectacular alone. Like a reading list it lives in code, and every value in an entry is
 * Comic Vine's, copied by scripts/reading-list-entries.ts; none is typed by hand.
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

/** A ranking the picks were drawn from - credited under the tab, so they can be checked. */
export interface BestOfSource {
  name: string
  url: string
}

export interface BestOf {
  /** Who the rankings are of: "Spider-Man". Names the file, and nothing on a page. */
  subject: string
  sources: BestOfSource[]
  stories: BestOfStory[]
}
