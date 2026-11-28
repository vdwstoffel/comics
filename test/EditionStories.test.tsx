import { test, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import Edition from '../src/pages/Edition'
import { saleLabel } from '../src/lib/saleLabel'
import type { ApiStoryGroup } from '../src/api'

const EDITION = {
  id: 9, name: 'The Amazing Spider-Man (2025)', seriesName: 'Amazing Spider-Man', summary: null,
  comicvineId: 163325, cvName: 'The Amazing Spider-Man', cvStartYear: 2025,
}

// Issues #1-6 of the run, and #23, which Death Spiral holds. You own #1 and #2.
const ISSUES = {
  volumeId: 163325, owned: 2, total: 7, extras: [], fetchedAt: '2026-11-22T10:00:00Z',
  issues: [
    ...[1, 2, 3, 4, 5, 6].map((n) => ({ id: n, number: String(n), owned: n <= 2, ...(n <= 2 ? { bookId: 100 + n } : {}) })),
    { id: 23, number: '23', owned: false },
  ],
}

const BOOKS = [1, 2].map((n) => ({ id: 100 + n, number: String(n), title: null, pageCount: 20, comicinfoSynced: false, year: 2025 }))

const paperback = (workId: number, title: string, onSale: string, issues: Array<[number, string | null]>): ApiStoryGroup => ({
  key: `prh:${workId}`, title, onSale, blurb: `${title}, the blurb.`, url: `https://www.penguinrandomhouse.com/books/${workId}/`,
  coverUrl: `https://images.penguinrandomhouse.com/cover/97813029600${workId}`,
  issues: issues.map(([id, part]) => ({ id, part })),
})

const STORIES: ApiStoryGroup[] = [
  paperback(2, 'Amazing Spider-Man Vol. 2: Broken', '2027-02-02', [[1, 'B-E stories'], [3, null], [5, null]]),
  paperback(1, 'Amazing Spider-Man Vol. 1: Resolute', '2026-03-03', [[1, 'A story'], [2, null], [4, null]]),
  {
    ...paperback(3, 'Amazing Spider-Man/Venom: Death Spiral', '2026-11-24', [[23, null]]),
    readingOrder: [
      { id: 23, number: '23', volumeName: 'The Amazing Spider-Man', owned: false },
      { id: 9255, number: '255', volumeName: 'Venom', owned: false },
      { id: 9256, number: '256', volumeName: 'Venom', owned: false },
    ],
  },
]

let storyUrls: string[]
let getAllBodies: unknown[]

function mockFetch(
  groups: ApiStoryGroup[],
  { checking = false, books = BOOKS, issues = ISSUES }: { checking?: boolean; books?: unknown[]; issues?: typeof ISSUES } = {},
) {
  storyUrls = []
  getAllBodies = []
  globalThis.fetch = vi.fn(async (url: string, opts?: RequestInit) => {
    const u = String(url)
    if (u.includes('/api/downloads')) return { ok: true, json: async () => ({ active: [], queue: [], history: [] }) }
    if (u.includes('/issues/download-all')) {
      getAllBodies.push(opts?.body ? JSON.parse(String(opts.body)) : null)
      return { ok: true, json: async () => ({ queued: 2 }) }
    }
    if (u.includes('/stories')) {
      storyUrls.push(u)
      return { ok: true, json: async () => ({ checking, checkedAt: '2026-11-22T10:00:00Z', groups }) }
    }
    if (u.includes('/issues')) return { ok: true, json: async () => issues }
    if (u.includes('/api/editions?') || u.endsWith('/api/editions')) return { ok: true, json: async () => ({ editions: [] }) }
    return { ok: true, json: async () => ({ edition: EDITION, books }) }
  }) as unknown as typeof fetch
}

function renderGrid(path = '/edition/9?view=grid') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path="/edition/:id" element={<Edition />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => mockFetch(STORIES))
afterEach(() => cleanup())

const section = (name: string | RegExp) => screen.getByRole('region', { name })

/** A book's issue covers wait behind More; open them to look at them. */
function openBook(book: HTMLElement): HTMLElement {
  fireEvent.click(within(book).getByRole('button', { name: 'More' }))
  return book
}

test('the covers are grouped under the paperbacks, in run order, and what no story holds comes last', async () => {
  renderGrid()
  await screen.findByRole('region', { name: /Vol\. 1: Resolute/ })
  const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
  expect(headings).toEqual([
    'Amazing Spider-Man Vol. 1: Resolute', 'Amazing Spider-Man Vol. 2: Broken', 'Amazing Spider-Man/Venom: Death Spiral', 'Not in a collection yet',
  ])
  const vol1 = section(/Vol\. 1: Resolute/)
  expect(within(vol1).getByRole('link', { name: 'Amazing Spider-Man Vol. 1: Resolute' }))
    .toHaveAttribute('href', 'https://www.penguinrandomhouse.com/books/1/')
  expect(within(vol1).getByText('Mar 2026')).toBeInTheDocument()
  expect(within(vol1).getByText('Amazing Spider-Man Vol. 1: Resolute, the blurb.')).toBeInTheDocument()
  expect(within(openBook(section('Not in a collection yet'))).getAllByText(/^#\d+$/).map((n) => n.textContent)).toEqual(['#6'])
})

test('an issue split between two books is in both, each saying which part', async () => {
  renderGrid()
  const vol1 = openBook(await screen.findByRole('region', { name: /Vol\. 1: Resolute/ }))
  expect(within(vol1).getByText('A story')).toBeInTheDocument()
  expect(within(openBook(section(/Vol\. 2: Broken/))).getByText('B-E stories')).toBeInTheDocument()
})

test('a crossover\'s own book shows the other series\' issues at full size, in reading order', async () => {
  renderGrid()
  const book = openBook(await screen.findByRole('region', { name: 'Amazing Spider-Man/Venom: Death Spiral' }))
  const titles = within(book).getAllByText(/^(#23|Venom #25[56])$/).map((n) => n.textContent)
  expect(titles).toEqual(['#23', 'Venom #255', 'Venom #256'])
  // Nothing folded away: every issue the book prints is a tile of its own.
  expect(within(book).queryByRole('button', { name: /part/ })).toBeNull()
  // ...and no story arc is named anywhere on the page.
  expect(screen.queryByText(/Story arc|Crossover/)).toBeNull()
})

test('with no stories the grid is the plain run it always was', async () => {
  mockFetch([])
  renderGrid()
  await screen.findByText('#6')
  expect(screen.queryByRole('heading', { level: 2 })).toBeNull()
})

test('Refresh looks the paperbacks up again too', async () => {
  renderGrid()
  fireEvent.click(await screen.findByRole('button', { name: 'Refresh' }))
  await waitFor(() => expect(storyUrls.some((u) => u.endsWith('/stories?refresh=1'))).toBe(true))
})

test('a book shows its own cover beside its name', async () => {
  renderGrid()
  const vol1 = await screen.findByRole('region', { name: /Vol\. 1: Resolute/ })
  expect(vol1.querySelector('img.story-group__cover')).toHaveAttribute('src', 'https://images.penguinrandomhouse.com/cover/978130296001')
})

test('each book says how much of it you have read, and the one you are in says so', async () => {
  // #1 and #2 are read; #3 is the next issue of the run you have not read.
  const read = BOOKS.map((b) => ({ ...b, readState: 'read' }))
  mockFetch(STORIES, { books: read })
  renderGrid()
  const vol1 = await screen.findByRole('region', { name: /Vol\. 1: Resolute/ })
  expect(within(vol1).getByText('2 of 3 read')).toBeInTheDocument()
  const vol2 = section(/Vol\. 2: Broken/)
  expect(within(vol2).getByText('1 of 3 read')).toBeInTheDocument()
  // #3 is in Broken, so that is where you are - not Resolute, which #1 opens too.
  expect(within(vol2).getByText("You're here")).toBeInTheDocument()
  expect(within(vol1).queryByText("You're here")).toBeNull()
})

test('every book keeps its issues out of the way until More, read or not', async () => {
  renderGrid()
  const vol1 = await screen.findByRole('region', { name: /Vol\. 1: Resolute/ })
  expect(within(vol1).getByText('0 of 3 read')).toBeInTheDocument()
  // The book is all there: its cover and its blurb.
  expect(vol1.querySelector('img.story-group__cover')).not.toBeNull()
  expect(within(vol1).getByText('Amazing Spider-Man Vol. 1: Resolute, the blurb.')).toBeInTheDocument()
  // Only its issues are put away - and More, the one control, brings them out.
  expect(within(vol1).queryAllByText('#2')).toHaveLength(0)
  fireEvent.click(within(vol1).getByRole('button', { name: 'More' }))
  expect((await within(vol1).findAllByText('#2')).length).toBeGreaterThan(0)
  fireEvent.click(within(vol1).getByRole('button', { name: 'Less' }))
  await waitFor(() => expect(within(vol1).queryAllByText('#2')).toHaveLength(0))
})

test('a book you have read all of is put away the same way', async () => {
  const read = BOOKS.map((b) => ({ ...b, readState: 'read' }))
  mockFetch([paperback(1, 'Amazing Spider-Man Vol. 1: Resolute', '2026-03-03', [[1, null], [2, null]])], { books: read })
  renderGrid()
  const vol1 = await screen.findByRole('region', { name: /Vol\. 1: Resolute/ })
  expect(within(vol1).getByText('All read')).toBeInTheDocument()
  expect(within(vol1).queryAllByText('#1')).toHaveLength(0)
  fireEvent.click(within(vol1).getByRole('button', { name: 'More' }))
  expect((await within(vol1).findAllByText('#1')).length).toBeGreaterThan(0)
})

test('while the paperbacks are still being looked up, the plain grid says so', async () => {
  mockFetch([], { checking: true })
  renderGrid()
  expect(await screen.findByText(/Looking up the paperbacks/)).toBeInTheDocument()
  expect(screen.getByText('#6')).toBeInTheDocument()
})

test('the carousel names the book an issue is collected in', async () => {
  renderGrid('/edition/9?view=carousel&issue=cv-3')
  const identity = await screen.findByTestId('issue-identity')
  await waitFor(() => expect(within(identity).getByText(/Collected in/)).toBeInTheDocument())
})

test('a date is a month and year, and one still to come says when it is out', () => {
  expect(saleLabel('2026-03-03', '2026-11-22')).toBe('Mar 2026')
  expect(saleLabel('2027-02-02', '2026-11-22')).toBe('Out Feb 2027')
})

test('a book with gaps the index can fill offers to get them, and asks for its own only', async () => {
  // #3 and #5 are Broken's and #4 is Resolute's, and the index has each; #23 it does not.
  const match = (n: number) => ({ indexId: 70 + n, title: `Amazing Spider-Man #${n} (2025)` })
  const issues = {
    ...ISSUES,
    issues: ISSUES.issues.map((i) => ([3, 4, 5].includes(i.id) ? { ...i, match: match(i.id) } : { ...i, match: null })),
  }
  mockFetch(STORIES, { issues })
  renderGrid()
  const vol2 = await screen.findByRole('region', { name: /Vol\. 2: Broken/ })
  expect(within(section(/Vol\. 1: Resolute/)).getByRole('button', { name: '↓ Get 1 missing' })).toBeInTheDocument()
  expect(within(section('Amazing Spider-Man/Venom: Death Spiral')).queryByRole('button', { name: /Get/ })).toBeNull()

  fireEvent.click(within(vol2).getByRole('button', { name: '↓ Get 2 missing' }))
  await waitFor(() => expect(getAllBodies).toEqual([{ issueIds: [3, 5] }]))
})

test('above the carousel, the run says which story you are in', async () => {
  const read = BOOKS.map((b) => ({ ...b, readState: 'read' }))
  const stories = STORIES.map((g) => (g.key === 'prh:2' ? { ...g, short: 'Vol. 2: Broken', toCome: 4 } : g))
  mockFetch(stories, { books: read })
  renderGrid('/edition/9?view=carousel')
  expect(await screen.findByText("You're in Vol. 2: Broken · 1 of 3 read · 4 not out yet")).toBeInTheDocument()
})

test('the carousel keeps a story\'s blurb folded until it is asked for', async () => {
  renderGrid('/edition/9?view=carousel&issue=cv-3')
  const identity = await screen.findByTestId('issue-identity')
  const about = await within(identity).findByRole('button', { name: 'About this story' })
  expect(within(identity).queryByText('Amazing Spider-Man Vol. 2: Broken, the blurb.')).toBeNull()
  fireEvent.click(about)
  expect(within(identity).getByText('Amazing Spider-Man Vol. 2: Broken, the blurb.')).toBeInTheDocument()
})
