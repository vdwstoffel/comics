import { test, expect } from 'vitest'
import { createComicVine } from '../server/lib/comicvine.js'

function mockFetch(routes: Array<[string, unknown]>) {
  return async (url: string) => {
    for (const [needle, body] of routes) {
      if (url.includes(needle)) return { ok: true, json: async () => body }
    }
    throw new Error(`unexpected url ${url}`)
  }
}

test('search maps issue results', async () => {
  const cv = createComicVine({
    apiKey: 'k',
    now: () => 0,
    fetchImpl: mockFetch([
      ['/search/', { results: [{ id: 42, name: 'Batman', issue_number: '1',
        cover_date: '2011-11-01', image: { thumb_url: 't.jpg' },
        volume: { name: 'Batman' } }] }],
    ]),
  })
  const results = await cv.search('batman', 'issue')
  expect(results[0]).toMatchObject({ id: 42, name: 'Batman', issueNumber: '1', year: '2011' })
})

test('getIssue maps fields and strips html', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([
      ['/issue/', { results: {
        name: 'Year One', issue_number: '1', cover_date: '2011-11-01',
        description: '<p>Bruce returns.</p>',
        person_credits: [{ name: 'Scott Snyder', role: 'writer' }, { name: 'Greg Capullo', role: 'penciler' }],
        image: { original_url: 'cover.jpg' },
      } }],
    ]),
  })
  const issue = await cv.getIssue(42)
  expect(issue).toMatchObject({
    title: 'Year One', number: '1', date: '2011-11',
    summary: 'Bruce returns.', writer: 'Scott Snyder', penciller: 'Greg Capullo', coverUrl: 'cover.jpg',
  })
})

test('getIssue returns volumeId from volume.id', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([
      ['/issue/', { results: {
        name: 'Year One', issue_number: '1', cover_date: '2011-11-01',
        description: null,
        volume: { name: 'Batman', id: 7890 },
      } }],
    ]),
  })
  const issue = await cv.getIssue(42)
  expect(issue.volumeId).toBe(7890)
})

test('getIssue volumeId is undefined when volume has no id', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([
      ['/issue/', { results: {
        name: 'Year One', issue_number: '1', cover_date: '2011-11-01',
        description: null,
        volume: { name: 'Batman' },
      } }],
    ]),
  })
  const issue = await cv.getIssue(42)
  expect(issue.volumeId).toBeUndefined()
})

test('getIssue maps rich fields: multi-role credits, characters, teams, arcs, year, siteUrl', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([
      ['/issue/', { results: {
        name: 'Year One', issue_number: '1', cover_date: '2011-11-01',
        description: '<p>Bruce returns.</p>',
        person_credits: [
          { name: 'Scott Snyder', role: 'writer, cover' },
          { name: 'Greg Capullo', role: 'penciler' },
          { name: 'Jonathan Glapion', role: 'inker' },
        ],
        character_credits: [{ id: 1699, name: 'Batman' }, { id: 9268, name: 'The Joker' }],
        team_credits: [{ name: 'Justice League' }],
        story_arc_credits: [{ id: 42125, name: 'Court of Owls' }],
        image: { original_url: 'https://example.com/cover.jpg' },
        site_detail_url: 'https://comicvine.gamespot.com/batman-1/4000-12345/',
      } }],
    ]),
  })
  const issue = await cv.getIssue(42)

  // Basic fields
  expect(issue.title).toBe('Year One')
  expect(issue.year).toBe(2011)
  expect(issue.coverUrl).toBe('https://example.com/cover.jpg')
  expect(issue.siteUrl).toBe('https://comicvine.gamespot.com/batman-1/4000-12345/')

  // Multi-role split: "writer, cover" → two separate entries
  expect(issue.credits).toContainEqual({ name: 'Scott Snyder', role: 'writer' })
  expect(issue.credits).toContainEqual({ name: 'Scott Snyder', role: 'cover' })
  expect(issue.credits).toContainEqual({ name: 'Greg Capullo', role: 'penciler' })
  expect(issue.credits).toContainEqual({ name: 'Jonathan Glapion', role: 'inker' })
  // 4 entries total: 2 from Snyder + 1 each from Capullo and Glapion
  expect(issue.credits).toHaveLength(4)

  // Arrays
  expect(issue.characters).toEqual([{ id: 1699, name: 'Batman' }, { id: 9268, name: 'The Joker' }])
  expect(issue.teams).toEqual(['Justice League'])
  expect(issue.storyArcs).toEqual([{ id: 42125, name: 'Court of Owls' }])
})

test('getIssue returns empty arrays when no credits/tags', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([
      ['/issue/', { results: {
        name: 'Empty Issue', issue_number: '2', cover_date: '2020-01-01',
        description: null,
      } }],
    ]),
  })
  const issue = await cv.getIssue(99)
  expect(issue.credits).toEqual([])
  expect(issue.characters).toEqual([])
  expect(issue.teams).toEqual([])
  expect(issue.storyArcs).toEqual([])
  expect(issue.year).toBe(2020)
})

import Fastify from 'fastify'
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import comicvineRoutes from '../server/routes/comicvine.js'
import { openDb } from '../server/db.js'
import { upsertEdition } from '../server/models/editions.js'
import { insertBook, getBook } from '../server/models/books.js'
import { getEdition } from '../server/models/editions.js'
import { getBookTags } from '../server/models/metadata.js'
import { makeCbz } from './helpers/makeCbz.js'
import { readZipEntry } from './helpers/readZipEntry.js'
import { setComicVineKey } from '../server/models/settings.js'
import type { Config } from '../server/config.js'

test('search route 400s when no API key configured', async () => {
  const app = Fastify()
  app.decorate('db', openDb(':memory:'))
  app.decorate('config', {} as Config)
  await app.register(comicvineRoutes)
  const res = await app.inject({ url: '/api/comicvine/search?q=batman' })
  expect(res.statusCode).toBe(400)
  await app.close()
})

test('apply route stores publisher on book and series when getVolume returns one', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-apply-'))
  mkdirSync(join(dir, 'Batman'), { recursive: true })
  await makeCbz(join(dir, 'Batman'), ['p1.png'], '001.cbz')

  // Mock fetch: issue returns volumeId 7890; volume returns publisher "DC"
  const mockFetchImpl = mockFetch([
    ['/issue/', { results: {
      // The route posts issueId 42, and a real response echoes that id back. applyIssueToBook
      // reads it to tell a record from an empty result, so a stand-in response has to carry it.
      id: 42,
      name: 'Year One', issue_number: '1', cover_date: '2011-11-01',
      description: null,
      volume: { name: 'Batman', id: 7890 },
      person_credits: [],
    } }],
    ['/volume/', { results: {
      name: 'Batman',
      publisher: { name: 'DC' },
      description: null,
    } }],
  ])

  const app = Fastify()
  const db = openDb(':memory:')
  const config = { comicsDir: dir, thumbsDir: dir } as Config
  app.decorate('db', db)
  app.decorate('config', config)
  setComicVineKey(db, 'test-key')
  // Override fetch in the module by injecting via the client — we pass a mock fetch to the route
  // by replacing globalThis.fetch before the module uses it
  const origFetch = globalThis.fetch
  globalThis.fetch = mockFetchImpl as unknown as typeof fetch

  await app.register(comicvineRoutes)

  const edition = upsertEdition(db, { name: 'Batman', folder: 'Batman' })
  const book = insertBook(db, { editionId: edition.id, filePath: 'Batman/001.cbz', pageCount: 1, fileSize: 100 })!

  try {
    const res = await app.inject({
      method: 'POST',
      url: `/api/books/${book.id}/comicvine`,
      payload: { issueId: 42 },
    })
    expect(res.statusCode).toBe(200)
    const updatedBook = getBook(db, book.id)!
    expect(updatedBook.publisher).toBe('DC')
    const updatedSeries = getEdition(db, edition.id)!
    expect(updatedSeries.publisher).toBe('DC')
  } finally {
    globalThis.fetch = origFetch
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('applying an issue embeds its metadata, credits and tags into the file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-embed-'))
  mkdirSync(join(dir, 'Batman'), { recursive: true })
  await makeCbz(join(dir, 'Batman'), ['p1.png'], '001.cbz')

  const mockFetchImpl = mockFetch([
    ['/issue/', { results: {
      // The route posts issueId 42, and a real response echoes that id back. applyIssueToBook
      // reads it to tell a record from an empty result, so a stand-in response has to carry it.
      id: 42,
      name: 'Shed', issue_number: '12', cover_date: '2011-11-01', description: null,
      volume: { name: 'Batman', id: 7890 },
      person_credits: [
        { name: 'Scott Snyder', role: 'writer' },
        { name: 'Greg Capullo', role: 'penciller, cover' },
      ],
      character_credits: [{ name: 'Batman' }, { name: 'Commissioner Gordon' }],
      team_credits: [{ name: 'Court of Owls' }],
      story_arc_credits: [{ name: 'The Black Mirror' }],
    } }],
    ['/volume/', { results: { name: 'Batman', publisher: { name: 'DC' }, description: null } }],
  ])

  const app = Fastify()
  const db = openDb(':memory:')
  app.decorate('db', db)
  app.decorate('config', { comicsDir: dir, thumbsDir: dir } as Config)
  setComicVineKey(db, 'test-key')
  const origFetch = globalThis.fetch
  globalThis.fetch = mockFetchImpl as unknown as typeof fetch

  await app.register(comicvineRoutes)
  const edition = upsertEdition(db, { name: 'Batman', folder: 'Batman' })
  const book = insertBook(db, { editionId: edition.id, filePath: 'Batman/001.cbz', pageCount: 1, fileSize: 100 })!

  try {
    const res = await app.inject({
      method: 'POST', url: `/api/books/${book.id}/comicvine`, payload: { issueId: 42 },
    })
    expect(res.statusCode).toBe(200)
    expect(res.json().book.comicinfoSynced).toBe(true)

    const xml = await readZipEntry(join(dir, 'Batman', '001.cbz'), 'ComicInfo.xml')
    expect(xml).toContain('<Title>Shed</Title>')
    expect(xml).toContain('<Writer>Scott Snyder</Writer>')
    expect(xml).toContain('<CoverArtist>Greg Capullo</CoverArtist>')
    expect(xml).toContain('<Characters>Batman, Commissioner Gordon</Characters>')
    expect(xml).toContain('<Teams>Court of Owls</Teams>')
    expect(xml).toContain('<StoryArc>The Black Mirror</StoryArc>')
  } finally {
    globalThis.fetch = origFetch
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

// The grid of candidates needs art big enough to read; thumb_url is 104x160, while
// small_url is 418x640. Both are mapped so a caller can pick the size it wants.
test('search maps the small image as the cover, keeping the thumbnail', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([
      ['/search/', { results: [{ id: 42, name: 'Batman', issue_number: '1',
        image: { thumb_url: 'scale_avatar/t.jpg', small_url: 'scale_small/s.jpg' } }] }],
    ]),
  })
  const [result] = await cv.search('batman', 'issue')
  expect(result).toMatchObject({ cover: 'scale_small/s.jpg', thumbnail: 'scale_avatar/t.jpg' })
})

test('a result with no small image falls back to the thumbnail for its cover', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([
      ['/search/', { results: [{ id: 42, name: 'Batman', image: { thumb_url: 't.jpg' } }] }],
    ]),
  })
  const [result] = await cv.search('batman', 'issue')
  expect(result.cover).toBe('t.jpg')
})

// --- character lookup -------------------------------------------------------

const HOBGOBLIN = {
  id: 7605,
  name: 'Hobgoblin (Kingsley)',
  real_name: 'Roderick Kingsley',
  // Comic Vine returns aliases as one newline-separated string, not a list.
  aliases: 'Roderick Kingsley\nHobgoblin\nDevil-Spider\nHobgobbler',
  deck: 'Roderick Kingsley became a worthy heir of the Goblin legacy.',
  publisher: { name: 'Marvel' },
  first_appeared_in_issue: { id: 20469, name: 'Pretty Poison', issue_number: '43' },
  count_of_issue_appearances: 576,
  image: { small_url: 'small.jpg', thumb_url: 'thumb.jpg' },
  site_detail_url: 'https://comicvine.gamespot.com/hobgoblin/4005-7605/',
}

test('getCharacter maps the fields the card renders', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([['/character/', { results: HOBGOBLIN }]]),
  })
  const c = await cv.getCharacter(7605)
  expect(c).toMatchObject({
    id: 7605,
    name: 'Hobgoblin (Kingsley)',
    realName: 'Roderick Kingsley',
    deck: 'Roderick Kingsley became a worthy heir of the Goblin legacy.',
    publisher: 'Marvel',
    firstAppearance: 'Pretty Poison #43',
    appearanceCount: 576,
    imageUrl: 'small.jpg',
    siteUrl: 'https://comicvine.gamespot.com/hobgoblin/4005-7605/',
  })
})

test('getCharacter splits the newline-separated aliases into a list', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([['/character/', { results: HOBGOBLIN }]]),
  })
  const c = await cv.getCharacter(7605)
  expect(c.aliases).toEqual(['Roderick Kingsley', 'Hobgoblin', 'Devil-Spider', 'Hobgobbler'])
})

test('getCharacter has no aliases when the field is absent', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([['/character/', { results: { id: 1, name: 'Nobody' } }]]),
  })
  const c = await cv.getCharacter(1)
  expect(c.aliases).toEqual([])
})

// The card renders the profile behind an expander, so it has to come down with the card.
// One 30KB request beats a second round trip against a 200/hour budget.
test('getCharacter requests the description the profile is built from', async () => {
  const urls: string[] = []
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: async (url: string) => {
      urls.push(url)
      return { ok: true, json: async () => ({ results: HOBGOBLIN }) }
    },
  })
  await cv.getCharacter(7605)
  const fieldList = new URL(urls[0]).searchParams.get('field_list')!
  expect(fieldList).toContain('description')
  expect(fieldList).toContain('deck')
})

// issue_credits is 576 entries for Hobgoblin and nothing renders it; it would triple the
// payload on its own.
test('getCharacter does not request the issue or volume credit lists', async () => {
  const urls: string[] = []
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: async (url: string) => {
      urls.push(url)
      return { ok: true, json: async () => ({ results: HOBGOBLIN }) }
    },
  })
  await cv.getCharacter(7605)
  const fieldList = new URL(urls[0]).searchParams.get('field_list')!
  expect(fieldList).not.toContain('issue_credits')
  expect(fieldList).not.toContain('volume_credits')
})

test('getCharacter turns the description into renderable blocks', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([['/character/', { results: {
      ...HOBGOBLIN,
      description: '<h2>Origin</h2><p>Roderick Kingsley was a <b>famous</b> designer.</p>',
    } }]]),
  })
  const c = await cv.getCharacter(7605)
  expect(c.profile).toEqual([
    { kind: 'heading', level: 2, text: 'Origin' },
    { kind: 'para', text: 'Roderick Kingsley was a famous designer.' },
  ])
})

test('a character with no description has an empty profile', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([['/character/', { results: { id: 1, name: 'Nobody' } }]]),
  })
  expect((await cv.getCharacter(1)).profile).toEqual([])
})

test('getCharacter addresses the character resource by its 4005 prefix', async () => {
  const urls: string[] = []
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: async (url: string) => {
      urls.push(url)
      return { ok: true, json: async () => ({ results: HOBGOBLIN }) }
    },
  })
  await cv.getCharacter(7605)
  expect(urls[0]).toContain('/character/4005-7605/')
})

test('applying an issue stores the Comic Vine id alongside each character tag', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-charid-'))
  mkdirSync(join(dir, 'Spider-Man'), { recursive: true })
  await makeCbz(join(dir, 'Spider-Man'), ['p1.png'], '238.cbz')

  const mockFetchImpl = mockFetch([
    ['/issue/', { results: {
      // The route posts issueId 42, and a real response echoes that id back. applyIssueToBook
      // reads it to tell a record from an empty result, so a stand-in response has to carry it.
      id: 42,
      name: 'The Hobgoblin', issue_number: '238', cover_date: '1983-03-01', description: null,
      volume: { name: 'The Amazing Spider-Man', id: 2127 },
      person_credits: [],
      character_credits: [{ id: 1443, name: 'Spider-Man' }, { id: 7605, name: 'Hobgoblin (Kingsley)' }],
      team_credits: [{ id: 999, name: 'Sinister Six' }],
    } }],
    ['/volume/', { results: { name: 'The Amazing Spider-Man', publisher: { name: 'Marvel' }, description: null } }],
  ])

  const app = Fastify()
  const db = openDb(':memory:')
  app.decorate('db', db)
  app.decorate('config', { comicsDir: dir, thumbsDir: dir } as Config)
  setComicVineKey(db, 'test-key')
  const origFetch = globalThis.fetch
  globalThis.fetch = mockFetchImpl as unknown as typeof fetch

  await app.register(comicvineRoutes)
  const edition = upsertEdition(db, { name: 'Spider-Man', folder: 'Spider-Man' })
  const book = insertBook(db, { editionId: edition.id, filePath: 'Spider-Man/238.cbz', pageCount: 1, fileSize: 100 })!

  try {
    const res = await app.inject({
      method: 'POST', url: `/api/books/${book.id}/comicvine`, payload: { issueId: 42 },
    })
    expect(res.statusCode).toBe(200)
    const tags = getBookTags(db, book.id)
    expect(tags).toContainEqual({ kind: 'character', value: 'Spider-Man', extId: 1443 })
    expect(tags).toContainEqual({ kind: 'character', value: 'Hobgoblin (Kingsley)', extId: 7605 })
  } finally {
    globalThis.fetch = origFetch
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

// --- story arcs -------------------------------------------------------------

const ARC = {
  id: 56676,
  name: 'Redemption',
  deck: 'A four part story arc.',
  publisher: { name: 'BOOM! Studios' },
  image: { medium_url: 'arc.jpg', original_url: 'arc-big.jpg' },
  site_detail_url: 'https://comicvine.gamespot.com/redemption/4045-56676/',
  // As Comic Vine returns them: out of reading order, and a tie-in carries no title.
  issues: [
    { id: 308492, name: 'Redemption, Part Two', site_detail_url: 'https://cv/part-two' },
    { id: 306000, name: 'Redemption, Part One', site_detail_url: 'https://cv/part-one' },
    { id: 312721, name: null, site_detail_url: 'https://cv/tie-in-7' },
    { id: 309601, name: 'Redemption, Part Three', site_detail_url: 'https://cv/part-three' },
    { id: 305000, name: null, site_detail_url: 'https://cv/tie-in-8' },
  ],
}

// What /issues/ gives back for those five. The ids deliberately disagree with the dates:
// Sidekicks #7 has the highest id and shipped first, #8 the lowest and shipped in week three.
const ARC_ISSUE_DETAILS = {
  results: [
    { id: 306000, issue_number: '1', name: 'Redemption, Part One', cover_date: '2015-06-01', store_date: '2015-04-01', volume: { id: 1, name: 'Redemption' } },
    { id: 308492, issue_number: '2', name: 'Redemption, Part Two', cover_date: '2015-07-01', store_date: '2015-05-06', volume: { id: 1, name: 'Redemption' } },
    { id: 309601, issue_number: '3', name: 'Redemption, Part Three', cover_date: '2015-08-01', store_date: '2015-06-03', volume: { id: 1, name: 'Redemption' } },
    { id: 312721, issue_number: '7', name: null, cover_date: '2015-05-01', store_date: '2015-03-04', volume: { id: 2, name: 'Sidekicks' } },
    { id: 305000, issue_number: '8', name: null, cover_date: '2015-07-01', store_date: '2015-05-06', volume: { id: 2, name: 'Sidekicks' } },
  ],
  number_of_total_results: 5,
}

const arcRoutes: Array<[string, unknown]> = [
  ['/story_arc/', { results: ARC }],
  ['/issues/', ARC_ISSUE_DETAILS],
]

test('getStoryArc maps the fields the arc page renders', async () => {
  const cv = createComicVine({ apiKey: 'k', now: () => 0, fetchImpl: mockFetch(arcRoutes) })
  const arc = await cv.getStoryArc(56676)
  expect(arc).toMatchObject({
    id: 56676,
    name: 'Redemption',
    deck: 'A four part story arc.',
    publisher: 'BOOM! Studios',
    imageUrl: 'arc.jpg',
    siteUrl: 'https://comicvine.gamespot.com/redemption/4045-56676/',
  })
})

// The arc response carries no date, number or volume, so the order has to come from a
// second lookup. Ascending id used to stand in for it and is wrong whenever a tie-in was
// entered into Comic Vine out of step with its release.
test('getStoryArc orders the issues by the day they went on sale', async () => {
  const cv = createComicVine({ apiKey: 'k', now: () => 0, fetchImpl: mockFetch(arcRoutes) })
  const arc = await cv.getStoryArc(56676)
  expect(arc.issues.map((i) => i.id)).toEqual([312721, 306000, 308492, 305000, 309601])
})

// Two books ship on the same Wednesday; the one whose series the arc is named for reads first.
test('getStoryArc puts the main series ahead of a tie-in that shipped the same day', async () => {
  const cv = createComicVine({ apiKey: 'k', now: () => 0, fetchImpl: mockFetch(arcRoutes) })
  const arc = await cv.getStoryArc(56676)
  const sameDay = arc.issues.filter((i) => i.storeDate === '2015-05-06').map((i) => i.id)
  expect(sameDay).toEqual([308492, 305000])
})

// A tile reading "Issue 1182995" tells you nothing. Comic Vine titles only a fraction of
// issues, so the series and number are what the arc page actually has to label with.
test('getStoryArc carries the series and number the arc response leaves out', async () => {
  const cv = createComicVine({ apiKey: 'k', now: () => 0, fetchImpl: mockFetch(arcRoutes) })
  const arc = await cv.getStoryArc(56676)
  const tieIn = arc.issues.find((i) => i.id === 312721)
  expect(tieIn).toMatchObject({ volumeName: 'Sidekicks', number: '7', storeDate: '2015-03-04' })
})

// Which volume a tie-in belongs to is what decides where a download of it lands, and the
// name cannot answer that: Marvel and DC relaunch under identical names constantly.
test('getStoryArc carries the id of the volume each issue belongs to', async () => {
  const cv = createComicVine({ apiKey: 'k', now: () => 0, fetchImpl: mockFetch(arcRoutes) })
  const arc = await cv.getStoryArc(56676)
  const tieIn = arc.issues.find((i) => i.id === 312721)
  expect(tieIn?.volumeId).toBe(2)
})

// Cover dates run about two months ahead of on-sale dates, so an arc where only some books
// carry a store date must sort on cover dates throughout rather than interleave the two.
test('getStoryArc sorts on cover dates when an issue has no on-sale date', async () => {
  const partial = {
    results: ARC_ISSUE_DETAILS.results.map((r) =>
      r.id === 312721 ? { ...r, store_date: null } : r),
    number_of_total_results: 5,
  }
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([['/story_arc/', { results: ARC }], ['/issues/', partial]]),
  })
  const arc = await cv.getStoryArc(56676)
  // By cover date: Sidekicks #7 (05-01), Redemption #1 (06-01), then the 07-01 pair, then #3.
  expect(arc.issues.map((i) => i.id)).toEqual([312721, 306000, 308492, 305000, 309601])
})

test('getStoryArc keeps each issue id, title and link', async () => {
  const cv = createComicVine({ apiKey: 'k', now: () => 0, fetchImpl: mockFetch(arcRoutes) })
  const arc = await cv.getStoryArc(56676)
  expect(arc.issues.find((i) => i.id === 306000)).toMatchObject({
    id: 306000, name: 'Redemption, Part One', siteUrl: 'https://cv/part-one',
  })
})

// One request for the whole arc, not one per issue: an 86-issue crossover would otherwise
// take 86 seconds against Comic Vine's one-call-per-second throttle.
test('getStoryArc looks up every issue detail in one batched request', async () => {
  const urls: string[] = []
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: async (url: string) => {
      urls.push(url)
      for (const [needle, body] of arcRoutes) if (url.includes(needle)) return { ok: true, json: async () => body }
      throw new Error(`unexpected url ${url}`)
    },
  })
  await cv.getStoryArc(56676)
  const issueCalls = urls.filter((u) => u.includes('/issues/'))
  expect(issueCalls).toHaveLength(1)
  expect(new URL(issueCalls[0]).searchParams.get('filter'))
    .toBe('id:308492|306000|312721|309601|305000')
})

// Comic Vine caps a list response at 100 however many ids the filter names.
test('getStoryArc splits an arc of more than a hundred issues across requests', async () => {
  const many = Array.from({ length: 150 }, (_, n) => ({ id: 1000 + n, name: null, site_detail_url: `https://cv/${n}` }))
  const urls: string[] = []
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: async (url: string) => {
      urls.push(url)
      if (url.includes('/story_arc/')) return { ok: true, json: async () => ({ results: { id: 9, name: 'Big', issues: many } }) }
      const ids = new URL(url).searchParams.get('filter')!.replace('id:', '').split('|')
      return { ok: true, json: async () => ({
        results: ids.map((id) => ({ id: Number(id), issue_number: String(Number(id) - 999), store_date: '2015-01-07', volume: { id: 1, name: 'Big' } })),
        number_of_total_results: ids.length,
      }) }
    },
  })
  const arc = await cv.getStoryArc(9)
  const issueCalls = urls.filter((u) => u.includes('/issues/'))
  expect(issueCalls).toHaveLength(2)
  expect(new URL(issueCalls[0]).searchParams.get('filter')!.split('|')).toHaveLength(100)
  expect(new URL(issueCalls[1]).searchParams.get('filter')!.split('|')).toHaveLength(50)
  expect(arc.issues).toHaveLength(150)
})

// The detail lookup is an enrichment. Losing it costs the labels and the exact order, but
// an arc page that renders in id order beats an arc page that errors.
test('getStoryArc still returns the arc in id order when the issue lookup fails', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: async (url: string) => {
      if (url.includes('/story_arc/')) return { ok: true, json: async () => ({ results: ARC }) }
      return { ok: false, status: 500, json: async () => ({}) }
    },
  })
  const arc = await cv.getStoryArc(56676)
  expect(arc.issues.map((i) => i.id)).toEqual([305000, 306000, 308492, 309601, 312721])
})

test('getStoryArc addresses the arc by its 4045 prefix and skips the description', async () => {
  const urls: string[] = []
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: async (url: string) => {
      urls.push(url)
      for (const [needle, body] of arcRoutes) if (url.includes(needle)) return { ok: true, json: async () => body }
      throw new Error(`unexpected url ${url}`)
    },
  })
  await cv.getStoryArc(56676)
  expect(urls[0]).toContain('/story_arc/4045-56676/')
  expect(new URL(urls[0]).searchParams.get('field_list')).not.toContain('description')
})

// No issues means nothing to look up, so it must not fire an /issues/ call with an empty filter.
test('an arc with no issues listed is still an arc', async () => {
  const urls: string[] = []
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: async (url: string) => {
      urls.push(url)
      return { ok: true, json: async () => ({ results: { id: 1, name: 'Lonely Arc' } }) }
    },
  })
  const arc = await cv.getStoryArc(1)
  expect(arc.name).toBe('Lonely Arc')
  expect(arc.issues).toEqual([])
  expect(urls.filter((u) => u.includes('/issues/'))).toHaveLength(0)
})


test('applying an issue stores the Comic Vine id alongside each story arc tag', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-arcid-'))
  mkdirSync(join(dir, 'Batman'), { recursive: true })
  await makeCbz(join(dir, 'Batman'), ['p1.png'], '001.cbz')

  const mockFetchImpl = mockFetch([
    ['/issue/', { results: {
      // The route posts issueId 42, and a real response echoes that id back. applyIssueToBook
      // reads it to tell a record from an empty result, so a stand-in response has to carry it.
      id: 42,
      name: 'Court', issue_number: '1', cover_date: '2011-11-01', description: null,
      volume: { name: 'Batman', id: 7890 }, person_credits: [],
      story_arc_credits: [{ id: 42125, name: 'Court of Owls' }],
    } }],
    ['/volume/', { results: { name: 'Batman', publisher: { name: 'DC' }, description: null } }],
  ])

  const app = Fastify()
  const db = openDb(':memory:')
  app.decorate('db', db)
  app.decorate('config', { comicsDir: dir, thumbsDir: dir } as Config)
  setComicVineKey(db, 'test-key')
  const origFetch = globalThis.fetch
  globalThis.fetch = mockFetchImpl as unknown as typeof fetch

  await app.register(comicvineRoutes)
  const edition = upsertEdition(db, { name: 'Batman', folder: 'Batman' })
  const book = insertBook(db, { editionId: edition.id, filePath: 'Batman/001.cbz', pageCount: 1, fileSize: 100 })!

  try {
    await app.inject({ method: 'POST', url: `/api/books/${book.id}/comicvine`, payload: { issueId: 42 } })
    expect(getBookTags(db, book.id)).toContainEqual({ kind: 'story_arc', value: 'Court of Owls', extId: 42125 })
  } finally {
    globalThis.fetch = origFetch
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('getVolume reads the start year the volume record carries', async () => {
  const impl = async () => ({
    ok: true,
    json: async () => ({ results: { name: 'The Amazing Spider-Man', start_year: '2025', publisher: { name: 'Marvel' } } }),
  })
  const cv = createComicVine({ apiKey: 'k', fetchImpl: impl as never, now: () => 0 })
  const volume = await cv.getVolume(163325)
  expect(volume).toMatchObject({ name: 'The Amazing Spider-Man', publisher: 'Marvel', startYear: 2025 })
})

test('a volume with no start year has no year rather than NaN', async () => {
  const impl = async () => ({ ok: true, json: async () => ({ results: { name: 'Untitled' } }) })
  const cv = createComicVine({ apiKey: 'k', fetchImpl: impl as never, now: () => 0 })
  expect((await cv.getVolume(1)).startYear).toBeUndefined()
})

// Marvel keeps legacy numbering across relaunches, so Venom (2025) runs #250-261 rather
// than #1-12. The issue list has to come from Comic Vine; it cannot be inferred as 1..N.
test('listVolumeIssues returns the volume issues in issue-number order', async () => {
  const urls: string[] = []
  const impl = async (url: string) => {
    urls.push(url)
    return {
      ok: true,
      json: async () => ({
        number_of_total_results: 3,
        results: [
          { id: 3, issue_number: '251', name: null, cover_date: '2026-01-01', site_detail_url: 'https://cv/251' },
          { id: 1, issue_number: '250', name: 'Naked and Afraid', cover_date: '2025-12-01', site_detail_url: 'https://cv/250' },
          { id: 2, issue_number: '252', name: null, cover_date: '2026-02-01', site_detail_url: 'https://cv/252' },
        ],
      }),
    }
  }
  const cv = createComicVine({ apiKey: 'k', fetchImpl: impl as never, now: () => 0 })

  const issues = await cv.listVolumeIssues(167333)

  expect(issues.map((i) => i.number)).toEqual(['250', '251', '252'])
  expect(issues[0]).toMatchObject({ id: 1, number: '250', name: 'Naked and Afraid', siteUrl: 'https://cv/250' })
  expect(urls[0]).toContain('filter=volume%3A167333')
})

// #10 must not sort between #1 and #2, and a half-issue keeps its place.
test('listVolumeIssues sorts issue numbers numerically, not as text', async () => {
  const impl = async () => ({
    ok: true,
    json: async () => ({
      number_of_total_results: 4,
      results: ['10', '2', '1', '1.5'].map((n, i) => ({ id: i + 1, issue_number: n })),
    }),
  })
  const cv = createComicVine({ apiKey: 'k', fetchImpl: impl as never, now: () => 0 })
  expect((await cv.listVolumeIssues(1)).map((i) => i.number)).toEqual(['1', '1.5', '2', '10'])
})

// Comic Vine caps a list response at 100. The Amazing Spider-Man (1963) has 651 issues,
// so a volume that long must not silently arrive truncated to its first page.
test('listVolumeIssues pages until every issue has been read', async () => {
  const offsets: string[] = []
  const impl = async (url: string) => {
    const offset = new URL(url).searchParams.get('offset') ?? '0'
    offsets.push(offset)
    const start = Number(offset)
    return {
      ok: true,
      json: async () => ({
        number_of_total_results: 250,
        results: Array.from({ length: Math.min(100, 250 - start) }, (_, i) => ({
          id: start + i + 1,
          issue_number: String(start + i + 1),
        })),
      }),
    }
  }
  const cv = createComicVine({ apiKey: 'k', fetchImpl: impl as never, now: () => 0 })

  const issues = await cv.listVolumeIssues(2127)

  expect(issues).toHaveLength(250)
  expect(offsets).toEqual(['0', '100', '200'])
})

test('searchVolumes maps the fields a candidate row renders', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([
      ['/search/', { results: [{
        id: 86113,
        name: 'Mighty Thor',
        start_year: '2016',
        publisher: { name: 'Marvel' },
        count_of_issues: 30,
        deck: 'Jane Foster lifts the hammer.',
        image: { thumb_url: 't.jpg', small_url: 's.jpg' },
        site_detail_url: 'https://comicvine.gamespot.com/mighty-thor/4050-86113/',
      }] }],
    ]),
  })

  const volumes = await cv.searchVolumes('mighty thor')

  expect(volumes[0]).toEqual({
    id: 86113,
    name: 'Mighty Thor',
    startYear: 2016,
    publisher: 'Marvel',
    issueCount: 30,
    deck: 'Jane Foster lifts the hammer.',
    thumbnail: 't.jpg',
    siteUrl: 'https://comicvine.gamespot.com/mighty-thor/4050-86113/',
  })
})

test('searchVolumes asks only for the volume resource and the fields a row renders', async () => {
  let seen = ''
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: async (url: string) => {
      seen = url
      return { ok: true, json: async () => ({ results: [] }) }
    },
  })

  await cv.searchVolumes('mighty thor')

  const params = new URL(seen).searchParams
  expect(params.get('resources')).toBe('volume')
  // Enough to filter. Comic Vine lists every licensed reprint line under one name, and
  // nine of the ten it offered for "Batman" were foreign editions - so a list cut to ten
  // before the publisher filter leaves one row and hides the runs worth finding.
  expect(params.get('limit')).toBe('50')
  expect(params.get('field_list')).toBe(
    'id,name,start_year,publisher,count_of_issues,deck,image,site_detail_url,first_issue,description'
  )
})

test('searchVolumes marks a reprint and carries none of the prose it read that from', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([['/search/', { results: [
      { id: 167667, name: 'Eddie Brock: Carnage', first_issue: { id: 1, name: 'Volume 1: Killing Me' }, description: '' },
      { id: 120139, name: 'True Believers: Absolute Carnage: Carnage', description: '<p>Value priced reprint of Amazing Spider-Man #361.</p>' },
      { id: 154836, name: 'Carnage', first_issue: { id: 2, name: null }, description: '<p>Ongoing series.</p><h4>Collected Editions</h4>' },
    ] }]]),
  })

  const volumes = await cv.searchVolumes('carnage')

  expect(volumes.map((v) => v.reprint)).toEqual([true, true, undefined])
  for (const v of volumes) expect(Object.keys(v)).not.toContain('description')
})

test('a volume search result with no start year has no year rather than NaN', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([['/search/', { results: [{ id: 1, name: 'Thor' }] }]]),
  })

  const volumes = await cv.searchVolumes('thor')

  expect(volumes[0]!.startYear).toBeUndefined()
})

test('searchVolumes drops a result with no id, which could not be linked to', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([['/search/', { results: [
      { name: 'Nameless' },
      { id: 7, name: 'Thor' },
    ] }]]),
  })

  const volumes = await cv.searchVolumes('thor')

  expect(volumes.map((v) => v.id)).toEqual([7])
})

test('getVolume carries the link to the volume on Comic Vine', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([
      ['/volume/', { results: {
        name: 'Venom', start_year: '2025',
        site_detail_url: 'https://comicvine.gamespot.com/venom/4050-167333/',
      } }],
    ]),
  })

  const volume = await cv.getVolume(167333)

  expect(volume.siteUrl).toBe('https://comicvine.gamespot.com/venom/4050-167333/')
})

// --- releases ----------------------------------------------------------------

function onSaleRow(id: number, volumeId: number, volumeName: string, number: string) {
  return {
    id, issue_number: number, name: null,
    cover_date: '2026-11-01', store_date: '2026-09-09',
    image: { small_url: `cover-${id}.jpg`, thumb_url: `thumb-${id}.jpg` },
    site_detail_url: `https://cv/${id}`,
    volume: { id: volumeId, name: volumeName },
  }
}

test('listIssuesOnSale maps the fields a release tile renders', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([['/issues/', {
      results: [onSaleRow(1192026, 176900, 'Black Cat', '14')],
      number_of_total_results: 1,
    }]]),
  })
  const [issue] = await cv.listIssuesOnSale('2026-09-09')
  expect(issue).toEqual({
    id: 1192026, number: '14', coverDate: '2026-11-01', storeDate: '2026-09-09',
    volumeId: 176900, volumeName: 'Black Cat',
    coverUrl: 'cover-1192026.jpg', siteUrl: 'https://cv/1192026',
  })
})

// The day is both ends of the filter: Comic Vine's store_date filter is a range.
test('listIssuesOnSale asks for one day and for the cover art', async () => {
  const urls: string[] = []
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: async (url: string) => {
      urls.push(url)
      return { ok: true, json: async () => ({ results: [], number_of_total_results: 0 }) }
    },
  })
  await cv.listIssuesOnSale('2026-09-09')
  const params = new URL(urls[0]).searchParams
  expect(params.get('filter')).toBe('store_date:2026-09-09|2026-09-09')
  // Covers are the point of the page, and they come back on this same call.
  expect(params.get('field_list')).toContain('image')
})

// A real Wednesday is 116 issues and the page cap is 100.
test('listIssuesOnSale pages a day that does not fit in one response', async () => {
  const rows = Array.from({ length: 116 }, (_, n) => onSaleRow(1000 + n, 50, 'Big', String(n + 1)))
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: async (url: string) => {
      const offset = Number(new URL(url).searchParams.get('offset') ?? 0)
      return { ok: true, json: async () => ({
        results: rows.slice(offset, offset + 100), number_of_total_results: 116,
      }) }
    },
  })
  expect(await cv.listIssuesOnSale('2026-09-09')).toHaveLength(116)
})

test('getVolumePublishers maps each volume to its publisher', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([['/volumes/', { results: [
      { id: 91078, publisher: { name: 'DC Comics' } },
      { id: 167333, publisher: { name: 'Marvel' } },
    ] }]]),
  })
  const pubs = await cv.getVolumePublishers([91078, 167333])
  expect(pubs.get(91078)).toBe('DC Comics')
  expect(pubs.get(167333)).toBe('Marvel')
})

// A volume in the map with no publisher is different from a volume not in the map:
// the first was asked about and had none, the second was never asked.
test('getVolumePublishers keeps a volume Comic Vine credits to nobody', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([['/volumes/', { results: [{ id: 42 }] }]]),
  })
  const pubs = await cv.getVolumePublishers([42])
  expect(pubs.has(42)).toBe(true)
  expect(pubs.get(42)).toBeUndefined()
})

test('getVolumePublishers batches a hundred ids per request', async () => {
  const urls: string[] = []
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: async (url: string) => {
      urls.push(url)
      const ids = new URL(url).searchParams.get('filter')!.replace('id:', '').split('|')
      return { ok: true, json: async () => ({
        results: ids.map((id) => ({ id: Number(id), publisher: { name: 'Marvel' } })),
      }) }
    },
  })
  const pubs = await cv.getVolumePublishers(Array.from({ length: 150 }, (_, n) => 1000 + n))
  expect(urls).toHaveLength(2)
  expect(new URL(urls[0]).searchParams.get('filter')!.split('|')).toHaveLength(100)
  expect(new URL(urls[1]).searchParams.get('filter')!.split('|')).toHaveLength(50)
  expect(pubs.size).toBe(150)
})

// --- Finding 4: Comic Vine answers a rate limit or a bad key with HTTP 200 and the
// failure in the body. `res.ok` alone sees nothing wrong, and listIssuesOnSale would
// read the absent `results` as a genuinely quiet Wednesday and return [].

test('a 200 carrying a Comic Vine error throws rather than reading as no results', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ status_code: 107, error: 'Rate Limit Exceeded', results: undefined }),
    }),
  })
  await expect(cv.listIssuesOnSale('2026-09-09')).rejects.toThrow(/107|Rate Limit/)
})

test('a bad key reported as a 200 throws too', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: async () => ({ ok: true, json: async () => ({ status_code: 100, error: 'Invalid API Key' }) }),
  })
  await expect(cv.getIssue(42)).rejects.toThrow(/Invalid API Key/)
})

test('status_code 1 is Comic Vine saying OK', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([['/issue/', { status_code: 1, results: { name: 'Year One', issue_number: '1' } }]]),
  })
  expect((await cv.getIssue(42)).title).toBe('Year One')
})

// The field is what signals failure; its absence is not a failure signal. Comic Vine
// always sends it, but a fixture or a proxy need not, and treating a missing one as an
// error would break every caller at once.
test('a response with no status_code at all is taken as success', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([['/issue/', { results: { name: 'Year One', issue_number: '1' } }]]),
  })
  expect((await cv.getIssue(42)).title).toBe('Year One')
})

// getVolumePublishers is built on byIds, which swallows a failed chunk - so an API-level
// error must still be visible to the route as a short map rather than as a full answer.
test('an API-level error on a volume chunk leaves that chunk out of the map', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: async () => ({ ok: true, json: async () => ({ status_code: 107, error: 'Rate Limit Exceeded' }) }),
  })
  expect((await cv.getVolumePublishers([1, 2, 3])).size).toBe(0)
})

// The load-bearing test of this change. A client that captures its key at construction -
// which is what all three route plugins do, once, at boot - passes every other test in
// this file and fails only this one.
test('a key getter is re-read on every request, so a key set later is used', async () => {
  let key = ''
  const cv = createComicVine({
    apiKey: () => key,
    now: () => 0,
    fetchImpl: mockFetch([['/issue/', { results: { name: 'Year One', issue_number: '1' } }]]),
  })

  await expect(cv.getIssue(42)).rejects.toThrow(/not configured/)

  key = 'set-later'
  await expect(cv.getIssue(42)).resolves.toMatchObject({ title: 'Year One' })
})

test('the key the getter returns is the key that is sent', async () => {
  let key = 'first'
  const urls: string[] = []
  const cv = createComicVine({
    apiKey: () => key,
    now: () => 0,
    fetchImpl: async (url: string) => {
      urls.push(String(url))
      return { ok: true, json: async () => ({ results: {} }) }
    },
  })

  await cv.getIssue(1)
  key = 'second'
  await cv.getIssue(1)

  expect(urls[0]).toContain('api_key=first')
  expect(urls[1]).toContain('api_key=second')
})

// Every existing caller and test passes a literal. Widening the option must not cost them.
test('a plain string key still works', async () => {
  const cv = createComicVine({
    apiKey: 'k',
    now: () => 0,
    fetchImpl: mockFetch([['/issue/', { results: { name: 'Year One' } }]]),
  })
  await expect(cv.getIssue(42)).resolves.toMatchObject({ title: 'Year One' })
})

test('verifyKey resolves when Comic Vine accepts the key', async () => {
  const cv = createComicVine({
    apiKey: 'good-key',
    now: () => 0,
    fetchImpl: mockFetch([['/issues/', { status_code: 1, results: [{ id: 1 }] }]]),
  })
  await expect(cv.verifyKey()).resolves.toBeUndefined()
})

// Comic Vine reports a bad key as HTTP 200 with status_code 100 in the body, so the only
// thing that distinguishes it from a good key is the check `get` already makes.
test('verifyKey throws with Comic Vine reason when the key is rejected', async () => {
  const cv = createComicVine({
    apiKey: 'bad-key',
    now: () => 0,
    fetchImpl: mockFetch([['/issues/', { status_code: 100, error: 'Invalid API Key' }]]),
  })
  await expect(cv.verifyKey()).rejects.toThrow(/Invalid API Key/)
})

// One row, one field. Verification must not cost a page of issues.
test('verifyKey asks for as little as Comic Vine will return', async () => {
  const urls: string[] = []
  const cv = createComicVine({
    apiKey: 'k',
    now: () => 0,
    fetchImpl: async (url: string) => {
      urls.push(String(url))
      return { ok: true, json: async () => ({ status_code: 1, results: [] }) }
    },
  })
  await cv.verifyKey()
  expect(urls[0]).toContain('limit=1')
  expect(urls[0]).toContain('field_list=id')
})

test('verifyKey refuses an empty key without calling Comic Vine', async () => {
  let calls = 0
  const cv = createComicVine({
    apiKey: '',
    now: () => 0,
    fetchImpl: async () => { calls += 1; return { ok: true, json: async () => ({}) } },
  })
  await expect(cv.verifyKey()).rejects.toThrow(/not configured/)
  expect(calls).toBe(0)
})

test('a Comic Vine status_code surfaces on the error', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: mockFetch([['/issue/', { status_code: 101, error: 'Object Not Found' }]]),
  })
  await expect(cv.getIssue(1)).rejects.toMatchObject({ cvStatus: 101 })
})

test('an HTTP failure surfaces its status', async () => {
  const cv = createComicVine({
    apiKey: 'k', now: () => 0,
    fetchImpl: async () => ({ ok: false, status: 500 }) as never,
  })
  await expect(cv.getIssue(1)).rejects.toMatchObject({ httpStatus: 500 })
})
