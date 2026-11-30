import { test, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDb } from '../server/db.js'
import { scanLibrary } from '../server/services/indexer.js'
import { getBook, updateBook } from '../server/models/books.js'
import { refreshSummaries } from '../server/services/refreshSummaries.js'
import { makeCbz } from './helpers/makeCbz.js'
import { readZipEntry } from './helpers/readZipEntry.js'
import type { Config } from '../server/config.js'
import type { Ctx } from '../server/types.js'

// A throwaway library in a temp folder: this rewrites the files it finds.
let dir: string, ctx: Ctx, bookId: number, cbz: string
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'summaries-'))
  const config = { comicsDir: join(dir, 'comics'), thumbsDir: join(dir, 'thumbs') } as Config
  mkdirSync(join(config.comicsDir, 'Test Run'), { recursive: true })
  mkdirSync(config.thumbsDir, { recursive: true })
  await makeCbz(join(config.comicsDir, 'Test Run'), ['p1.png'], 'throwaway-001.cbz')
  cbz = join(config.comicsDir, 'Test Run', 'throwaway-001.cbz')
  ctx = { db: openDb(':memory:'), config }
  await scanLibrary(ctx)
  bookId = (ctx.db.prepare('SELECT id FROM book').get() as { id: number }).id
  // As stripHtml left it: paragraphs welded, the ampersand still escaped.
  updateBook(ctx.db, bookId, { comicvineId: 501, summary: 'NEW ENEMIES!Batman &amp; Alfred team up.' })
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const DESCRIPTION = '<p><b>NEW ENEMIES!</b></p><p>Batman &amp; Alfred team up.</p><h4>List of covers and their creators:</h4><table><tr><td>A</td></tr></table>'
const comicVine = (texts: Array<{ id: number; description?: string }>) => ({
  listIssueTextsByIds: async (ids: number[]) => texts.filter((t) => ids.includes(t.id)),
})

test('a summary is read again from Comic Vine and saved clean, in the database and the file', async () => {
  const result = await refreshSummaries(ctx, comicVine([{ id: 501, description: DESCRIPTION }]))
  expect(result.changed).toHaveLength(1)
  expect(getBook(ctx.db, bookId)?.summary).toBe('NEW ENEMIES!\nBatman & Alfred team up.')
  expect(await readZipEntry(cbz, 'ComicInfo.xml')).toContain('Batman &amp; Alfred team up.')
  expect(getBook(ctx.db, bookId)?.comicinfoSynced).toBe(true)
  // The pages are still there.
  expect(await readZipEntry(cbz, 'p1.png')).not.toBeNull()
})

test('a dry run says what would change and touches nothing', async () => {
  const result = await refreshSummaries(ctx, comicVine([{ id: 501, description: DESCRIPTION }]), { write: false })
  expect(result.changed[0]?.after).toBe('NEW ENEMIES!\nBatman & Alfred team up.')
  expect(getBook(ctx.db, bookId)?.summary).toBe('NEW ENEMIES!Batman &amp; Alfred team up.')
  expect(await readZipEntry(cbz, 'ComicInfo.xml')).toBeNull()
})

test('a summary that is already clean is left alone, file and all', async () => {
  updateBook(ctx.db, bookId, { summary: 'NEW ENEMIES!\nBatman & Alfred team up.' })
  const result = await refreshSummaries(ctx, comicVine([{ id: 501, description: DESCRIPTION }]))
  expect(result.changed).toHaveLength(0)
  expect(await readZipEntry(cbz, 'ComicInfo.xml')).toBeNull()
})

// A failed request and an id Comic Vine has dropped look the same here: no answer. Neither
// is a reason to change what the comic says.
test('a comic Comic Vine sends nothing back for keeps its summary', async () => {
  const result = await refreshSummaries(ctx, comicVine([]))
  expect(result.missing).toBe(1)
  expect(getBook(ctx.db, bookId)?.summary).toBe('NEW ENEMIES!Batman &amp; Alfred team up.')
})

test('a description that is empty now does not wipe the summary we hold', async () => {
  const result = await refreshSummaries(ctx, comicVine([{ id: 501, description: '<br/>' }]))
  expect(result.empty).toBe(1)
  expect(getBook(ctx.db, bookId)?.summary).toBe('NEW ENEMIES!Batman &amp; Alfred team up.')
})

test('a file that cannot be rewritten is reported, with the summary still saved', async () => {
  rmSync(cbz)
  const result = await refreshSummaries(ctx, comicVine([{ id: 501, description: DESCRIPTION }]))
  expect(result.filesFailed).toEqual(['Test Run/throwaway-001.cbz'])
  expect(getBook(ctx.db, bookId)?.summary).toBe('NEW ENEMIES!\nBatman & Alfred team up.')
  expect(getBook(ctx.db, bookId)?.comicinfoSynced).toBe(false)
})
