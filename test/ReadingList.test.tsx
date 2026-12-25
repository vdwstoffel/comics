import { test, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import ReadingList from '../src/pages/ReadingList'
import { phaseIssues, runOf, seriesIn, seriesStatus, tally } from '../src/lib/readingList'
import type { ApiListIssue, ApiListPhase } from '../src/api'

// The list as the page receives it: whole, every tie-in marked, every phase as sections. Core reads Avengers #1, #2, #3, #4; Full puts Mighty Avengers #1 after #1, a
// phase of nothing but a tie-in before #3, and a Journal between #3 and #4 - the finale,
// which the guide splits into two sections. You have read #1 and hold #2, so #2 is next.
const one = (issues: unknown[]) => [{ name: null, note: null, issues }]
const LIST = {
  list: {
    id: 7, slug: 'test-list', name: 'Test List', universe: 'Marvel', years: '2013',
    description: 'A story across two series.', cover: null,
  },
  length: 'core',
  hasExtras: true,
  next: { core: 102, full: 901 },
  phases: [
    {
      name: 'One', note: 'Where it starts.', sections: one([
        { id: 101, number: '1', volumeName: 'Avengers', owned: true, bookId: 11, readState: 'read', percent: 100, extra: false },
        { id: 901, number: '1', volumeName: 'Mighty Avengers', owned: false, match: null, extra: true },
        { id: 102, number: '2', volumeName: 'Avengers', owned: true, bookId: 12, readState: 'unread', percent: 0, extra: false },
      ]),
    },
    {
      name: 'Tie-ins only', note: null, sections: one([
        { id: 902, number: '1', volumeName: 'Infinity: The Hunt', coverDate: '2013-12-01', owned: false,
          match: { indexId: 5, title: 'Infinity: The Hunt #1 (2013)' }, extra: true },
      ]),
    },
    {
      name: 'Two', note: 'The finale.', sections: [
        { name: 'Last Days', note: 'The end begins.', issues: [
          { id: 103, number: '3', volumeName: 'Avengers', owned: false, match: null, extra: false },
          { id: 903, number: '1', volumeName: 'Secret Wars Journal', owned: false, match: null, extra: true },
        ] },
        { name: 'Battleworld', note: null, issues: [
          { id: 104, number: '4', volumeName: 'Avengers', owned: false, match: null, extra: false },
        ] },
      ],
    },
  ],
}

let sent: Array<{ method: string; url: string; body: unknown }> = []

type Served = Omit<typeof LIST, 'next'> & { next: { core: number | null; full: number | null } }

/** The list as served, and whether you follow it - the length only counts while you do. */
function stub(served: Served = LIST, following = false) {
  sent = []
  globalThis.fetch = vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const u = String(url)
    if (init?.method && init.method !== 'GET') {
      sent.push({ method: init.method, url: u, body: init.body ? JSON.parse(init.body) : undefined })
      return { ok: true, json: async () => ({ queued: true }) }
    }
    if (u.includes('/api/downloads')) return { ok: true, json: async () => ({ active: [], queue: [], history: [] }) }
    // The rail beside every library page; not what these tests are about.
    if (u.includes('/api/universes')) return { ok: true, json: async () => ({ universes: [] }) }
    if (u.includes('/api/editions')) return { ok: true, json: async () => ({ editions: [] }) }
    if (u.includes('/api/read-states')) return { ok: true, json: async () => ({ readStates: [] }) }
    if (u.endsWith('/api/arcs')) return { ok: true, json: async () => ({ arcs: [] }) }
    if (u.endsWith('/api/lists')) return { ok: true, json: async () => ({ lists: [] }) }
    if (u.endsWith('/api/follows')) {
      const follows = following ? [{ kind: 'list', refId: 7, name: 'Test List', state: 'dormant' }] : []
      return { ok: true, json: async () => ({ follows }) }
    }
    return { ok: true, json: async () => served }
  }) as unknown as typeof fetch
}

/** The list with one entry changed, everything else as served. */
function withIssue(id: number, change: object): Served {
  const copy = structuredClone(LIST) as unknown as { phases: ApiListPhase[] }
  for (const phase of copy.phases) {
    for (const section of phase.sections) {
      section.issues = section.issues.map((i) => (i.id === id ? { ...i, ...change } : i))
    }
  }
  return copy as unknown as Served
}

beforeEach(() => stub())

function draw() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/lists/test-list']}>
        <Routes><Route path="/lists/:slug" element={<ReadingList />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const bar = (name: string | RegExp) => screen.getByRole('button', { name })

test('every issue is drawn: the story as covers, the tie-ins between them folded', async () => {
  draw()
  expect(await screen.findByText('Avengers #1')).toBeInTheDocument()
  expect(screen.getByText('Avengers #2')).toBeInTheDocument()
  const fold = bar('1 tie-in: Mighty Avengers')
  expect(fold).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByText('Mighty Avengers #1')).not.toBeInTheDocument()
  // A phase of nothing but tie-ins is part of the page, whatever you follow in.
  expect(bar(/^Tie-ins only/)).toBeInTheDocument()
  expect(screen.queryByRole('group', { name: 'Length' })).not.toBeInTheDocument()
})

// Over the run, not in it: the fold's own tile keeps its place, so nothing after it moves.
test('a fold opens over the run, and folds again', async () => {
  draw()
  const fold = await screen.findByRole('button', { name: '1 tie-in: Mighty Avengers' })
  fireEvent.click(fold)
  expect(await screen.findByText('Mighty Avengers #1')).toBeInTheDocument()
  expect(fold).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByText('Mighty Avengers #1').closest('.list-fold__panel')).not.toBeNull()
  fireEvent.click(bar('1 tie-in'))
  expect(screen.queryByText('Mighty Avengers #1')).not.toBeInTheDocument()
  expect(fold).toHaveAttribute('aria-expanded', 'false')
})

test('an open fold closes on a press anywhere else, and on Escape', async () => {
  draw()
  fireEvent.click(await screen.findByRole('button', { name: '1 tie-in: Mighty Avengers' }))
  fireEvent.pointerDown(await screen.findByText('Mighty Avengers #1'))
  expect(screen.getByText('Mighty Avengers #1')).toBeInTheDocument()
  fireEvent.pointerDown(document.body)
  await waitFor(() => expect(screen.queryByText('Mighty Avengers #1')).not.toBeInTheDocument())

  fireEvent.click(bar('1 tie-in: Mighty Avengers'))
  fireEvent.keyDown(await screen.findByText('Mighty Avengers #1'), { key: 'Escape' })
  await waitFor(() => expect(screen.queryByText('Mighty Avengers #1')).not.toBeInTheDocument())
  expect(bar('1 tie-in: Mighty Avengers')).toHaveFocus()
})

// The dialog is portalled to the body, outside the panel by the DOM - but it is a tile's
// in the panel, and closing the panel would take it away mid-search.
test("a press in a tie-in's Find dialog leaves its fold open", async () => {
  draw()
  fireEvent.click(await screen.findByRole('button', { name: '1 tie-in: Mighty Avengers' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Find Mighty Avengers #1' }))
  const dialog = await waitFor(() => {
    const found = document.body.querySelector('.modal-panel')
    expect(found).not.toBeNull()
    return found as HTMLElement
  })
  fireEvent.pointerDown(dialog)
  fireEvent.keyDown(dialog, { key: 'Escape' })
  expect(document.body.querySelector('.list-fold__panel')).not.toBeNull()
  expect(document.body.querySelector('.modal-panel')).not.toBeNull()
})

// Each floats, so a second open one would lie over the first.
test('opening a fold closes the one that was open', async () => {
  draw()
  fireEvent.click(await screen.findByRole('button', { name: /^Two/ }))
  fireEvent.click(await screen.findByRole('button', { name: '1 tie-in: Mighty Avengers' }))
  expect(await screen.findByText('Mighty Avengers #1')).toBeInTheDocument()
  fireEvent.click(bar('1 tie-in: Secret Wars Journal'))
  expect(await screen.findByText('Secret Wars Journal #1')).toBeInTheDocument()
  expect(screen.queryByText('Mighty Avengers #1')).not.toBeInTheDocument()
})

// A fold you have read from stays whole; it says so instead.
test('a fold says how much of it you have read', async () => {
  stub(withIssue(901, { owned: true, bookId: 91, readState: 'read', percent: 100 }))
  draw()
  expect(await screen.findByRole('button', { name: '1 tie-in · all read: Mighty Avengers' })).toBeInTheDocument()
})

// A cover only for a comic you own, as everywhere: a cover is a spoiler for one you do not.
test("a fold's pile shows the covers you own and blanks for the rest", async () => {
  const { container } = draw()
  await screen.findByRole('button', { name: '1 tie-in: Mighty Avengers' })
  expect(container.querySelector('.list-fold img')).toBeNull()

  stub(withIssue(901, { owned: true, bookId: 91, readState: 'unread', percent: 0 }))
  const again = draw()
  await waitFor(() => expect(again.container.querySelector('.list-fold img'))
    .toHaveAttribute('src', '/api/books/91/thumbnail'))
})

test("the phase holding the next issue is open and says you're here; the rest are folded", async () => {
  draw()
  const one = await screen.findByRole('button', { name: /^One/ })
  expect(one).toHaveAttribute('aria-expanded', 'true')
  expect(within(one).getByText("You're here")).toBeInTheDocument()
  expect(screen.getByText('Where it starts.')).toBeInTheDocument()
  expect(bar(/^Two/)).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByText('Avengers #3')).not.toBeInTheDocument()
})

test('a folded phase opens when its bar is pressed, and folds again', async () => {
  draw()
  fireEvent.click(await screen.findByRole('button', { name: /^Two/ }))
  expect(await screen.findByText('Avengers #3')).toBeInTheDocument()
  fireEvent.click(bar(/^Two/))
  expect(screen.queryByText('Avengers #3')).not.toBeInTheDocument()
})

test('a bar says what its phase holds, and how much of the story in it you have read', async () => {
  draw()
  const one = await screen.findByRole('button', { name: /^One/ })
  expect(within(one).getByText('2 issues · 1 tie-in')).toBeInTheDocument()
  expect(within(one).getByText('1 read')).toBeInTheDocument()
})

// In Core a bar of nothing but tie-ins could never fill, so it counts them instead.
test('a phase of nothing but tie-ins counts its tie-ins', async () => {
  draw()
  const tieIns = await screen.findByRole('button', { name: /^Tie-ins only/ })
  expect(within(tieIns).getByText('1 tie-in')).toBeInTheDocument()
  expect(within(tieIns).getByText('0 read')).toBeInTheDocument()
})

test('not following, the page counts the story alone', async () => {
  stub({ ...LIST, length: 'core' })
  draw()
  expect(await screen.findByText('Marvel · 2013 · 2 of 4 in your library · 1 read')).toBeInTheDocument()
})

test('following in Full, the page counts the tie-ins too', async () => {
  stub({ ...LIST, length: 'full' }, true)
  draw()
  expect(await screen.findByText('Marvel · 2013 · 2 of 7 in your library · 1 read')).toBeInTheDocument()
})

test('Continue opens the next issue in the reader when you have it', async () => {
  draw()
  expect(await screen.findByRole('link', { name: 'Continue · Avengers #2' })).toHaveAttribute('href', '/read/12')
})

// In Full the next issue is the tie-in, which you do not have: there is nothing to open,
// and the fold holding it is open so the gap can be seen and filled.
test('following in Full with a tie-in next, its fold is open and Continue is not offered', async () => {
  stub({ ...LIST, length: 'full' }, true)
  draw()
  expect(await screen.findByText('Mighty Avengers #1')).toBeInTheDocument()
  expect(bar('1 tie-in')).toHaveAttribute('aria-expanded', 'true')
  expect(screen.queryByRole('link', { name: /^Continue/ })).not.toBeInTheDocument()
})

test('a gap in a fold is filled from the list', async () => {
  draw()
  fireEvent.click(await screen.findByRole('button', { name: /^Tie-ins only/ }))
  fireEvent.click(await screen.findByRole('button', { name: '1 tie-in: Infinity: The Hunt' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Get Infinity: The Hunt #1' }))
  await waitFor(() => expect(sent).toContainEqual({
    method: 'POST', url: '/api/lists/issues/902/download', body: undefined,
  }))
})

test('a list read to the end has no next issue and nothing open', async () => {
  stub({ ...LIST, next: { core: null, full: null } })
  draw()
  await screen.findByRole('heading', { name: 'Test List' })
  expect(screen.queryByText("You're here")).not.toBeInTheDocument()
  expect(bar(/^One/)).toHaveAttribute('aria-expanded', 'false')
})

test('a phase the guide splits heads each section, with its note, and folds inside it', async () => {
  draw()
  fireEvent.click(await screen.findByRole('button', { name: /^Two/ }))
  expect(await screen.findByRole('heading', { name: 'Last Days' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Battleworld' })).toBeInTheDocument()
  expect(screen.getByText('The end begins.')).toBeInTheDocument()
  expect(screen.getByText('Avengers #3')).toBeInTheDocument()
  expect(bar('1 tie-in: Secret Wars Journal')).toBeInTheDocument()
})

// A phase the guide does not split is one section with no name, and draws no heading.
test('an unsplit phase has no section heading', async () => {
  draw()
  await screen.findByRole('heading', { name: 'Test List' })
  expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['Test List'])
})

/* ── following, in a length ──────────────────────────────────────────────── */

test('Follow asks which length, and follows in the one you pick', async () => {
  draw()
  const follow = await screen.findByRole('button', { name: 'Follow' })
  await waitFor(() => expect(follow).toBeEnabled())
  fireEvent.click(follow)
  expect(bar('Core 4 issues')).toBeInTheDocument()
  fireEvent.click(bar('Full 7 issues'))
  await waitFor(() => expect(sent).toContainEqual({
    method: 'POST', url: '/api/follows', body: { kind: 'list', listId: 7, length: 'full' },
  }))
  expect(screen.queryByRole('button', { name: 'Core 4 issues' })).not.toBeInTheDocument()
})

test('following, the button says which length, and offers the other and a way out', async () => {
  stub(LIST, true)
  draw()
  fireEvent.click(await screen.findByRole('button', { name: 'Following core' }))
  fireEvent.click(bar('Switch to full 7 issues'))
  await waitFor(() => expect(sent).toContainEqual({
    method: 'POST', url: '/api/follows', body: { kind: 'list', listId: 7, length: 'full' },
  }))

  fireEvent.click(bar('Following core'))
  fireEvent.click(bar('Unfollow'))
  await waitFor(() => expect(sent).toContainEqual({ method: 'DELETE', url: '/api/follows/list/7', body: undefined }))
})

test('the menu closes on Escape', async () => {
  draw()
  const follow = await screen.findByRole('button', { name: 'Follow' })
  await waitFor(() => expect(follow).toBeEnabled())
  fireEvent.click(follow)
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('button', { name: 'Core 4 issues' })).not.toBeInTheDocument()
})

// One length, so nothing to choose: Follow is the plain button.
test('a list with no tie-ins is followed with one press', async () => {
  stub({ ...LIST, hasExtras: false })
  draw()
  const follow = await screen.findByRole('button', { name: 'Follow' })
  expect(follow).not.toHaveAttribute('aria-expanded')
  await waitFor(() => expect(follow).toBeEnabled())
  fireEvent.click(follow)
  await waitFor(() => expect(sent).toContainEqual({
    method: 'POST', url: '/api/follows', body: { kind: 'list', listId: 7, length: 'core' },
  }))
})

/* ── reading status ──────────────────────────────────────────────────────── */

test('Reading status lists each series, the story first, with how much of it you have read', async () => {
  draw()
  fireEvent.click(await screen.findByRole('button', { name: 'Reading status' }))
  const dialog = await screen.findByRole('dialog', { name: 'Reading status' })
  const rows = within(dialog).getAllByRole('listitem').map((li) => li.textContent)
  expect(rows).toEqual([
    'Avengers1 of 4 read',
    'Mighty Avengers0 of 1 read',
    'Infinity: The Hunt0 of 1 read',
    'Secret Wars Journal0 of 1 read',
  ])
  expect(within(dialog).getByRole('heading', { name: 'The story' })).toBeInTheDocument()
  expect(within(dialog).getByRole('heading', { name: 'Tie-ins' })).toBeInTheDocument()
  expect(within(dialog).getByText('Test List · 4 series')).toBeInTheDocument()
})

test('Reading status closes on its button, on Escape and on the backdrop', async () => {
  draw()
  const open = await screen.findByRole('button', { name: 'Reading status' })
  fireEvent.click(open)
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

  fireEvent.click(open)
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

  fireEvent.click(open)
  fireEvent.click(document.body.querySelector('.modal-backdrop')!)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

/* ── the helpers the page reads ──────────────────────────────────────────── */

const issue = (id: number, extra: boolean, volumeName = 'Avengers') =>
  ({ id, number: '1', volumeName, owned: false, extra }) as ApiListIssue

test('a run folds each stretch of tie-ins, before, between and after the story', () => {
  const parts = runOf([
    issue(1, true), issue(2, false), issue(3, true), issue(4, true), issue(5, false), issue(6, true),
  ])
  expect(parts.map((p) => (p.kind === 'issue' ? p.issue.id : p.issues.map((i) => i.id))))
    .toEqual([[1], 2, [3, 4], 5, [6]])
  expect(parts.filter((p) => p.kind === 'fold').map((p) => p.kind === 'fold' && p.key)).toEqual([1, 3, 6])
})

test("a fold's series are named once each, without the list's own name in front", () => {
  expect(seriesIn([
    issue(1, true, 'Queen in Black: Thor'),
    issue(2, true, 'Black Cat'),
    issue(3, true, 'Queen in Black: Thor'),
    issue(4, true, 'Queen in Blackout'),
  ], 'Queen in Black')).toEqual(['Thor', 'Black Cat', 'Queen in Blackout'])
})

test('tally counts what you hold and what you have read', () => {
  const issues = (LIST.phases as unknown as ApiListPhase[]).flatMap(phaseIssues)
  expect(tally(issues)).toEqual({ total: 7, owned: 2, read: 1 })
})

const entry = (id: number, extra: boolean, volumeName: string, volumeId: number, read = false) =>
  ({ id, number: String(id), volumeName, volumeId, extra, owned: read, ...(read ? { bookId: id, readState: 'read' } : {}) }) as ApiListIssue

test("series status counts each run whole, the story's runs first, in the order they come", () => {
  const { story, tieIns } = seriesStatus([
    entry(1, true, 'Queen in Black: Thor', 30),
    entry(2, false, 'Queen in Black', 10, true),
    entry(3, true, 'Queen in Black', 10),
    entry(4, false, 'Venom', 20),
    entry(5, true, 'Black Cat', 40, true),
    entry(6, true, 'Queen in Black: Thor', 30, true),
  ], 'Queen in Black')
  // A run holding a core issue is the story's, its tie-ins counted with it.
  expect(story.map((r) => [r.name, r.read, r.total])).toEqual([['Queen in Black', 1, 2], ['Venom', 0, 1]])
  expect(tieIns.map((r) => [r.name, r.read, r.total])).toEqual([['Thor', 1, 2], ['Black Cat', 1, 1]])
})

// Told apart by the year each run starts in, which only matters when the names collide.
test('two runs of one name are told apart by the year they start', () => {
  const avengers = (id: number, volumeId: number, coverDate: string) =>
    ({ ...entry(id, false, 'Avengers', volumeId), coverDate }) as ApiListIssue
  const { story } = seriesStatus([
    avengers(1, 100, '1998-02-01'), avengers(2, 200, '2013-01-01'), avengers(3, 100, '1997-11-01'),
  ], 'Test List')
  expect(story.map((r) => r.name)).toEqual(['Avengers (1997)', 'Avengers (2013)'])
})

// --- Best of ---------------------------------------------------------------------------

// A character's best stories, served as a list whose phases are stories. You are part-way
// through Kraven's Last Hunt, so its next issue is where Continue goes.
const BEST_OF = {
  list: {
    id: 1001, slug: 'best-of-spider-man', name: 'Best of Spider-Man', universe: 'Marvel', years: '1965–1987',
    description: 'Picked from 2 published rankings, each story told in full.', cover: null,
    bestOf: { sources: [{ name: 'IGN', url: 'https://ign/best' }, { name: 'CBR', url: 'https://cbr/best' }] },
  },
  length: 'core',
  hasExtras: false,
  next: { core: 9031, full: 9031 },
  phases: [
    {
      name: 'The Master Planner', note: null, teaser: 'Doctor Octopus is back.', cover: 'https://cv/31.jpg', storyId: 31, sections: one([
        { id: 31, number: '31', volumeName: 'The Amazing Spider-Man', coverDate: '1965-12-01', owned: false, match: null, extra: false },
      ]),
    },
    {
      name: "Kraven's Last Hunt", note: null, teaser: 'Kraven has one hunt left.', cover: 'https://cv/web-31.jpg', storyId: 293, sections: one([
        { id: 293, number: '293', volumeName: 'The Amazing Spider-Man', coverDate: '1987-10-01', owned: true, bookId: 5, readState: 'read', extra: false },
        { id: 9031, number: '31', volumeName: 'Web of Spider-Man', coverDate: '1987-10-01', owned: true, bookId: 6, readState: 'unread', extra: false },
      ]),
    },
  ],
} as unknown as Served

test('a best-of draws its stories as paperbacks, and credits the rankings', async () => {
  stub(BEST_OF)
  draw()
  expect(await screen.findByRole('heading', { level: 1, name: 'Best of Spider-Man' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: "Kraven's Last Hunt" })).toBeInTheDocument()
  expect(screen.getByText('Kraven has one hunt left.')).toBeInTheDocument()
  // Dated by its first issue's cover, and counted in what you have read of it.
  expect(screen.getByText('Oct 1987')).toBeInTheDocument()
  expect(screen.getByText('1 of 2 read')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'IGN' })).toHaveAttribute('href', 'https://ign/best')
  expect(screen.getByRole('link', { name: 'CBR' })).toHaveAttribute('href', 'https://cbr/best')
  // No phase bars.
  expect(screen.queryByRole('button', { name: /^The Master Planner/ })).not.toBeInTheDocument()
})

// "I don't want to follow all stories, I want to pick a story to follow."
test('each story has a Follow of its own, and the best-of as a whole has none', async () => {
  stub(BEST_OF)
  draw()
  const kraven = await screen.findByRole('region', { name: "Kraven's Last Hunt" })
  const planner = screen.getByRole('region', { name: 'The Master Planner' })
  await waitFor(() => expect(within(kraven).getByRole('button', { name: 'Follow' })).toBeEnabled())
  expect(within(planner).getByRole('button', { name: 'Follow' })).toBeInTheDocument()
  // One per story, and no other.
  expect(screen.getAllByRole('button', { name: 'Follow' })).toHaveLength(2)

  fireEvent.click(within(kraven).getByRole('button', { name: 'Follow' }))
  await waitFor(() => expect(sent).toContainEqual({ method: 'POST', url: '/api/follows', body: { kind: 'story', storyId: 293 } }))
})

test("a best-of continues inside the story you are in, and marks it", async () => {
  stub(BEST_OF)
  draw()
  expect(await screen.findByRole('link', { name: 'Continue · Web of Spider-Man #31' })).toHaveAttribute('href', '/read/6')
  const kraven = screen.getByRole('region', { name: "Kraven's Last Hunt" })
  expect(within(kraven).getByText("You're here")).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'The Master Planner' })).queryByText("You're here")).not.toBeInTheDocument()
})

// Between stories there is nothing next: the next story is yours to pick.
test('between stories a best-of offers no Continue', async () => {
  stub({ ...BEST_OF, next: { core: null, full: null } })
  draw()
  await screen.findByRole('heading', { name: "Kraven's Last Hunt" })
  expect(screen.queryByRole('link', { name: /Continue/ })).not.toBeInTheDocument()
  expect(screen.queryByText("You're here")).not.toBeInTheDocument()
})

// Another series' part of the story is one of its chapters, in its place.
test("a story's issues open under More, another series' chapter among them", async () => {
  stub(BEST_OF)
  draw()
  const kraven = await screen.findByRole('region', { name: "Kraven's Last Hunt" })
  fireEvent.click(within(kraven).getByRole('button', { name: 'More' }))
  expect(await within(kraven).findByText('Web of Spider-Man #31')).toBeInTheDocument()
  expect(within(kraven).getByText('The Amazing Spider-Man #293')).toBeInTheDocument()
})
