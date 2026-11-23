import type { Db } from '../types.js'
import type { Paperback } from '../lib/paperback.js'

interface Row {
  key: string
  title: string
  on_sale: string | null
  format: string | null
  about: string
  isbn: string | null
  url: string
  cover_url: string | null
  fetched_at: string
}

const toPaperback = (r: Row): Paperback => ({
  key: r.key, title: r.title, onSale: r.on_sale, format: r.format, about: r.about,
  isbn: r.isbn, url: r.url, coverUrl: r.cover_url,
})

export function savePaperback(db: Db, book: Paperback, now = new Date().toISOString()): void {
  db.prepare(
    `INSERT INTO paperback (key, title, on_sale, format, about, isbn, url, cover_url, fetched_at)
     VALUES (?,?,?,?,?,?,?,?,?)
     ON CONFLICT(key) DO UPDATE SET title = excluded.title, on_sale = excluded.on_sale,
       format = excluded.format, about = excluded.about, isbn = excluded.isbn, url = excluded.url,
       cover_url = excluded.cover_url, fetched_at = excluded.fetched_at`,
  ).run(book.key, book.title, book.onSale, book.format, book.about, book.isbn, book.url, book.coverUrl, now)
}

export function getPaperback(db: Db, key: string): { book: Paperback; fetchedAt: string } | undefined {
  const row = db.prepare('SELECT * FROM paperback WHERE key = ?').get(key) as Row | undefined
  return row ? { book: toPaperback(row), fetchedAt: row.fetched_at } : undefined
}

/** Replace the books found for a run and stamp the look. One transaction, as the caches are. */
export function setRunPaperbacks(db: Db, volumeId: number, keys: string[], now = new Date().toISOString()): void {
  const clear = db.prepare('DELETE FROM run_paperback WHERE volume_id = ?')
  const insert = db.prepare('INSERT OR IGNORE INTO run_paperback (volume_id, paperback_key) VALUES (?,?)')
  const stamp = db.prepare(
    `INSERT INTO run_paperback_check (volume_id, checked_at) VALUES (?,?)
     ON CONFLICT(volume_id) DO UPDATE SET checked_at = excluded.checked_at`,
  )
  db.transaction(() => {
    clear.run(volumeId)
    for (const key of keys) insert.run(volumeId, key)
    stamp.run(volumeId, now)
  })()
}

/**
 * The books found for a run, Penguin Random House's before Comic Vine's: where both have
 * the same volume, lib/storyGroups keeps the first it is handed.
 */
export function getRunPaperbacks(db: Db, volumeId: number): Paperback[] {
  const rows = db.prepare(
    `SELECT p.* FROM run_paperback r JOIN paperback p ON p.key = r.paperback_key
     WHERE r.volume_id = ? ORDER BY p.key LIKE 'cv:%', p.key`,
  ).all(volumeId) as Row[]
  return rows.map(toPaperback)
}

/** When a run was last looked up, or null when it never has been. */
export function getRunPaperbackCheck(db: Db, volumeId: number): string | null {
  const row = db.prepare('SELECT checked_at FROM run_paperback_check WHERE volume_id = ?')
    .get(volumeId) as { checked_at: string } | undefined
  return row?.checked_at ?? null
}
