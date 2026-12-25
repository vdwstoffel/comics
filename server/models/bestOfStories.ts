import { BEST_OF } from '../bestOf/index.js'
import type { BestOf, BestOfStory } from '../bestOf/types.js'

/**
 * One story of a character's best-of, which is what is followed there - you pick a story,
 * never the whole best-of. A story is addressed by its first issue's Comic Vine id: no two
 * stories begin with the same issue, and it needs no number of its own written into the
 * file. A follow is stored under it.
 */
export interface FoundStory {
  bestOf: BestOf
  story: BestOfStory
}

export const storyIdOf = (story: BestOfStory): number => story.issues[0].cv

export function findStory(storyId: number): FoundStory | undefined {
  for (const bestOf of BEST_OF) {
    const story = bestOf.stories.find((s) => storyIdOf(s) === storyId)
    if (story) return { bestOf, story }
  }
  return undefined
}

/** Every best-of story this Comic Vine issue is part of, by its story id. */
export function storiesHolding(cvIssueId: number): number[] {
  return BEST_OF.flatMap((bestOf) => bestOf.stories)
    .filter((story) => story.issues.some((i) => i.cv === cvIssueId))
    .map(storyIdOf)
}
