import type { FastifyReply } from 'fastify'
import type { ReadingListIssue } from '../readingLists/types.js'
import type { BestOfIssue } from '../bestOf/types.js'
import { getBook } from '../models/books.js'
import { deriveReadState } from '../models/progress.js'
import { getEditionByComicvineId } from '../models/editions.js'
import { findMatchForIssue } from './issueMatching.js'
import { startIssueDownload, issueLabel, pickedRow } from './issueDownload.js'
import type { PickedRowBody } from './issueDownload.js'
import type { App, Db } from '../types.js'

/**
 * An issue of a story written down in code - a reading list's, or a character's best-of - as
 * a page draws it, in the arc page's own terms: an owned issue carries its book and read
 * state, a missing one its match, so every story page shares the one tile.
 */
export function storyIssueView(db: Db, owned: Map<number, number>, entry: ReadingListIssue | BestOfIssue) {
  const issue = {
    id: entry.cv,
    number: entry.number,
    volumeName: entry.volume,
    volumeId: entry.volumeId,
    ...(entry.coverDate ? { coverDate: entry.coverDate } : {}),
    ...(entry.title ? { name: entry.title } : {}),
    // A missing issue's tile opens Comic Vine, the way an arc's does.
    ...(entry.siteUrl ? { siteUrl: entry.siteUrl } : {}),
    extra: 'extra' in entry && !!entry.extra,
  }
  const bookId = owned.get(entry.cv)
  // Only what you are missing is worth matching, and the match keys on the issue's own
  // volume - a story crosses runs the way an arc does.
  if (bookId == null) {
    return { ...issue, owned: false, match: findMatchForIssue(db, entry.volume, { id: entry.cv, number: entry.number, coverDate: entry.coverDate }) }
  }
  const book = getBook(db, bookId)
  if (!book) return { ...issue, owned: true, bookId }
  const { readState, percent } = deriveReadState(db, book)
  return { ...issue, owned: true, bookId, readState, percent }
}

/**
 * Download the one scraped release that is this missing story issue. The arc route's rule
 * for where it lands, for the arc route's reason: an edition already claiming the Comic
 * Vine volume takes it, and otherwise the volume's own name makes one. The match is
 * re-derived here rather than taken from the page, so a rescrape between the render and
 * the press cannot turn the button into a download of something else.
 */
export async function downloadStoryIssue(
  app: App,
  reply: FastifyReply,
  entry: ReadingListIssue | BestOfIssue,
  body: PickedRowBody | undefined,
  fetchPage: (url: string) => Promise<string>,
) {
  const existing = getEditionByComicvineId(app.db, entry.volumeId)
  const result = await startIssueDownload(app, {
    volumeName: entry.volume,
    editionName: existing?.name ?? entry.volume,
    issue: { id: entry.cv, number: entry.number, coverDate: entry.coverDate },
    label: issueLabel(entry.volume, entry.number),
    indexId: pickedRow(body),
    fetchPage,
  })
  if (!result.ok) {
    return reply.code(result.code).send({ reason: result.reason, error: result.error, entry: result.entry })
  }
  return reply.code(202).send({ queued: true, entry: result.entry })
}
