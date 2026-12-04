import type { BestOf } from './types.js'
import { spiderMan } from './spiderMan.js'
import { batman } from './batman.js'

/**
 * Every set of best stories the app knows, one per character ranked. A new one is a
 * module beside this one, added here - see .claude/skills/reading-list for how one is
 * written. Which page a story shows on is decided by its issues, not by the file it is in.
 */
export const BEST_OF: BestOf[] = [
  spiderMan,
  batman,
]
