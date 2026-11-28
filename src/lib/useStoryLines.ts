import { useQuery } from '@tanstack/react-query'
import { api } from '../api'
import type { ApiNextStory, ApiStoryLine } from '../api'
import type { VolumeGroup } from './volumeGroups'

/**
 * Where a shelf tile asks about its story: the comic its cover opens, in the run the tile
 * stands for. Null for a comic with no Comic Vine id, which no paperback can be said to
 * collect.
 */
export function tileAnchor(group: VolumeGroup): string | null {
  const next = group.books[0]
  return next?.comicvineId != null ? `${group.editionId}:${next.comicvineId}` : null
}

export interface StoryLines {
  lines: Record<string, ApiStoryLine | null>
  /** Only for a bare edition: the run's next story, announced but not out. */
  next: Record<string, ApiNextStory | null>
}

/**
 * The story of every tile on a shelf, in one request for the shelf rather than one per
 * tile. Sorted into the key so the same shelf in another order is the same question.
 * Nothing is drawn while it is out: a tile without its line is the tile as it always was.
 */
export function useStoryLines(anchors: Array<string | null>): StoryLines {
  const asked = [...new Set(anchors.filter((a): a is string => a != null))].sort()
  const { data } = useQuery({
    queryKey: ['story-lines', asked],
    queryFn: () => api.getStoryLines(asked),
    enabled: asked.length > 0,
  })
  return { lines: data?.lines ?? {}, next: data?.next ?? {} }
}
