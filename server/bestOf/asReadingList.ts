import type { ReadingList } from '../readingLists/types.js'
import type { BestOf } from './types.js'
import { storyIdOf } from '../models/bestOfStories.js'

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

const yearOf = (date: string | undefined) => date?.slice(0, 4)

/** "1962–2018", from the first story's first issue to the last story's. */
function yearsOf(bestOf: BestOf): string | undefined {
  const first = yearOf(bestOf.stories[0]?.issues[0]?.coverDate)
  const last = yearOf(bestOf.stories.at(-1)?.issues[0]?.coverDate)
  if (!first || !last) return first ?? last
  return first === last ? first : `${first}–${last}`
}

/**
 * A character's best stories as the Reading Lists shelf holds them: "Best of Spider-Man",
 * one phase per story in the order they came out. Read this way, everything a list does -
 * its row, its page, Continue, downloads - holds for it too; `bestOf` is what tells the
 * page to draw the phases as stories, each with a Follow of its own.
 */
export function asReadingList(bestOf: BestOf): ReadingList {
  return {
    id: bestOf.id,
    slug: bestOf.slug,
    name: `Best of ${bestOf.subject}`,
    universe: bestOf.universe,
    years: yearsOf(bestOf),
    description: `Picked from ${count(bestOf.sources.length, 'published ranking')}, each story told in full.`,
    cover: bestOf.stories[0]?.cover,
    phases: bestOf.stories.map((story) => ({
      name: story.name,
      storyId: storyIdOf(story),
      ...(story.description ? { teaser: story.description } : {}),
      ...(story.cover ? { cover: story.cover } : {}),
      issues: story.issues,
    })),
    bestOf: { sources: bestOf.sources },
  }
}
