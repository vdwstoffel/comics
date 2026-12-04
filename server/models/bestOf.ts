import { BEST_OF } from '../bestOf/index.js'
import type { BestOfIssue, BestOfSource, BestOfStory } from '../bestOf/types.js'
import { deriveSeriesName, seriesMatchKey, withoutSubtitle } from '../lib/seriesName.js'
import type { Series } from './series.js'

/**
 * The Comic Vine volumes a series holds: its runs, the runs its trades collect, and the
 * volumes drawn inside a run - its other parts and its annuals. The series page counts
 * what it owns the same way.
 */
function volumesOf(series: Series | undefined): Set<number> {
  const ids = new Set<number>()
  for (const e of series?.editions ?? []) {
    if (e.comicvineId != null) ids.add(e.comicvineId)
    if (e.collectsVolumeId != null) ids.add(e.collectsVolumeId)
    for (const part of [...(e.cvParts ?? []), ...(e.cvAnnuals ?? [])]) ids.add(part.volumeId)
  }
  return ids
}

export interface SeriesStories {
  stories: BestOfStory[]
  /** The rankings those stories were picked from. */
  sources: BestOfSource[]
}

/**
 * The best stories that ran in a series, wherever they were ranked. A story is filed where
 * its issues are: it shows on every series one of them is in, or would be filed in -
 * Kraven's Last Hunt on The Amazing Spider-Man, on Web of Spider-Man and on Spectacular,
 * and The Death of Jean DeWolff on Spectacular alone, never on Amazing.
 *
 * "Would be" is Comic Vine's name for the issue's volume, so a story shows on its series
 * before you own the volume it is in: Spider-Verse is on the Amazing Spider-Man page
 * without its 2014 volume. A volume named for a character - "Batman: The Long Halloween"
 * - also puts its story on that character's page, where a download of it is filed; that
 * holds whatever else you own, so the page can offer every story to fetch. "Is" is the
 * volume ids the series holds, so an edition filed under a name of your own still brings
 * its stories with it.
 *
 * The series itself is passed in, and may be absent: a series you hold nothing of has a
 * name and no editions, and only the first test applies to it.
 */
export function storiesFor(seriesName: string, series: Series | undefined): SeriesStories {
  const key = seriesMatchKey(seriesName)
  const held = volumesOf(series)
  const namedFor = (volume: string) => {
    const series = deriveSeriesName(volume)
    const franchise = withoutSubtitle(series)
    return [series, ...(franchise ? [franchise] : [])].some((name) => seriesMatchKey(name) === key)
  }
  const ranIn = (issue: BestOfIssue) => held.has(issue.volumeId) || namedFor(issue.volume)

  const stories: BestOfStory[] = []
  const sources: BestOfSource[] = []
  for (const bestOf of BEST_OF) {
    const here = bestOf.stories.filter((story) => story.issues.some(ranIn))
    if (here.length === 0) continue
    // Two rankings can pick one story; it is still one story on the page.
    for (const story of here) {
      if (!stories.some((s) => s.issues[0].cv === story.issues[0].cv)) stories.push(story)
    }
    for (const source of bestOf.sources) {
      if (!sources.some((s) => s.url === source.url)) sources.push(source)
    }
  }
  // In the order they came out, across every ranking that put one here.
  const firstOut = (s: BestOfStory) => s.issues[0].coverDate ?? ''
  stories.sort((a, b) => firstOut(a).localeCompare(firstOut(b)))
  return { stories, sources }
}

/**
 * One story issue, by Comic Vine's id for it and nothing else - which is all the download
 * route is handed. An issue in two stories is the same issue either way.
 */
export function findBestOfIssue(cvIssueId: number): BestOfIssue | undefined {
  for (const bestOf of BEST_OF) {
    for (const story of bestOf.stories) {
      const found = story.issues.find((i) => i.cv === cvIssueId)
      if (found) return found
    }
  }
  return undefined
}
