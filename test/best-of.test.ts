import { test, expect, vi } from 'vitest'
import Fastify from 'fastify'
import readingListRoutes from '../server/routes/readingLists.js'
import followRoutes from '../server/routes/follows.js'
import { openDb } from '../server/db.js'
import { upsertEdition, updateEdition } from '../server/models/editions.js'
import { insertBook, updateBook } from '../server/models/books.js'
import { setProgress } from '../server/models/progress.js'
import { addFollow, listFollows } from '../server/models/follows.js'
import { findStory, storiesHolding } from '../server/models/bestOfStories.js'
import { bookReadingLists } from '../server/models/readingLists.js'
import { setComicVineKey } from '../server/models/settings.js'
import * as following from '../server/services/following.js'
import { nextWantedIssue, attemptFollowsForBook } from '../server/services/following.js'
import type { App } from '../server/types.js'
import type { BestOf } from '../server/bestOf/types.js'
import type { Config } from '../server/config.js'

// Five of a character's stories, in the order they came out: one all Amazing's own, one in
// Spectacular, one in Amazing's annual, one that runs through another series - Kraven's
// Last Hunt's shape, whose other part is a chapter and not a tie-in - and a mini of its own.
// Hoisted with the mock that hands it out, which runs before anything else in the file.
const { BEST } = vi.hoisted(() => ({ BEST: {
  id: 1001,
  slug: 'best-of-spider-man',
  subject: 'Spider-Man',
  universe: 'Marvel',
  sources: [{ name: 'IGN', url: 'https://ign/best' }],
  stories: [
    {
      name: 'The Master Planner',
      description: 'Doctor Octopus is back.',
      cover: 'https://cv/31.jpg',
      issues: [
        { cv: 31, volume: 'The Amazing Spider-Man', volumeId: 2127, number: '31', coverDate: '1965-12-01' },
        { cv: 32, volume: 'The Amazing Spider-Man', volumeId: 2127, number: '32', coverDate: '1966-01-01' },
        { cv: 33, volume: 'The Amazing Spider-Man', volumeId: 2127, number: '33', coverDate: '1966-02-01', title: 'The Final Chapter!' },
      ],
    },
    {
      name: 'The Death of Jean DeWolff',
      issues: [
        { cv: 107, volume: 'Peter Parker, the Spectacular Spider-Man', volumeId: 139754, number: '107', coverDate: '1985-10-01' },
      ],
    },
    {
      name: 'The Wedding!',
      issues: [
        { cv: 2121, volume: 'The Amazing Spider-Man Annual', volumeId: 2189, number: '21', coverDate: '1987-09-01' },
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
      name: 'Spider-Man: Blue',
      issues: [
        { cv: 7001, volume: 'Spider-Man: Blue', volumeId: 9376, number: '1', coverDate: '2002-07-01' },
      ],
    },
  ],
} satisfies BestOf }))

// Only the best-of is stood in: it reaches the shelf through the real registry of lists.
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
  setComicVineKey(db, 'test-key')
  await app.register(readingListRoutes, { fetchPage })
  await app.register(followRoutes, { fetchPage })

  // One index row that can only be Web of Spider-Man #31.
  db.prepare(
    `INSERT INTO comic_index (title, url, category, imported_at, number, year)
     VALUES (?,?,?,?,?,?)`,
  ).run('Web of Spider-Man #31 (1987)', 'https://index/web-31', 'comics', '2026-09-14', '031', 1987)

  const asm = upsertEdition(db, { name: 'The Amazing Spider-Man (1963)', folder: 'The Amazing Spider-Man (1963)' })
  updateEdition(db, asm.id, { comicvineId: 2127, cvName: 'The Amazing Spider-Man' })
  const own = (cvId: number, finished: boolean) => {
    const b = insertBook(db, { editionId: asm.id, filePath: `best-of-test/${cvId}.cbz`, pageCount: 10, fileSize: 1 })!
    updateBook(db, b.id, { comicvineId: cvId })
    if (finished) setProgress(db, b.id, { lastPage: 9, completed: true })
    return b
  }
  const row = async () => (await app.inject({ url: '/api/lists' })).json().lists
    .find((l: { slug: string }) => l.slug === 'best-of-spider-man')
  const page = async () => (await app.inject({ url: '/api/lists/best-of-spider-man' })).json()
  return { app, db, enqueue, own, row, page, cleanup: () => app.close() }
}

test('a best-of is a row on the Reading Lists shelf, under its universe, counted in stories', async () => {
  const t = await setup()
  try {
    expect(await t.row()).toMatchObject({
      id: 1001,
      name: 'Best of Spider-Man',
      universe: 'Marvel',
      years: '1965–2002',
      description: 'Picked from 1 published ranking, each story told in full.',
      size: { core: 8, full: 8 },
      stories: { total: 5, read: 0 },
      read: 0,
      next: null,
    })
    // A reading list has no stories to count.
    const lists = (await t.app.inject({ url: '/api/lists' })).json().lists
    expect(lists.find((l: { slug: string }) => l.slug !== 'best-of-spider-man').stories).toBeNull()
  } finally { await t.cleanup() }
})

test('its page holds every story in order, each with its teaser, cover and issues', async () => {
  const t = await setup()
  try {
    const book = t.own(31, true)
    const body = await t.page()
    expect(body.list).toMatchObject({ name: 'Best of Spider-Man', bestOf: { sources: [{ name: 'IGN', url: 'https://ign/best' }] } })
    expect(body.hasExtras).toBe(false)
    expect(body.phases.map((p: { name: string }) => p.name)).toEqual([
      'The Master Planner', 'The Death of Jean DeWolff', 'The Wedding!', "Kraven's Last Hunt", 'Spider-Man: Blue',
    ])
    // Each story is followed under its first issue's id.
    expect(body.phases[0]).toMatchObject({ teaser: 'Doctor Octopus is back.', cover: 'https://cv/31.jpg', storyId: 31 })
    expect(body.phases[1]).toMatchObject({ teaser: null, cover: null, storyId: 107 })

    const [first, , third] = body.phases[0].sections[0].issues
    expect(first).toMatchObject({ id: 31, owned: true, bookId: book.id, readState: 'read' })
    expect(third).toMatchObject({ id: 33, name: 'The Final Chapter!', owned: false, match: null })

    // The other series' part is drawn like any other issue of the story.
    expect(body.phases[3].sections[0].issues[0]).toMatchObject({
      id: 9031, volumeName: 'Web of Spider-Man', owned: false, extra: false,
      match: { title: 'Web of Spider-Man #31 (1987)' },
      siteUrl: 'https://comicvine.gamespot.com/web-31/4000-9031/',
    })
  } finally { await t.cleanup() }
})

// A story you are part-way through is the one Continue carries on with.
test('in the middle of a story, what comes next is the rest of it', async () => {
  const t = await setup()
  try {
    t.own(31, true)
    const next = t.own(32, false)
    expect((await t.page()).next).toEqual({ core: 32, full: 32 })
    expect((await t.row()).next).toEqual({ bookId: next.id, label: 'The Amazing Spider-Man #32' })
    expect((await t.row()).stories).toEqual({ total: 5, read: 0 })
  } finally { await t.cleanup() }
})

// "Once I read one best-of story it should not follow the next one": finishing a story is
// the end of what Continue offers, whichever stories are left before or after it.
test('a finished story is the end: Continue does not move on to the next', async () => {
  const t = await setup()
  try {
    t.own(9031, true)
    t.own(293, true)
    t.own(7001, false)
    expect((await t.page()).next).toEqual({ core: null, full: null })
    expect(await t.row()).toMatchObject({ stories: { total: 5, read: 1 }, next: null })
  } finally { await t.cleanup() }
})

/** A database holding Amazing, with a way to own - and finish - one of its comics. */
function library() {
  const db = openDb(':memory:')
  const asm = upsertEdition(db, { name: 'The Amazing Spider-Man (1963)', folder: 'The Amazing Spider-Man (1963)' })
  updateEdition(db, asm.id, { comicvineId: 2127, cvName: 'The Amazing Spider-Man' })
  const read = (cvId: number) => {
    const b = insertBook(db, { editionId: asm.id, filePath: `best-of-test/${cvId}.cbz`, pageCount: 10, fileSize: 1 })!
    updateBook(db, b.id, { comicvineId: cvId })
    setProgress(db, b.id, { lastPage: 9, completed: true })
  }
  return { db, read }
}

// "I want to pick a story to follow": picking it is the choice to read it, so it does not
// wait for you to begin, and its end is the end of it.
test('a followed story fetches from its first issue, and stops at its end', () => {
  const { db, read } = library()
  const follow = addFollow(db, 'story', 31, 'The Master Planner')

  expect(nextWantedIssue(db, follow)).toMatchObject({ state: 'wanted', issue: { id: 31 }, editionName: 'The Amazing Spider-Man (1963)' })
  read(31)
  expect(nextWantedIssue(db, follow)).toMatchObject({ state: 'wanted', issue: { id: 32 } })
  read(32)
  read(33)
  // The Master Planner is done, and Jean DeWolff is not fetched for you.
  expect(nextWantedIssue(db, follow).state).toBe('caught-up')
})

test("another series' chapter of a followed story is wanted under its own volume", () => {
  const { db } = library()
  const follow = addFollow(db, 'story', 9031, "Kraven's Last Hunt")
  expect(nextWantedIssue(db, follow)).toMatchObject({
    state: 'wanted', issue: { id: 9031, number: '31' }, volumeName: 'Web of Spider-Man', editionName: 'Web of Spider-Man',
  })
})

test('a story gone from its best-of no longer resolves', () => {
  const { db } = library()
  expect(nextWantedIssue(db, addFollow(db, 'story', 5, 'Gone')).state).toBe('unresolved')
})

test('a story is found by its first issue, and an issue by the stories holding it', () => {
  expect(findStory(9031)?.story.name).toBe("Kraven's Last Hunt")
  expect(findStory(9031)?.bestOf.slug).toBe('best-of-spider-man')
  // Only the first issue names a story.
  expect(findStory(293)).toBeUndefined()
  expect(storiesHolding(293)).toEqual([9031])
  expect(storiesHolding(5)).toEqual([])
})

test('a story is followed by its id, under its own name', async () => {
  const t = await setup()
  try {
    const res = await t.app.inject({ method: 'POST', url: '/api/follows', payload: { kind: 'story', storyId: 9031 } })
    expect(res.statusCode).toBe(200)
    expect(res.json().follow).toMatchObject({ kind: 'story', refId: 9031, name: "Kraven's Last Hunt" })
    const missing = await t.app.inject({ method: 'POST', url: '/api/follows', payload: { kind: 'story', storyId: 293 } })
    expect(missing.statusCode).toBe(404)
  } finally { await t.cleanup() }
})

// Drawn on Following and Home as a list is: the best-of's page, and the story's comics.
test('a followed story tells the shelf where its page is and which comics are its', async () => {
  const t = await setup()
  try {
    addFollow(t.db, 'story', 9031, "Kraven's Last Hunt")
    const [view] = (await t.app.inject({ url: '/api/follows' })).json().follows
    expect(view).toMatchObject({
      kind: 'story', refId: 9031, name: "Kraven's Last Hunt",
      list: { slug: 'best-of-spider-man', issueIds: [9031, 293] },
    })
  } finally { await t.cleanup() }
})

// Finishing a chapter is what moves a followed story on, as it does a list.
test('finishing a comic attempts the follow on the story it is part of', async () => {
  const t = await setup()
  const spy = vi.spyOn(following, 'attemptFollow').mockResolvedValue('queued')
  try {
    addFollow(t.db, 'story', 9031, "Kraven's Last Hunt")
    addFollow(t.db, 'story', 31, 'The Master Planner')
    const book = t.own(293, true)
    await attemptFollowsForBook(t.app as unknown as App, { ...book, comicvineId: 293 })
    expect(spy.mock.calls.map((c) => c[1])).toEqual([expect.objectContaining({ kind: 'story', refId: 9031 })])
  } finally { spy.mockRestore(); await t.cleanup() }
})

test('a whole best-of cannot be followed, and an old follow of one is let go', async () => {
  const t = await setup()
  try {
    const res = await t.app.inject({ method: 'POST', url: '/api/follows', payload: { kind: 'list', listId: 1001 } })
    expect(res.statusCode).toBe(400)
    addFollow(t.db, 'list', 1001, 'Best of Spider-Man')
    expect((await t.app.inject({ url: '/api/follows' })).json().follows).toEqual([])
    expect(listFollows(t.db)).toEqual([])
  } finally { await t.cleanup() }
})

// A place among every story says nothing, so an issue's page names no best-of.
test("an issue's page leaves the best-of out of its reading lists", async () => {
  const t = await setup()
  try {
    expect(bookReadingLists(t.db, 31)).toEqual([])
  } finally { await t.cleanup() }
})

// The arc rule: nothing of Web of Spider-Man is yours, so it lands under its own volume's
// name - not under the run you are reading the story from.
test("another series' chapter lands under its own volume name", async () => {
  const t = await setup(async () => POST_HTML)
  try {
    const res = await t.app.inject({ method: 'POST', url: '/api/lists/issues/9031/download' })
    expect(res.statusCode).toBe(202)
    expect(t.enqueue).toHaveBeenCalledWith(expect.objectContaining({ edition: 'Web of Spider-Man', issueId: 9031 }))
  } finally { await t.cleanup() }
})

test('an issue nothing uniquely matches is refused, and says why', async () => {
  const t = await setup(async () => POST_HTML)
  try {
    const res = await t.app.inject({ method: 'POST', url: '/api/lists/issues/33/download' })
    expect(res.statusCode).toBe(409)
    expect(res.json().reason).toBeTruthy()
    expect(t.enqueue).not.toHaveBeenCalled()
  } finally { await t.cleanup() }
})
