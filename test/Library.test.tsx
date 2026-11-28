import { test, expect, vi, beforeEach, afterEach } from 'vitest'
import type { ReactNode } from 'react'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import Library from '../src/pages/Library'

function makeFetch(routes: Record<string, unknown>) {
  return vi.fn(async (url: string) => {
    for (const [needle, body] of Object.entries(routes)) {
      if (String(url).includes(needle)) return { ok: true, json: async () => body }
    }
    return { ok: true, json: async () => ({}) }
  }) as unknown as typeof fetch
}

beforeEach(() => {
  globalThis.fetch = makeFetch({
    '/api/universes': { universes: [] },
    '/api/series': { series: [{ name: 'Batman', bookCount: 3, editions: [{ id: 1, name: 'Batman', bookCount: 3 }] }] },
    '/api/editions': { editions: [{ id: 1, name: 'Batman', bookCount: 3 }] },
  })
})

afterEach(() => { cleanup() })

function renderWithProviders(ui: ReactNode, path = '/') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>
  )
}

test('Library renders series tiles from the API', async () => {
  renderWithProviders(<Library />)
  expect(await screen.findByText('Batman')).toBeInTheDocument()
  expect(screen.getByText(/3/)).toBeInTheDocument()
})

test('Library shows universe sidebar items when universes exist', async () => {
  globalThis.fetch = makeFetch({
    '/api/universes': { universes: [{ name: 'DC', count: 2 }, { name: 'Marvel', count: 1 }] },
    '/api/series': { series: [{ name: 'Batman', bookCount: 2, editions: [{ id: 1, name: 'Batman', bookCount: 2 }] }] },
    '/api/editions': { editions: [{ id: 1, name: 'Batman', bookCount: 2 }] },
  })

  renderWithProviders(<Library />)

  expect(await screen.findByText('Universes')).toBeInTheDocument()
  expect(await screen.findByRole('button', { name: /DC/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Marvel/ })).toBeInTheDocument()
  // Nothing selected is already all of them; neither rail spends a row saying so.
  expect(screen.queryByText('All')).not.toBeInTheDocument()
})

// One universe is always on: there is no "all" to go back to.
test('clicking the selected universe keeps it', async () => {
  statusFetch()
  renderWithProviders(<Library />)

  const marvel = await screen.findByRole('button', { name: /Marvel/ })
  await waitFor(() => expect(marvel).toHaveAttribute('aria-pressed', 'true'))
  fireEvent.click(marvel)
  await waitFor(() => expect(gridCalls().length).toBeGreaterThan(0))
  expect(gridCalls().every((c) => c.includes('universe=Marvel'))).toBe(true)
  expect(marvel).toHaveAttribute('aria-pressed', 'true')
})

function universesFetch(defaultUniverse: string | null = null) {
  const fetchMock = vi.fn(async (url: string) => {
    const urlStr = String(url)
    if (urlStr.includes('/api/settings')) {
      return { ok: true, json: async () => ({ defaultUniverse }) }
    }
    if (urlStr.includes('/api/universes')) {
      return { ok: true, json: async () => ({ universes: [{ name: 'DC Comics', count: 2 }, { name: 'Marvel', count: 1 }] }) }
    }
    if (urlStr.includes('/api/series') && urlStr.includes('universe=Marvel')) {
      return { ok: true, json: async () => ({ series: [{ name: 'X-Men', bookCount: 5, editions: [{ id: 2, name: 'X-Men', bookCount: 5 }] }] }) }
    }
    if (urlStr.includes('/api/series') && urlStr.includes('universe=DC')) {
      return { ok: true, json: async () => ({ series: [{ name: 'Batman', bookCount: 3, editions: [{ id: 1, name: 'Batman', bookCount: 3 }] }] }) }
    }
    if (urlStr.includes('/api/series')) {
      return { ok: true, json: async () => ({ series: [{ name: 'Batman', bookCount: 3, editions: [{ id: 1, name: 'Batman', bookCount: 3 }] }, { name: 'X-Men', bookCount: 5, editions: [{ id: 2, name: 'X-Men', bookCount: 5 }] }] }) }
    }
    if (urlStr.includes('/api/editions')) {
      return { ok: true, json: async () => ({ editions: [{ id: 1, name: 'Batman', bookCount: 3 }, { id: 2, name: 'X-Men', bookCount: 5 }] }) }
    }
    return { ok: true, json: async () => ({}) }
  })
  globalThis.fetch = fetchMock as unknown as typeof fetch
  return fetchMock
}

const seriesUrls = (fetchMock: ReturnType<typeof universesFetch>) =>
  fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.includes('/api/series'))

test('with no default chosen, the library opens on the universe with the most runs', async () => {
  const fetchMock = universesFetch()
  renderWithProviders(<Library />)

  expect(await screen.findByText('Batman')).toBeInTheDocument()
  expect(screen.queryByText('X-Men')).not.toBeInTheDocument()
  // Never every comic first, then narrowed: the shelf waits to know its universe.
  expect(seriesUrls(fetchMock).every((u) => u.includes('universe='))).toBe(true)
})

test('the library opens on the default universe from Settings', async () => {
  universesFetch('Marvel')
  renderWithProviders(<Library />)

  expect(await screen.findByText('X-Men')).toBeInTheDocument()
  expect(screen.queryByText('Batman')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Marvel/ })).toHaveAttribute('aria-pressed', 'true')
})

test('Library filters series when a universe is clicked', async () => {
  universesFetch()
  renderWithProviders(<Library />)

  expect(await screen.findByText('Batman')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Marvel/ }))

  await waitFor(() => {
    expect(screen.queryByText('Batman')).not.toBeInTheDocument()
    expect(screen.getByText('X-Men')).toBeInTheDocument()
  })
})

const ASM_SERIES = {
  name: 'Amazing Spider-Man',
  bookCount: 5,
  editions: [
    { id: 9, name: 'Amazing Spider-Man (2025)', bookCount: 3 },
    { id: 8, name: 'Amazing Spider-Man by Nick Spencer Omnibus', bookCount: 2 },
  ],
}
const BATMAN_SERIES = {
  name: 'Batman',
  bookCount: 10,
  editions: [{ id: 6, name: 'Batman Vol. 2 (New 52 TPB)', bookCount: 10 }],
}

function seriesFetch(series: unknown[]) {
  return makeFetch({
    '/api/series': { series },
    '/api/universes': { universes: [] },
    '/api/editions': { editions: [] },
  })
}

test('a series with several editions is one tile, opening the edition list', async () => {
  globalThis.fetch = seriesFetch([ASM_SERIES, BATMAN_SERIES])
  renderWithProviders(<Library />)

  const tile = (await screen.findByText('Amazing Spider-Man')).closest('a')
  expect(tile).toHaveAttribute('href', '/series/Amazing%20Spider-Man')
  expect(screen.queryByText('Amazing Spider-Man (2025)')).not.toBeInTheDocument()
})

test('a multi-edition tile says how many editions and issues it holds', async () => {
  globalThis.fetch = seriesFetch([ASM_SERIES])
  renderWithProviders(<Library />)
  expect(await screen.findByText('2 editions · 5 issues')).toBeInTheDocument()
})

// The home screen is the series level throughout: a lone edition is still reached by
// going through its series, so every tile behaves the same way.
test('a series with one edition still opens its series page', async () => {
  globalThis.fetch = seriesFetch([BATMAN_SERIES])
  renderWithProviders(<Library />)

  const tile = (await screen.findByText('Batman')).closest('a')
  expect(tile).toHaveAttribute('href', '/series/Batman')
  expect(screen.queryByText('Batman Vol. 2 (New 52 TPB)')).not.toBeInTheDocument()
})

test('a single-edition tile counts its one edition like any other', async () => {
  globalThis.fetch = seriesFetch([BATMAN_SERIES])
  renderWithProviders(<Library />)
  expect(await screen.findByText('1 edition · 10 issues')).toBeInTheDocument()
})

test('a single-edition tile still shows that edition\'s cover', async () => {
  globalThis.fetch = seriesFetch([BATMAN_SERIES])
  renderWithProviders(<Library />)
  const img = await screen.findByAltText('Batman')
  expect(img).toHaveAttribute('src', '/api/editions/6/thumbnail')
})

let calls: string[] = []

const READ_STATES = {
  readStates: [
    { name: 'unread', count: 4 },
    { name: 'read', count: 0 },
  ],
}

/**
 * The shelf fields the server always sends. These fixtures predate them, and nothing
 * here collects anything, so every edition is a shelf of its own.
 */
function shelved(books: unknown[]): unknown[] {
  return books.map((b) => {
    const book = b as { editionId: number; editionName: string; shelfKey?: string }
    if (book.shelfKey) return book
    return {
      ...book,
      shelfKey: `edition:${book.editionId}`,
      shelfName: book.editionName,
      shelfVolumeId: null,
      shelfEditionId: book.editionId,
    }
  })
}

const LIBRARY_BOOKS = [
  { id: 7, editionId: 9, editionName: 'The Amazing Spider-Man (2025)', seriesName: 'The Amazing Spider-Man',
    arcs: [], number: '29', title: 'Bad Things',
    pageCount: 20, comicinfoSynced: false, readState: 'unread', percent: 0,
    filePath: 'The Amazing Spider-Man/The Amazing Spider-Man (2025)/the_amazing_spider-man_029.cbz' },
  { id: 9, editionId: 4, editionName: 'Knull (2026)', seriesName: 'Knull', arcs: [],
    number: null, title: null,
    pageCount: 20, comicinfoSynced: false, readState: 'unread', percent: 0,
    filePath: 'Knull/Knull (2026)/knull_untagged.cbz' },
]

function statusFetch(series: unknown[] = [ASM_SERIES]) {
  calls = []
  globalThis.fetch = vi.fn(async (url: string) => {
    const u = String(url)
    calls.push(u)
    const body =
      u.includes('/api/read-states') ? READ_STATES
        : u.includes('/api/books') ? { books: shelved(LIBRARY_BOOKS) }
        : u.includes('/api/series') ? { series }
          : u.includes('/api/universes') ? { universes: [{ name: 'Marvel', count: 3 }, { name: 'DC Comics', count: 1 }] }
              : { editions: [] }
    return { ok: true, json: async () => body }
  }) as unknown as typeof fetch
}

const gridCalls = () => calls.filter((c) => c.includes('/api/series'))

test('the sidebar offers a Status section with an entry per state', async () => {
  statusFetch()
  renderWithProviders(<Library />)

  await screen.findByRole('button', { name: /Unread/ })
  const status = screen.getByRole('complementary', { name: 'Status' })
  // Unread is the whole rail. Read was removed because browsing what you have finished is
  // what the unfiltered shelf is for; Reading went because a comic you are partway through
  // is one you still have to read, so it never leaves Unread in the first place.
  expect(within(status).getByText('Unread')).toBeInTheDocument()
  expect(within(status).queryByText('Reading')).not.toBeInTheDocument()
  expect(within(status).queryByText('Read')).not.toBeInTheDocument()
  // The entry names the shelf and nothing else - no tally rides along with it.
  expect(within(status).getByRole('button', { name: /Unread/ })).toHaveTextContent(/^Unread$/)
})

// Rewritten when Unread stopped being a question about series. It asks which COMICS
// are unread, so that is what it fetches and what it draws.
test('choosing Unread asks the server for the unread comics themselves', async () => {
  statusFetch()
  renderWithProviders(<Library />)
  fireEvent.click(await screen.findByRole('button', { name: /Unread/ }))

  await waitFor(() =>
    expect(calls.some((c) => c.includes('/api/books') && c.includes('readState=unread'))).toBe(true))
})

// Unread still answers with comics rather than with the series holding them; it gathers
// them by volume, and the volume's cover is the comic at the front of it.
test('the unread view draws the comics, not the series they belong to', async () => {
  statusFetch()
  renderWithProviders(<Library />)
  fireEvent.click(await screen.findByRole('button', { name: /Unread/ }))

  const cover = await screen.findByRole('link', { name: 'The Amazing Spider-Man (2025) #29' })
  expect(cover).toHaveAttribute('href', '/read/7')
  expect(screen.queryByText('Amazing Spider-Man')).not.toBeInTheDocument()
})

// A comic the library has not matched has no number to be called by. It is still the next
// thing to read in its volume, so the cover still has to go somewhere.
test('a volume whose next comic has no metadata still opens it', async () => {
  statusFetch()
  renderWithProviders(<Library />)
  fireEvent.click(await screen.findByRole('button', { name: /Unread/ }))

  expect(await screen.findByRole('link', { name: 'Knull (2026), next unread' }))
    .toHaveAttribute('href', '/read/9')
})

// The Reading shelf is gone, so a url still pointing at it names no filter at all and
// lands on the plain shelf rather than on an empty grid.
test('an old Reading url falls back to the unfiltered shelf', async () => {
  statusFetch()
  renderWithProviders(<Library />, '/?status=reading')

  expect(await screen.findByText('Amazing Spider-Man')).toBeInTheDocument()
  expect(calls.some((c) => c.includes('/api/books'))).toBe(false)
})

test('with no filter the shelf is still series', async () => {
  statusFetch()
  renderWithProviders(<Library />)

  expect(await screen.findByText('Amazing Spider-Man')).toBeInTheDocument()
  expect(calls.some((c) => c.includes('/api/books'))).toBe(false)
})

test('a status with nothing in it says so rather than showing a blank grid', async () => {
  calls = []
  globalThis.fetch = vi.fn(async (url: string) => {
    const u = String(url)
    calls.push(u)
    const body =
      u.includes('/api/read-states') ? READ_STATES
        : u.includes('/api/books') ? { books: [] }
        : u.includes('/api/series') ? { series: [ASM_SERIES] }
        : u.includes('/api/universes') ? { universes: [] }
        : { editions: [] }
    return { ok: true, json: async () => body }
  }) as unknown as typeof fetch
  renderWithProviders(<Library />)

  fireEvent.click(await screen.findByRole('button', { name: /Unread/ }))

  expect(await screen.findByText(/nothing unread/i)).toBeInTheDocument()
})

// Layers, not alternatives: Unread narrows the universe you are in.
test('Unread narrows the universe you are in', async () => {
  statusFetch()
  renderWithProviders(<Library />)

  await waitFor(() => expect(gridCalls().some((c) => c.includes('universe=Marvel'))).toBe(true))
  fireEvent.click(screen.getByRole('button', { name: /Unread/ }))
  await waitFor(() => {
    const bookCalls = calls.filter((c) => c.includes('/api/books?'))
    expect(bookCalls.length).toBeGreaterThan(0)
    const last = bookCalls[bookCalls.length - 1]
    expect(last).toContain('readState=unread')
    expect(last).toContain('universe=Marvel')
  })
  expect(screen.getByRole('button', { name: /Marvel/ })).toHaveAttribute('aria-pressed', 'true')
})

test('choosing another universe keeps Unread on', async () => {
  statusFetch()
  renderWithProviders(<Library />)

  fireEvent.click(await screen.findByRole('button', { name: /Unread/ }))
  fireEvent.click(await screen.findByRole('button', { name: /DC Comics/ }))
  await waitFor(() => {
    const bookCalls = calls.filter((c) => c.includes('/api/books?'))
    const last = bookCalls[bookCalls.length - 1]
    expect(last).toContain('readState=unread')
    expect(last).toContain('universe=DC+Comics')
  })
})

test('clicking Unread again goes back to the universe\'s series', async () => {
  statusFetch()
  renderWithProviders(<Library />)

  const unread = await screen.findByRole('button', { name: /Unread/ })
  fireEvent.click(unread)
  await waitFor(() => expect(unread).toHaveAttribute('aria-pressed', 'true'))
  const before = gridCalls().length
  fireEvent.click(unread)
  await waitFor(() => expect(gridCalls().length).toBeGreaterThan(before))
  expect(gridCalls()[gridCalls().length - 1]).toContain('universe=Marvel')
  expect(unread).toHaveAttribute('aria-pressed', 'false')
})

// Both of these asserted that an active status rode along a series tile's link. A status
// no longer renders series tiles at all — it renders the comics — so the combination they
// described cannot occur. What replaces them: a status URL shows comics, not series.
test('arriving on a status URL shows comics rather than series tiles', async () => {
  statusFetch([BATMAN_SERIES])
  renderWithProviders(<Library />, '/?status=unread')

  // The volumes the unread comics belong to, not the series shelf.
  expect(await screen.findByText('The Amazing Spider-Man (2025)')).toBeInTheDocument()
  expect(screen.queryByText('Batman')).not.toBeInTheDocument()
})


test('the status in the url drives the request and the active rail item', async () => {
  statusFetch()
  renderWithProviders(<Library />, '/?status=unread')

  await waitFor(() =>
    expect(calls.some((c) => c.includes('/api/books?') && c.includes('readState=unread'))).toBe(true))
})

// Previously read off a series tile's href; a status shows no series tiles now, so the
// url is proved by what it fetches and by the comic it draws.
test('choosing a status puts it in the url', async () => {
  statusFetch()
  renderWithProviders(<Library />)
  fireEvent.click(await screen.findByRole('button', { name: /Unread/ }))

  await waitFor(() =>
    expect(calls.some((c) => c.includes('/api/books?') && c.includes('readState=unread'))).toBe(true))
  expect(await screen.findByText('The Amazing Spider-Man (2025)')).toBeInTheDocument()
})

// --- story arcs rail --------------------------------------------------------

const ARC_ROUTES = {
  '/api/universes': { universes: [] },
  '/api/series': { series: [] },
  '/api/editions': { editions: [] },
  '/api/arcs': { arcs: [{ name: 'Death Spiral', owned: 3 }, { name: 'Court of Owls', owned: 1 }] },
}

test('the sidebar has a single Story Arcs entry', async () => {
  globalThis.fetch = makeFetch(ARC_ROUTES)
  renderWithProviders(<Library />)
  const rail = await screen.findByLabelText('Story Arcs')
  expect(within(rail).getByRole('link', { name: /Story Arcs/ })).toHaveAttribute('href', '/arcs')
})

// Listing every arc in a rail stops working as soon as there are more than a handful,
// and the names are long enough to truncate at this width.
test('the sidebar does not list the arcs themselves', async () => {
  globalThis.fetch = makeFetch(ARC_ROUTES)
  renderWithProviders(<Library />)
  const rail = await screen.findByLabelText('Story Arcs')
  expect(within(rail).queryByText('Death Spiral')).not.toBeInTheDocument()
  expect(within(rail).queryByText('Court of Owls')).not.toBeInTheDocument()
})

// The rail is a set of doors, not a report: a tally beside each one is noise next to the
// name you are actually aiming for, and the shelf itself says how much is there.
test('the Story Arcs entry carries no tally', async () => {
  globalThis.fetch = makeFetch(ARC_ROUTES)
  renderWithProviders(<Library />)
  const rail = await screen.findByLabelText('Story Arcs')
  expect(within(rail).queryByText('2')).not.toBeInTheDocument()
})

test('the Story Arcs entry stays out of the way when there are no arcs', async () => {
  globalThis.fetch = makeFetch({ ...ARC_ROUTES, '/api/arcs': { arcs: [] } })
  renderWithProviders(<Library />)
  await screen.findByLabelText('Universes')
  expect(screen.queryByLabelText('Story Arcs')).not.toBeInTheDocument()
})

// --- unread grouped by volume ------------------------------------------------

// Four unread comics across two volumes: three of one, one of the other. The counts
// differ so a tile showing the wrong group's size is visible in the assertion.
const GROUPED_BOOKS = [
  { id: 7, editionId: 9, editionName: 'Amazing Spider-Man (2025)', seriesName: 'Amazing Spider-Man', arcs: [],
    number: '29', title: 'Bad Things',
    pageCount: 20, comicinfoSynced: false, readState: 'unread', percent: 0, filePath: 'a/b/asm_029.cbz' },
  { id: 8, editionId: 9, editionName: 'Amazing Spider-Man (2025)', seriesName: 'Amazing Spider-Man', arcs: [],
    number: '30', title: 'Worse Things',
    pageCount: 20, comicinfoSynced: false, readState: 'unread', percent: 0, filePath: 'a/b/asm_030.cbz' },
  { id: 10, editionId: 9, editionName: 'Amazing Spider-Man (2025)', seriesName: 'Amazing Spider-Man', arcs: [],
    number: '31', title: 'Worst Things',
    pageCount: 20, comicinfoSynced: false, readState: 'unread', percent: 0, filePath: 'a/b/asm_031.cbz' },
  { id: 11, editionId: 4, editionName: 'Knull (2026)', seriesName: 'Knull', arcs: [],
    number: '1', title: 'God of the Abyss',
    pageCount: 20, comicinfoSynced: false, readState: 'unread', percent: 0, filePath: 'k/knull_001.cbz' },
]

function groupedFetch(books: unknown[] = GROUPED_BOOKS) {
  calls = []
  globalThis.fetch = vi.fn(async (url: string) => {
    const u = String(url)
    calls.push(u)
    const body =
      u.includes('/api/read-states') ? READ_STATES
        : u.includes('/api/books') ? { books: shelved(books) }
        : u.includes('/api/series') ? { series: [ASM_SERIES] }
        : u.includes('/api/universes') ? { universes: [] }
        : { editions: [] }
    return { ok: true, json: async () => body }
  }) as unknown as typeof fetch
}

async function showUnread(books: unknown[] = GROUPED_BOOKS) {
  groupedFetch(books)
  renderWithProviders(<Library />, '/?status=unread')
  return screen.findByRole('link', { name: 'Amazing Spider-Man (2025) #29' })
}

test('unread collapses a volume to one tile counting its issues', async () => {
  await showUnread()

  expect(screen.getByText('Amazing Spider-Man (2025)')).toBeInTheDocument()
  expect(screen.getByText('3 unread')).toBeInTheDocument()
  expect(screen.getByText('Knull (2026)')).toBeInTheDocument()
  expect(screen.getByText('1 unread')).toBeInTheDocument()
})

// The point of the grouping: twenty unread issues of one volume take one tile, not twenty.
test('the issues inside a volume stay off the shelf', async () => {
  await showUnread()

  expect(screen.queryByText('Bad Things')).not.toBeInTheDocument()
  expect(screen.queryByText('Worse Things')).not.toBeInTheDocument()
})

// What the dialog was for. A volume you are working through in order only ever asked you
// to pick the comic at the front of it, so the cover goes straight there.
test('a volume cover opens the comic at the front of the run', async () => {
  const cover = await showUnread()
  expect(cover).toHaveAttribute('href', '/read/7')
})

test('each volume opens its own next comic', async () => {
  await showUnread()
  expect(screen.getByRole('link', { name: 'Knull (2026) #1' })).toHaveAttribute('href', '/read/11')
})

// Reading the next one is the common action, so it owns the cover. The name stays a way
// through to the volume itself, carrying the filter you are already looking at — which is
// how you reach the issues behind the first.
test('the volume name opens that volume filtered to unread', async () => {
  await showUnread()
  expect(screen.getByRole('link', { name: 'Amazing Spider-Man (2025)' }))
    .toHaveAttribute('href', '/edition/9?status=unread')
})

// Was asserting the volume's own thumbnail, which is its lowest-numbered issue overall -
// so the shelf pictured comics you had already read while linking to ones you had not.
test('a volume tile is covered by the comic it opens', async () => {
  const cover = await showUnread()
  expect(cover).toHaveAttribute('href', '/read/7')
  expect(cover.querySelector('img')).toHaveAttribute('src', '/api/books/7/thumbnail')
})

// One code path, one uniform grid. A singleton group is a little silly, but a second
// rendering rule for it would be worse.
test('a volume with a single unread issue is still a volume tile', async () => {
  groupedFetch([GROUPED_BOOKS[3]])
  renderWithProviders(<Library />, '/?status=unread')

  expect(await screen.findByText('Knull (2026)')).toBeInTheDocument()
  expect(screen.getByText('1 unread')).toBeInTheDocument()
  expect(screen.queryByText('God of the Abyss')).not.toBeInTheDocument()
})

// A comic you are partway through belongs to its volume like any other unread issue, so
// it collapses into the same tile - and the tile opens it, because it is the one you are
// in the middle of rather than one you have not started.
test('a comic you are partway through groups with the rest of its volume', async () => {
  groupedFetch([{ ...GROUPED_BOOKS[0], readState: 'reading', percent: 40 }, ...GROUPED_BOOKS.slice(1)])
  renderWithProviders(<Library />, '/?status=unread')

  expect(await screen.findByText('Amazing Spider-Man (2025)')).toBeInTheDocument()
  expect(screen.getByText('3 unread')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Amazing Spider-Man (2025) #29' }))
    .toHaveAttribute('href', '/read/7')
})


// --- every volume on the shelf ----------------------------------------------

// Three runs of Batman, side by side on the unread shelf. Sizes differ so a tile counting
// the wrong one is visible in the assertion.
const BATMAN_VOLUMES = [
  { id: 20, editionId: 6, editionName: 'Batman (2012)', seriesName: 'Batman', arcs: [],
    number: '1', title: 'The Court of Owls',
    pageCount: 20, comicinfoSynced: false, readState: 'unread', percent: 0, filePath: 'b/bat_2012_001.cbz' },
  { id: 21, editionId: 6, editionName: 'Batman (2012)', seriesName: 'Batman', arcs: [],
    number: '2', title: 'Trust',
    pageCount: 20, comicinfoSynced: false, readState: 'unread', percent: 0, filePath: 'b/bat_2012_002.cbz' },
  { id: 22, editionId: 7, editionName: 'Batman (2016)', seriesName: 'Batman', arcs: [],
    number: '1', title: 'I Am Gotham',
    pageCount: 20, comicinfoSynced: false, readState: 'unread', percent: 0, filePath: 'b/bat_2016_001.cbz' },
  { id: 23, editionId: 8, editionName: 'Batman (2025)', seriesName: 'Batman', arcs: [],
    number: '5', title: 'Lady Death Man Strikes',
    pageCount: 20, comicinfoSynced: false, readState: 'unread', percent: 0, filePath: 'b/bat_2025_005.cbz' },
]

// A series tile hid every run and mini series behind one cover, and a volume you did not
// know you had unread issues in was a volume you never opened.
test('every volume of one series is a tile of its own, each opening its own next comic', async () => {
  groupedFetch(BATMAN_VOLUMES)
  renderWithProviders(<Library />, '/?status=unread')

  expect(await screen.findByRole('link', { name: 'Batman (2012) #1' })).toHaveAttribute('href', '/read/20')
  expect(screen.getByRole('link', { name: 'Batman (2016) #1' })).toHaveAttribute('href', '/read/22')
  expect(screen.getByRole('link', { name: 'Batman (2025) #5' })).toHaveAttribute('href', '/read/23')
  expect(screen.getByText('2 unread')).toBeInTheDocument()
})

test('the unread shelf has no series tile to open', async () => {
  groupedFetch(BATMAN_VOLUMES)
  renderWithProviders(<Library />, '/?status=unread')
  await screen.findByRole('link', { name: 'Batman (2012) #1' })

  expect(screen.queryByRole('button', { name: /Batman/ })).toBeNull()
  expect(screen.queryByText('3 volumes · 4 unread')).toBeNull()
})

// --- unread grouped by story arc ---------------------------------------------

// One story told across two series, plus a Batman run that is not part of it.
const ARC_BOOKS = [
  { id: 30, editionId: 2, editionName: 'Avengers: Armageddon (2026)', seriesName: 'Avengers: Armageddon',
    arcs: ['Armageddon'], number: '2', title: 'Assemble',
    pageCount: 20, comicinfoSynced: false, readState: 'unread', percent: 0, filePath: 'a/av_002.cbz' },
  { id: 31, editionId: 3, editionName: 'Captain America (2025)', seriesName: 'Captain America',
    arcs: ['Armageddon'], number: '13', title: "Hell's Angel",
    pageCount: 20, comicinfoSynced: false, readState: 'unread', percent: 0, filePath: 'c/cap_013.cbz' },
  { id: 32, editionId: 6, editionName: 'Batman (2012)', seriesName: 'Batman', arcs: [],
    number: '1', title: 'The Court of Owls',
    pageCount: 20, comicinfoSynced: false, readState: 'unread', percent: 0, filePath: 'b/bat_001.cbz' },
]

test('the unread shelf offers to group story arcs', async () => {
  groupedFetch(ARC_BOOKS)
  renderWithProviders(<Library />, '/?status=unread')

  expect(await screen.findByRole('checkbox', { name: /story arcs/i })).not.toBeChecked()
})

// Nothing to group is nothing to offer: the control would be a switch with no effect.
test('a shelf with no arcs on it does not offer the toggle', async () => {
  groupedFetch(GROUPED_BOOKS)
  renderWithProviders(<Library />, '/?status=unread')
  await screen.findByText('Amazing Spider-Man (2025)')

  expect(screen.queryByRole('checkbox', { name: /story arcs/i })).toBeNull()
})

test('grouping arcs gathers two series into one tile', async () => {
  groupedFetch(ARC_BOOKS)
  renderWithProviders(<Library />, '/?status=unread')
  fireEvent.click(await screen.findByRole('checkbox', { name: /story arcs/i }))

  expect(screen.getByRole('link', { name: /Armageddon/ })).toHaveAttribute('href', '/arcs/Armageddon')
  expect(screen.getByText('2 unread · 2 series')).toBeInTheDocument()
})

// The shelf still accounts for every unread comic: what no arc claims goes on being
// drawn a volume at a time underneath.
test('comics in no arc keep their volume tiles', async () => {
  groupedFetch(ARC_BOOKS)
  renderWithProviders(<Library />, '/?status=unread')
  fireEvent.click(await screen.findByRole('checkbox', { name: /story arcs/i }))

  expect(screen.getByRole('link', { name: 'Batman (2012) #1' })).toHaveAttribute('href', '/read/32')
  expect(screen.queryByText('Captain America (2025)')).not.toBeInTheDocument()
})

test('the two halves of the shelf are named once both are on it', async () => {
  groupedFetch(ARC_BOOKS)
  renderWithProviders(<Library />, '/?status=unread')
  fireEvent.click(await screen.findByRole('checkbox', { name: /story arcs/i }))

  expect(screen.getByRole('heading', { name: 'Story Arcs' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Volumes' })).toBeInTheDocument()
})

// Same reason the status lives in the url: a filter you chose should survive a refresh
// and ride along in a link.
test('grouping arcs puts it in the url, and arriving on that url groups them', async () => {
  groupedFetch(ARC_BOOKS)
  renderWithProviders(<Library />, '/?status=unread&group=arcs')

  expect(await screen.findByRole('checkbox', { name: /story arcs/i })).toBeChecked()
  expect(screen.getByRole('link', { name: /Armageddon/ })).toHaveAttribute('href', '/arcs/Armageddon')
})

// Reading holds the one or two comics you are partway through - there is nothing to gather.
// The toggle belongs to the unread shelf, which is the only shelf there is. A url naming
// no shelf shows series tiles, and there is nothing there to gather into arcs.
test('the arc toggle stays off the unfiltered shelf', async () => {
  groupedFetch(ARC_BOOKS)
  renderWithProviders(<Library />, '/')

  await waitFor(() => expect(screen.queryByRole('checkbox', { name: /story arcs/i })).toBeNull())
})

// --- the story a tile is in --------------------------------------------------

test('a volume tile says which story the comic it opens is in, asked once for the shelf', async () => {
  const books = GROUPED_BOOKS.map((b) => ({ ...b, comicvineId: 5000 + b.id }))
  groupedFetch(books)
  const shelf = globalThis.fetch
  globalThis.fetch = vi.fn(async (url: string) => {
    if (String(url).includes('/api/story-lines')) {
      calls.push(String(url))
      return {
        ok: true,
        json: async () => ({
          lines: { '9:5007': { title: 'Vol. 6: Far Off', read: 1, total: 4, toCome: 2 }, '4:5011': null },
        }),
      }
    }
    return shelf(url)
  }) as unknown as typeof fetch
  renderWithProviders(<Library />, '/?status=unread')

  expect(await screen.findByText('Vol. 6: Far Off · 1 of 4 read · 2 not out yet')).toBeInTheDocument()
  const asked = calls.filter((c) => c.includes('/api/story-lines'))
  expect(asked).toHaveLength(1)
  // The comic on each cover, in its run: #29 of Amazing Spider-Man, #1 of Knull.
  expect(decodeURIComponent(asked[0])).toContain('at=4:5011,9:5007')
})
