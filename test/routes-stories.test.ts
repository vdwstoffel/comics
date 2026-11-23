import { test, expect, beforeEach, afterEach, vi } from 'vitest'
import Fastify from 'fastify'
import { openDb } from '../server/db.js'
import storyRoutes from '../server/routes/stories.js'
import { upsertEdition, updateEdition } from '../server/models/editions.js'
import { cacheVolumeIssues } from '../server/models/volumeIssues.js'
import { cacheArc } from '../server/models/arcCache.js'
import type { FastifyInstance } from 'fastify'

const ASM = 163325
const VENOM = 167333

let app: FastifyInstance, editionId: number
let fetchPage: ReturnType<typeof vi.fn>
let cv: { searchIssueNames: ReturnType<typeof vi.fn>; listVolumeIssueTexts: ReturnType<typeof vi.fn> }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** A book page as PRH serves it: the book in one attribute, its blurb escaped once more inside. */
function bookPage(workId: number, title: string, onSale: string, collecting: string): string {
  const work = {
    workId, isbn: 9781302960000 + workId, title, onSaleDate: { date: onSale }, format: { code: 'TR' },
    aboutTheBook: esc(`<b>${title}</b><br><br>Spider-Man&rsquo;s story.<br><br>COLLECTING: ${collecting}`),
  }
  return `<div class="grid-item" data-workid="${workId}" data-work="${esc(JSON.stringify(work))}"></div>`
}

const PAGES: Record<string, string> = {
  'https://www.penguinrandomhouse.com/books/1/': bookPage(1, 'Amazing Spider-Man Vol. 1: Get Back Up', '2025-12-09', 'Amazing Spider-Man (2025) #1-5'),
  'https://www.penguinrandomhouse.com/books/2/': bookPage(2, 'Amazing Spider-Man Vol. 2: Through The Gates Of Hell', '2026-03-03', 'Amazing Spider-Man (2025) #6-10'),
  'https://www.penguinrandomhouse.com/books/3/': '<div data-work="{&quot;workId&quot;:3,&quot;title&quot;:&quot;Tell Me Everything&quot;,&quot;aboutTheBook&quot;:&quot;A novel.&quot;}"></div>',
}
const SEARCH = '<a href="https://www.penguinrandomhouse.com/books/706912/menu/readers-guide/">Guide</a>'
  + '<a href="/books/2/vol-2/">Vol. 2</a><a href="/books/1/vol-1/">Vol. 1</a><a href="/books/3/novel/">Novel</a>'

beforeEach(async () => {
  app = Fastify()
  app.decorate('db', openDb(':memory:'))
  fetchPage = vi.fn(async (url: string) => {
    if (url.includes('/search/site')) return SEARCH
    const page = PAGES[url]
    if (!page) throw new Error(`404 ${url}`)
    return page
  })
  cv = { searchIssueNames: vi.fn(async () => []), listVolumeIssueTexts: vi.fn(async () => []) }
  await app.register(storyRoutes, { fetchPage, pauseMs: 0, cv })

  const edition = upsertEdition(app.db, { name: 'Amazing Spider-Man (2025)', folder: 'asm' })
  updateEdition(app.db, edition.id, { comicvineId: ASM, cvName: 'The Amazing Spider-Man', cvStartYear: 2025 })
  editionId = edition.id
  cacheVolumeIssues(app.db, ASM, Array.from({ length: 30 }, (_, i) => ({ id: 1000 + i + 1, number: String(i + 1) })))
})
afterEach(async () => { await app.close() })

const stories = async (query = '') => (await app.inject({ method: 'GET', url: `/api/editions/${editionId}/stories${query}` })).json()

/** Ask until the look the first request started has finished. */
async function settled() {
  for (let i = 0; i < 50; i++) {
    const body = await stories()
    if (!body.checking) return body
    await new Promise((r) => setTimeout(r, 5))
  }
  throw new Error('the lookup never finished')
}

test('the first view starts a look and answers at once; the next view has the paperbacks', async () => {
  const first = await stories()
  expect(first.checking).toBe(true)
  expect(first.groups).toEqual([])

  const body = await settled()
  expect(body.checkedAt).not.toBeNull()
  const paperbacks = body.groups
  expect(paperbacks.map((g: { title: string }) => g.title)).toEqual([
    'Amazing Spider-Man Vol. 1: Get Back Up', 'Amazing Spider-Man Vol. 2: Through The Gates Of Hell',
  ])
  expect(paperbacks[1]).toMatchObject({
    key: 'prh:2',
    coverUrl: 'https://images.penguinrandomhouse.com/cover/9781302960002',
    onSale: '2026-03-03',
    url: 'https://www.penguinrandomhouse.com/books/2/',
    blurb: 'Amazing Spider-Man Vol. 2: Through The Gates Of Hell\n\nSpider-Man’s story.',
  })
  expect(paperbacks[1].issues.map((i: { id: number }) => i.id)).toEqual([1006, 1007, 1008, 1009, 1010])
  // The search used the run's name, without the "The" no cover carries.
  expect(fetchPage.mock.calls[0][0]).toBe('https://www.penguinrandomhouse.com/search/site?q=Amazing+Spider-Man')
})

test('a run looked up this week is not looked up again on the next view', async () => {
  await stories()
  await settled()
  const calls = fetchPage.mock.calls.length
  await stories()
  await settled()
  expect(fetchPage.mock.calls.length).toBe(calls)
})

test('Refresh looks again, and books read lately are not read again', async () => {
  await stories()
  await settled()
  fetchPage.mockClear()
  await stories('?refresh=1')
  await settled()
  // Only the search: both books are already published, and were read moments ago.
  expect(fetchPage.mock.calls.map((c) => c[0])).toEqual([
    'https://www.penguinrandomhouse.com/search/site?q=Amazing+Spider-Man',
  ])
})

test('a site that cannot be read leaves the run plain, and is not asked again within the hour', async () => {
  fetchPage.mockImplementation(async () => { throw new Error('503') })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  await stories()
  const body = await settled()
  expect(body.groups).toEqual([])
  expect(body.checkedAt).toBeNull()
  const calls = fetchPage.mock.calls.length
  await stories()
  await settled()
  expect(fetchPage.mock.calls.length).toBe(calls)
})

test('an issue no paperback holds is in no group, whatever arc it is in', async () => {
  // #23 and #24 are Death Spiral, which runs through Venom too - and no book here holds them.
  cacheArc(app.db, 61345, {
    id: 61345, name: 'Death Spiral', deck: 'Spider-Man and Venom.',
    issues: [
      { id: 1023, number: '23', volumeName: 'The Amazing Spider-Man', volumeId: ASM },
      { id: 9255, number: '255', volumeName: 'Venom', volumeId: VENOM },
      { id: 1024, number: '24', volumeName: 'The Amazing Spider-Man', volumeId: ASM },
    ],
  })
  await stories()
  const body = await settled()
  expect(body.groups.map((g: { key: string }) => g.key)).toEqual(['prh:1', 'prh:2'])
  const held = body.groups.flatMap((g: { issues: Array<{ id: number }> }) => g.issues.map((i) => i.id))
  expect(held).not.toContain(1023)
  // ...and a book's covers carry no arc either.
  expect(body.groups[0].issues[0]).toEqual({ id: 1001, part: null })
})

test('a crossover\'s own book is everything its list names, in the arc\'s reading order', async () => {
  PAGES['https://www.penguinrandomhouse.com/books/1/'] = bookPage(1, 'Amazing Spider-Man/Venom: Death Spiral', '2026-11-24', 'Amazing Spider-Man (2025) #1-2, Venom (2025) #255')
  cacheArc(app.db, 61345, {
    id: 61345, name: 'Death Spiral',
    issues: [
      { id: 1001, number: '1', volumeName: 'The Amazing Spider-Man', volumeId: ASM },
      { id: 9255, number: '255', volumeName: 'Venom', volumeId: VENOM },
      { id: 1002, number: '2', volumeName: 'The Amazing Spider-Man', volumeId: ASM },
      // In the arc, but not in the book: the book's list decides what is drawn.
      { id: 9256, number: '256', volumeName: 'Venom', volumeId: VENOM },
    ],
  })
  try {
    await stories()
    const body = await settled()
    const book = body.groups.find((g: { key: string }) => g.key === 'prh:1')
    expect(book.readingOrder.map((i: { id: number }) => i.id)).toEqual([1001, 9255, 1002])
    expect(book.readingOrder[1]).toMatchObject({ volumeName: 'Venom', number: '255', owned: false })
  } finally {
    PAGES['https://www.penguinrandomhouse.com/books/1/'] = bookPage(1, 'Amazing Spider-Man Vol. 1: Get Back Up', '2025-12-09', 'Amazing Spider-Man (2025) #1-5')
  }
})

test('a volume of the run whose issues are all one crossover\'s, printing no other series, stays the run\'s', async () => {
  // Vol. 1 holds #1-5, and every one of them is in an arc that reaches into Venom.
  cacheArc(app.db, 4242, {
    id: 4242, name: 'Zero Year',
    issues: [
      ...[1, 2, 3, 4, 5].map((n) => ({ id: 1000 + n, number: String(n), volumeName: 'The Amazing Spider-Man', volumeId: ASM })),
      { id: 9300, number: '300', volumeName: 'Venom', volumeId: VENOM },
    ],
  })
  await stories()
  const body = await settled()
  expect(body.groups.find((g: { key: string }) => g.key === 'prh:1').readingOrder).toBeUndefined()
})

test('a hole PRH leaves in the middle of a run is filled from Comic Vine\'s record of the book', async () => {
  // PRH has Vol. 1 (#1-5) and Vol. 2 (#6-10), and a Vol. 4 (#16-20): #11-15 are a hole.
  PAGES['https://www.penguinrandomhouse.com/books/4/'] = bookPage(4, 'Amazing Spider-Man Vol. 4: Later', '2026-07-14', 'Amazing Spider-Man (2025) #16-20')
  fetchPage.mockImplementation(async (url: string) => {
    if (url.includes('/search/site')) return SEARCH + '<a href="/books/4/vol-4/">Vol. 4</a>'
    const page = PAGES[url]
    if (!page) throw new Error(`404 ${url}`)
    return page
  })
  cv.searchIssueNames.mockImplementation(async () => [
    { id: 7003, name: 'Volume 3: Resolute', volumeId: 169193, volumeName: 'The Amazing Spider-Man' },
    // A trade of another run is not this run's, whatever it is called.
    { id: 8001, name: 'Volume 1', volumeId: 73547, volumeName: 'Superman/Batman' },
  ])
  cv.listVolumeIssueTexts.mockImplementation(async () => [
    { id: 7003, number: '3', name: 'Volume 3: Resolute', storeDate: '2026-06-10', siteUrl: 'https://cv/7003', coverUrl: 'https://cv/7003.jpg',
      description: '<p>COLLECTING: Amazing Spider-Man (2025) #11-15</p>' },
  ])
  try {
    await stories()
    const body = await settled()
    expect(cv.listVolumeIssueTexts).toHaveBeenCalledTimes(1)
    expect(cv.listVolumeIssueTexts).toHaveBeenCalledWith(169193)
    const vol3 = body.groups.find((g: { key: string }) => g.key === 'cv:7003')
    expect(vol3).toMatchObject({ title: 'The Amazing Spider-Man Volume 3: Resolute', url: 'https://cv/7003', coverUrl: 'https://cv/7003.jpg' })
    expect(vol3.issues.map((i: { id: number }) => i.id)).toEqual([1011, 1012, 1013, 1014, 1015])
  } finally {
    delete PAGES['https://www.penguinrandomhouse.com/books/4/']
  }
})

test('a run with no hole in its middle does not ask Comic Vine', async () => {
  await stories()
  await settled()
  // Vol. 1 and Vol. 2 hold #1-10; #11-30 come after the last book, which is "not yet".
  expect(cv.searchIssueNames).not.toHaveBeenCalled()
})

test('a line whose titles carry a tag is searched with it for the volumes it is missing', async () => {
  PAGES['https://www.penguinrandomhouse.com/books/5/'] = bookPage(5, 'Amazing Spider-Man Vol. 5: Dark City (The New 52)', '2015-05-05', 'Amazing Spider-Man (2025) #21-25')
  fetchPage.mockImplementation(async (url: string) => {
    if (url.includes('/search/site')) return '<a href="/books/5/vol-5/">Vol. 5</a>'
    const page = PAGES[url]
    if (!page) throw new Error(`404 ${url}`)
    return page
  })
  try {
    await stories()
    await settled()
    const searches = fetchPage.mock.calls.map((c) => decodeURIComponent(String(c[0]).replace(/\+/g, ' '))).filter((u) => u.includes('/search/site'))
    expect(searches).toContain('https://www.penguinrandomhouse.com/search/site?q=Amazing Spider-Man New 52')
    expect(searches).toContain('https://www.penguinrandomhouse.com/search/site?q=Amazing Spider-Man Vol. 1 New 52')
  } finally {
    delete PAGES['https://www.penguinrandomhouse.com/books/5/']
  }
})

test('an edition with no Comic Vine volume has no stories, and nothing is looked up', async () => {
  const plain = upsertEdition(app.db, { name: 'Loose Issues', folder: 'loose' })
  const body = (await app.inject({ method: 'GET', url: `/api/editions/${plain.id}/stories` })).json()
  expect(body).toEqual({ checking: false, checkedAt: null, groups: [] })
  expect(fetchPage).not.toHaveBeenCalled()
})
