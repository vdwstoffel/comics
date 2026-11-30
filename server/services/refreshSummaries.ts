import { summaryText } from '../lib/html.js'
import { updateBook } from '../models/books.js'
import { syncComicInfoFile } from './comicinfoSync.js'
import type { ComicVineClient } from '../lib/comicvine.js'
import type { Ctx } from '../types.js'

export interface SummaryChange {
  bookId: number
  filePath: string
  before: string | null
  after: string
}

export interface RefreshSummariesResult {
  /** Matched comics looked at. */
  checked: number
  /** Comic Vine sent nothing back for these - an id it no longer knows, or a request that
   *  failed. Left exactly as they were. */
  missing: number
  /** Comic Vine has no description for these now; what we hold is kept rather than wiped. */
  empty: number
  changed: SummaryChange[]
  /** Comics whose summary was saved but whose file could not be rewritten. Their file still
   *  carries the old text, and they stay marked unsynced, as after a failed re-match. */
  filesFailed: string[]
}

/**
 * Read every matched comic's description from Comic Vine again and save it as a summary
 * through `summaryText`, rewriting the ComicInfo.xml inside each file whose summary changes.
 *
 * For the comics matched while summaries were made by `stripHtml`, which welded paragraphs
 * together and left entities escaped. The description is read again rather than repaired
 * from the stored text, because the stored text has lost what it needs: where a heading
 * ended, and what was a table.
 *
 * One file at a time, through the same sync a re-match uses, so a comic comes out of this
 * exactly as it would from being matched today. With `write` off nothing is saved and no
 * file is touched - `changed` is then what would change.
 */
export async function refreshSummaries(
  ctx: Ctx,
  cv: Pick<ComicVineClient, 'listIssueTextsByIds'>,
  { write = true, onChange }: { write?: boolean; onChange?: (change: SummaryChange, done: number) => void } = {},
): Promise<RefreshSummariesResult> {
  const books = ctx.db.prepare(
    'SELECT id, comicvine_id AS cvId, file_path AS filePath, summary FROM book WHERE comicvine_id IS NOT NULL ORDER BY id',
  ).all() as Array<{ id: number; cvId: number; filePath: string; summary: string | null }>

  const ids = [...new Set(books.map((b) => b.cvId))]
  const texts = new Map((await cv.listIssueTextsByIds(ids)).map((t) => [t.id, t.description]))

  const result: RefreshSummariesResult = { checked: books.length, missing: 0, empty: 0, changed: [], filesFailed: [] }
  for (const book of books) {
    if (!texts.has(book.cvId)) { result.missing++; continue }
    const after = summaryText(texts.get(book.cvId))
    if (!after) { result.empty++; continue }
    if (after === book.summary) continue

    const change = { bookId: book.id, filePath: book.filePath, before: book.summary, after }
    result.changed.push(change)
    if (write) {
      updateBook(ctx.db, book.id, { summary: after })
      const synced = await syncComicInfoFile(ctx, book.id)
      if (!synced?.comicinfoSynced) result.filesFailed.push(book.filePath)
    }
    onChange?.(change, result.changed.length)
  }
  return result
}
