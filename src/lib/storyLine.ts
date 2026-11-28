import type { ApiNextStory, ApiStoryLine } from '../api'
import { saleLabel } from './saleLabel'

/**
 * "Vol. 3: Resolute · 2 of 7 read", and "· 3 not out yet" while Comic Vine does not list
 * the end of it - the story's book is announced before its last issues are out, which is
 * what tells you to wait for it and read it in one go.
 *
 * Once that story is read and all out, the next one is the news, where one is announced:
 * "Next: Vol. 6: Far Off · Out Apr 2027". Null when there is nothing to say.
 */
export function storyLineText(line: ApiStoryLine | null | undefined, next?: ApiNextStory | null): string | null {
  const finished = !line || (line.total > 0 && line.read === line.total && line.toCome === 0)
  if (finished && next) return [`Next: ${next.title}`, ...(next.onSale ? [saleLabel(next.onSale)] : [])].join(' · ')
  if (!line) return null
  const done = line.total > 0 && line.read === line.total
  const parts = [line.title, done ? 'all read' : `${line.read} of ${line.total} read`]
  if (line.toCome > 0) parts.push(`${line.toCome} not out yet`)
  return parts.join(' · ')
}
