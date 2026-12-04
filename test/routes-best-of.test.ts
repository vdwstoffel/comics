import { test, expect, vi } from 'vitest'
import Fastify from 'fastify'
import bestOfRoutes from '../server/routes/bestOf.js'
import { openDb } from '../server/db.js'
import { upsertEdition, updateEdition } from '../server/models/editions.js'
import { insertBook, updateBook } from '../server/models/books.js'
import { setProgress } from '../server/models/progress.js'
import type { BestOf } from '../server/bestOf/types.js'
import type { Config } from '../server/config.js'

// Four of a character's stories: one all Amazing's own, one in Amazing's annual, one that
// runs through another series - Kraven's Last Hunt's shape, whose other part is a chapter
// and not a tie-in - and one that never ran in Amazing at all. Listed out of order, as
// two rankings' stories merged onto one page would be.
// Hoisted with the mock that hands it out, which runs before anything else in the file.
const { BEST } = vi.hoisted(() => ({ BEST: {
  subject: 'Spider-Man',
  sources: [{ name: 'IGN', url: 'https://ign/best' }],
  stories: [
    {
      name: 'The Master Planner',
      description: 'Doctor Octopus is back.',
      cover: 'https://cv/31.jpg',
      issues: [
        { cv: 31, volume: 'The Amazing Spider-Man', volumeId: 2127, number: '31', coverDate: '1965-12-01' },
        { cv: 33, volume: 'The Amazing Spider-Man', volumeId: 2127, number: '33', coverDate: '1966-02-01', title: 'The Final Chapter!' },
      ],
    },
    {
      name: "Kraven's Last Hunt",
      issues: [
        { cv: 9031, volume: 'Web of Spider-Man', volumeId: 9000, number: '31', coverDate: '1987-10-01', siteUrl: 'https://comicvine.gamespot.com/web-31/4000-9031/' },
        { cv: 293, volume: 'The Amazing Spider-Man', volumeId: 2127, number: '293', coverDate: '1987-10-01' },
      ],
    },
    {
      name: 'The Death of Jean DeWolff',
      issues: [
        { cv: 107, volume: 'Peter Parker, the Spectacular Spider-Man', volumeId: 139754, number: '107', coverDate: '1985-10-01' },
      ],
    },
    {
      name: 'Spider-Man: Blue',
      issues: [
        { cv: 7001, volume: 'Spider-Man: Blue', volumeId: 9376, number: '1', coverDate: '2002-07-01' },
      ],
    },
    {
      name: 'The Wedding!',
      issues: [
        { cv: 2121, volume: 'The Amazing Spider-Man Annual', volumeId: 2189, number: '21', coverDate: '1987-09-01' },
      ],
    },
  ],
} satisfies BestOf }))

vi.mock('../server/bestOf/index.js', () => ({ BEST_OF: [BEST] }))

// The markup the real parser recognises: the main button in a div.aio-button-center.
const POST_HTML = '<div class="aio-button-center"><a href="https://files/web-31.cbz">DOWNLOAD NOW</a></div>'

async function setup(fetchPage: (url: string) => Promise<string> = async () => {
  throw new Error('unexpected fetch in this test')
}) {
  const app = Fastify()
  const db = openDb(':memory:')
  app.decorate('db', db)
  app.decorate('config', {} as Config)
  const enqueue = vi.fn(() => ({
    queued: true,
    entry: { id: 1, position: 0, state: 'queued', url: '', attempts: 0, queuedAt: new Date().toISOString() },
  }))
  app.decorate('downloader', {
    enqueue, status: () => ({ active: [], queue: [], history: [] }), cancel: vi.fn(), wake: vi.fn(),
  } as never)
  await app.register(bestOfRoutes, { fetchPage })

  // One index row that can only be Web of Spider-Man #31.
  db.prepare(
    `INSERT INTO comic_index (title, url, category, imported_at, number, year)
     VALUES (?,?,?,?,?,?)`,
  ).run('Web of Spider-Man #31 (1987)', 'https://index/web-31', 'comics', '2026-09-14', '031', 1987)

  const asm = upsertEdition(db, { name: 'The Amazing Spider-Man (1963)', folder: 'The Amazing Spider-Man (1963)' })
  updateEdition(db, asm.id, { comicvineId: 2127, cvName: 'The Amazing Spider-Man' })
  const own = (cvId: number, finished: boolean) => {
    const b = insertBook(db, { editionId: asm.id, filePath: `ASM/${cvId}.cbz`, pageCount: 10, fileSize: 1 })!
    updateBook(db, b.id, { comicvineId: cvId })
    if (finished) setProgress(db, b.id, { lastPage: 9, completed: true })
    return b
  }
  return { app, db, enqueue, own, cleanup: () => app.close() }
}

test('a series best-of comes with its stories in order, every issue owned or matched', async () => {
  const t = await setup()
  try {
    const book = t.own(31, true)
    const res = await t.app.inject({ url: '/api/series/The%20Amazing%20Spider-Man/best-of' })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.sources).toEqual([{ name: 'IGN', url: 'https://ign/best' }])
    // In the order they came out, the annual's among them; Jean DeWolff never ran here.
    expect(body.stories.map((s: { name: string }) => s.name)).toEqual(['The Master Planner', 'The Wedding!', "Kraven's Last Hunt"])
    expect(body.stories[0]).toMatchObject({ description: 'Doctor Octopus is back.', cover: 'https://cv/31.jpg' })
    expect(body.stories[2]).toMatchObject({ description: null, cover: null })

    const [first, second] = body.stories[0].issues
    expect(first).toMatchObject({ id: 31, owned: true, bookId: book.id, readState: 'read' })
    expect(second).toMatchObject({ id: 33, name: 'The Final Chapter!', owned: false, match: null })

    // The other series' part is drawn like any other issue of the story.
    expect(body.stories[2].issues[0]).toMatchObject({
      id: 9031, volumeName: 'Web of Spider-Man', owned: false, extra: false,
      match: { title: 'Web of Spider-Man #31 (1987)' },
      siteUrl: 'https://comicvine.gamespot.com/web-31/4000-9031/',
    })
  } finally { await t.cleanup() }
})

// The page matches a series by its name however it was typed into the url.
test('the series is matched without regard to case', async () => {
  const t = await setup()
  try {
    const body = (await t.app.inject({ url: '/api/series/amazing%20spider-man/best-of' })).json()
    expect(body.stories).toHaveLength(3)
  } finally { await t.cleanup() }
})

const names = async (t: Awaited<ReturnType<typeof setup>>, series: string) =>
  (await t.app.inject({ url: `/api/series/${encodeURIComponent(series)}/best-of` })).json()
    .stories.map((s: { name: string }) => s.name)

// Filed where its issues are: a story that ran in two series is on both their pages, and
// one that never ran in Amazing is on its own series' page and not on Amazing's - even
// before you own anything of that series, so it is there the day you do.
test('a story shows on every series it ran in, and on no other', async () => {
  const t = await setup()
  try {
    expect(await names(t, 'Web of Spider-Man')).toEqual(["Kraven's Last Hunt"])
    expect(await names(t, 'Peter Parker, the Spectacular Spider-Man')).toEqual(['The Death of Jean DeWolff'])
    expect(await names(t, 'The Amazing Spider-Man')).not.toContain('The Death of Jean DeWolff')
  } finally { await t.cleanup() }
})

// A mini named for its character is filed with that character, so it is offered there -
// on a page that need hold nothing of it - and not on a different title's page.
test("a mini named for a character shows on that character's page", async () => {
  const t = await setup()
  try {
    expect(await names(t, 'Spider-Man')).toEqual(['Spider-Man: Blue'])
    expect(await names(t, 'Spider-Man: Blue')).toEqual(['Spider-Man: Blue'])
    expect(await names(t, 'The Amazing Spider-Man')).not.toContain('Spider-Man: Blue')
  } finally { await t.cleanup() }
})

// The volume is what decides, not the name it happens to be filed under.
test('an edition filed under a name of its own brings its stories with it', async () => {
  const t = await setup()
  try {
    const mine = upsertEdition(t.db, { name: 'Spectacular Spider-Man (1976)', folder: 'Spectacular Spider-Man (1976)' })
    updateEdition(t.db, mine.id, { comicvineId: 139754 })
    expect(await names(t, 'Spectacular Spider-Man')).toEqual(['The Death of Jean DeWolff'])
  } finally { await t.cleanup() }
})

// The page asks of every series; most have no best-of, and that is not an error.
test('a series with no best-of has no stories, and is no 404', async () => {
  const t = await setup()
  try {
    const res = await t.app.inject({ url: '/api/series/Batman/best-of' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ sources: [], stories: [] })
  } finally { await t.cleanup() }
})

test('an issue in no best-of cannot be downloaded from one', async () => {
  const t = await setup()
  try {
    const res = await t.app.inject({ method: 'POST', url: '/api/best-of/issues/5/download' })
    expect(res.statusCode).toBe(404)
    expect(t.enqueue).not.toHaveBeenCalled()
  } finally { await t.cleanup() }
})

// The arc rule: nothing of Web of Spider-Man is yours, so it lands under its own volume's
// name - not under the series whose best-of it was pressed from.
test("another series' chapter lands under its own volume name", async () => {
  const t = await setup(async () => POST_HTML)
  try {
    const res = await t.app.inject({ method: 'POST', url: '/api/best-of/issues/9031/download' })
    expect(res.statusCode).toBe(202)
    expect(t.enqueue).toHaveBeenCalledWith(expect.objectContaining({ edition: 'Web of Spider-Man', issueId: 9031 }))
  } finally { await t.cleanup() }
})

test('an issue nothing uniquely matches is refused, and says why', async () => {
  const t = await setup(async () => POST_HTML)
  try {
    const res = await t.app.inject({ method: 'POST', url: '/api/best-of/issues/33/download' })
    expect(res.statusCode).toBe(409)
    expect(res.json().reason).toBeTruthy()
    expect(t.enqueue).not.toHaveBeenCalled()
  } finally { await t.cleanup() }
})
