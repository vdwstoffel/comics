import { test, expect, vi, afterEach } from 'vitest'
import { openDb } from '../server/db.js'
import { upsertEdition } from '../server/models/editions.js'
import { insertBook } from '../server/models/books.js'
import { setProgress } from '../server/models/progress.js'

afterEach(() => { vi.useRealTimers() })

function setup() {
  const db = openDb(':memory:')
  const edition = upsertEdition(db, { name: 'Batman (2011)', folder: 'Batman (2011)' })
  const book = insertBook(db, { editionId: edition.id, filePath: 'Batman/1.cbz', pageCount: 10, fileSize: 1 })!
  const finishedAt = () => (db.prepare('SELECT completed_at AS at FROM read_progress WHERE book_id = ?').get(book.id) as { at: string | null }).at
  return { db, book, finishedAt }
}

const at = (iso: string) => { vi.useFakeTimers(); vi.setSystemTime(new Date(iso)) }

test('opening a comic is not finishing it', () => {
  const t = setup()
  setProgress(t.db, t.book.id, { lastPage: 0 })
  expect(t.finishedAt()).toBeNull()
})

test('finishing a comic stamps when, and opening it again later keeps that moment', () => {
  const t = setup()
  at('2026-12-01T20:00:00.000Z')
  setProgress(t.db, t.book.id, { lastPage: 9, completed: true })
  // Re-opened a week on: the reader saves the last page, still finished.
  at('2026-12-08T20:00:00.000Z')
  setProgress(t.db, t.book.id, { lastPage: 9, completed: true })
  expect(t.finishedAt()).toBe('2026-12-01T20:00:00.000Z')
})

test('going back to unfinished clears it, and finishing again stamps anew', () => {
  const t = setup()
  at('2026-12-01T20:00:00.000Z')
  setProgress(t.db, t.book.id, { lastPage: 9, completed: true })
  setProgress(t.db, t.book.id, { lastPage: 4 })
  expect(t.finishedAt()).toBeNull()
  at('2026-12-03T20:00:00.000Z')
  setProgress(t.db, t.book.id, { lastPage: 9, completed: true })
  expect(t.finishedAt()).toBe('2026-12-03T20:00:00.000Z')
})
