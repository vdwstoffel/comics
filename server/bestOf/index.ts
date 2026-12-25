import type { BestOf } from './types.js'
import { spiderMan } from './spiderMan.js'
import { batman } from './batman.js'

/**
 * Every set of best stories the app knows, one per character ranked, each a row on the
 * Reading Lists shelf. A new one is a module beside this one, added here - see
 * .claude/skills/best-of for how one is written.
 */
export const BEST_OF: BestOf[] = [
  spiderMan,
  batman,
]
