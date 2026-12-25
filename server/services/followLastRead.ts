import { listEditions } from '../models/editions.js'
import { runsByAnnual, runOfAnnual } from '../models/shelves.js'
import { getCachedArc } from '../models/arcCache.js'
import { getReadingListById, getListLength, issuesIn } from '../models/readingLists.js'
import { findStory } from '../models/bestOfStories.js'
import type { Follow } from '../models/follows.js'
import type { Db } from '../types.js'

/**
 * When you last finished a comic a follow holds - read to the end or marked read - for
 * ordering the Following shelf and the home page by it.
 *
 * Finished, not touched: the reader saves your place the moment a comic opens, so dating a
 * follow by its last save put a run you had only opened at the top. `completed_at` stamps
 * the moment a comic became finished and holds it while it stays so.
 *
 * A run counts the annuals it has taken in, as its tile on the shelf does; an arc, a list
 * and a story count every comic of theirs you hold, by Comic Vine id, whatever run it is in.
 *
 * Built once for the whole list - the progress table is read in one pass - and asked per
 * follow. Null for a follow with nothing finished in it.
 */
export function lastReadReader(db: Db): (follow: Follow) => string | null {
  const rows = db.prepare(
    `SELECT b.edition_id AS editionId, b.comicvine_id AS cvId, b.date AS date, p.completed_at AS at
       FROM read_progress p JOIN book b ON b.id = p.book_id
      WHERE p.completed = 1 AND p.completed_at IS NOT NULL`,
  ).all() as Array<{ editionId: number; cvId: number | null; date: string | null; at: string }>

  // The run an annual is shelved in, decided as the library decides it - see listLibraryBooks.
  const editions = listEditions(db)
  const volumeOf = new Map(editions.map((e) => [e.id, e.comicvineId]))
  const takenIn = runsByAnnual(editions)

  const byRun = new Map<number, string>()
  const byIssue = new Map<number, string>()
  const later = (map: Map<number, string>, key: number, at: string) => {
    const had = map.get(key)
    if (!had || at > had) map.set(key, at)
  }
  for (const row of rows) {
    const volumeId = volumeOf.get(row.editionId)
    const runs = volumeId == null ? undefined : takenIn.get(volumeId)
    later(byRun, runs ? runOfAnnual(runs, row.date).id : row.editionId, row.at)
    if (row.cvId != null) later(byIssue, row.cvId, row.at)
  }

  const latestOf = (ids: number[]): string | null => {
    let latest: string | null = null
    for (const id of ids) {
      const at = byIssue.get(id)
      if (at && (!latest || at > latest)) latest = at
    }
    return latest
  }

  return (follow) => {
    if (follow.kind === 'volume') return byRun.get(follow.refId) ?? null
    if (follow.kind === 'arc') {
      const cached = getCachedArc(db, follow.refId, Infinity)
      return cached ? latestOf(cached.arc.issues.map((i) => i.id)) : null
    }
    if (follow.kind === 'story') {
      const found = findStory(follow.refId)
      return found ? latestOf(found.story.issues.map((i) => i.cv)) : null
    }
    const list = getReadingListById(follow.refId)
    return list ? latestOf(issuesIn(list, getListLength(db, list.id)).map((i) => i.cv)) : null
  }
}
