import { listEditions } from '../models/editions.js'
import { runsByAnnual, runOfAnnual } from '../models/shelves.js'
import { getCachedArc } from '../models/arcCache.js'
import { getReadingListById, getListLength, issuesIn } from '../models/readingLists.js'
import type { Follow } from '../models/follows.js'
import type { Db } from '../types.js'

/**
 * When you last read something a follow holds, for sorting the Following shelf by it.
 *
 * "Read" is any reading at all - a page turned, a comic finished, one marked read - which
 * is what `read_progress.updated_at` stamps. Most often that is the issue before the one
 * on the cover, but a comic part-way through is reading too, and the more recent of the
 * two is the answer.
 *
 * A run counts the annuals it has taken in, as its tile on the shelf does; an arc and a
 * list count every comic of theirs you hold, by Comic Vine id, whatever run it is in.
 *
 * Built once for the whole list - the progress table is read in one pass - and asked per
 * follow. Null for a follow with nothing read in it.
 */
export function lastReadReader(db: Db): (follow: Follow) => string | null {
  const rows = db.prepare(
    `SELECT b.edition_id AS editionId, b.comicvine_id AS cvId, b.date AS date, p.updated_at AS at
       FROM read_progress p JOIN book b ON b.id = p.book_id`,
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
    const list = getReadingListById(follow.refId)
    return list ? latestOf(issuesIn(list, getListLength(db, list.id)).map((i) => i.cv)) : null
  }
}
