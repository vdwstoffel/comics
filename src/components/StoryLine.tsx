import type { ApiNextStory, ApiStoryLine } from '../api'
import { storyLineText } from '../lib/storyLine'

interface StoryLineProps {
  line?: ApiStoryLine | null
  /** The run's next story, said once `line` is read and all out. */
  next?: ApiNextStory | null
  /** Above a run's carousel, where it stands alone and says so. */
  run?: boolean
}

/** The story a run's reader is in, on one line: under a shelf tile's name, and above a
 *  run's carousel. Nothing at all when there is no story to tell. */
export default function StoryLine({ line, next, run = false }: StoryLineProps) {
  const text = storyLineText(line, next)
  if (!text) return null
  // Clamped like the name above it on a tile, so the whole of it is carried where it can
  // be read.
  return (
    <p className={`story-line${run ? ' story-line--run' : ''}`} title={text}>
      {run ? `You're in ${text}` : text}
    </p>
  )
}
