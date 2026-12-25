import { test, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import ReadingLists from '../src/pages/ReadingLists'
import type { ApiReadingListSummary } from '../src/api'
import { api } from '../src/api'

beforeEach(() => {
  vi.restoreAllMocks()
  // The rail beside the shelf; not what these tests are about.
  vi.spyOn(api, 'getUniverses').mockResolvedValue({ universes: [] })
  vi.spyOn(api, 'getEditions').mockResolvedValue({ editions: [] })
  vi.spyOn(api, 'getReadStates').mockResolvedValue({ readStates: [] })
  vi.spyOn(api, 'getArcs').mockResolvedValue({ arcs: [] })
  vi.spyOn(api, 'getFollows').mockResolvedValue({ follows: [] })
})

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><ReadingLists /></MemoryRouter>
    </QueryClientProvider>,
  )
}

/** A list you own all of and have not started; each test changes what it is about. */
function summary(over: Partial<ApiReadingListSummary> = {}): ApiReadingListSummary {
  return {
    id: 1, slug: 'hickmans-avengers', name: "Hickman's Avengers", universe: 'Marvel', years: '2012–2016',
    description: 'Everything dies.', cover: 'https://cv/cover.jpg',
    size: { core: 92, full: 409 }, length: 'core', total: 92, read: 0, stories: null, next: null,
    ...over,
  }
}

test('each list is a row that opens it, and says what it is, how big, and that you have not started', async () => {
  vi.spyOn(api, 'getReadingLists').mockResolvedValue({ lists: [summary()] })
  show()
  const row = await screen.findByRole('link', { name: "Hickman's Avengers" })
  expect(row).toHaveAttribute('href', '/lists/hickmans-avengers')
  // The tab says whose it is - and with one universe there is no tab to choose.
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
  expect(screen.getByText('2012–2016 · 92 issues · 409 with tie-ins')).toBeInTheDocument()
  expect(screen.getByText('Everything dies.')).toBeInTheDocument()
  expect(screen.getByText('Not started')).toBeInTheDocument()
  // An unread list is opened, not continued.
  expect(screen.queryByRole('link', { name: /Continue/ })).not.toBeInTheDocument()
  // The cover is not what you pick a story by.
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
})

test('a list without a description, years or tie-ins leaves them out, not blank', async () => {
  vi.spyOn(api, 'getReadingLists').mockResolvedValue({ lists: [summary({
    slug: 'bare', name: 'Bare', years: null, description: null, size: { core: 4, full: 4 }, total: 4,
  })] })
  show()
  await screen.findByRole('link', { name: 'Bare' })
  expect(screen.getByText('4 issues')).toBeInTheDocument()
  expect(document.querySelector('.list-shelf__deck')).toBeNull()
})

test('a list you are reading says how far, and continues at the next comic', async () => {
  vi.spyOn(api, 'getReadingLists').mockResolvedValue({ lists: [summary({
    length: 'full', total: 409, read: 34, next: { bookId: 77, label: 'Avengers #12' },
  })] })
  show()
  expect(await screen.findByText('34 of 409 read')).toBeInTheDocument()
  // What you have of it is the list page's to say.
  expect(screen.queryByText(/missing/)).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Continue · Avengers #12' })).toHaveAttribute('href', '/read/77')
})

test('a list read to the end says so', async () => {
  vi.spyOn(api, 'getReadingLists').mockResolvedValue({ lists: [summary({ read: 92 })] })
  show()
  expect(await screen.findByText('Finished')).toBeInTheDocument()
})

// "It's difficult to distinguish the finished ones from the unread ones."
test('the shelf is grouped under Reading, Not started and Finished, the finished greyed out', async () => {
  vi.spyOn(api, 'getReadingLists').mockResolvedValue({ lists: [
    summary({ id: 1, slug: 'done', name: 'Done', years: '1991', read: 92 }),
    summary({ id: 2, slug: 'later', name: 'Later', years: '2012–2016' }),
    summary({ id: 5, slug: 'reading', name: 'Reading now', years: '2020', read: 10 }),
  ] })
  show()
  await screen.findByRole('link', { name: 'Reading now' })
  expect(screen.getAllByRole('heading', { level: 2, name: /^(Reading|Not started|Finished)$/ }).map((h) => h.textContent))
    .toEqual(['Reading', 'Not started', 'Finished'])
  const group = (name: string) => within(screen.getByRole('list', { name })).getAllByRole('link').map((l) => l.textContent)
  expect(group('Reading')).toEqual(['Reading now'])
  expect(group('Not started')).toEqual(['Later'])
  expect(group('Finished')).toEqual(['Done'])
  expect(screen.getByRole('link', { name: 'Done' }).closest('li')).toHaveClass('list-shelf__item--finished')
  expect(screen.getByRole('link', { name: 'Later' }).closest('li')).not.toHaveClass('list-shelf__item--finished')
})

// One group is the whole shelf, and a heading over it says nothing.
test('a shelf all in one group has no heading', async () => {
  vi.spyOn(api, 'getReadingLists').mockResolvedValue({ lists: [summary(), summary({ id: 2, slug: 'later', name: 'Later' })] })
  show()
  await screen.findByRole('link', { name: 'Later' })
  expect(screen.queryByRole('heading', { name: 'Not started' })).not.toBeInTheDocument()
})

test('each universe has a tab, Marvel first, and opens on the stories you are in, then the order they came out, finished last', async () => {
  vi.spyOn(api, 'getReadingLists').mockResolvedValue({ lists: [
    summary({ id: 1, slug: 'done', name: 'Done', years: '1991', read: 92 }),
    summary({ id: 2, slug: 'later', name: 'Later', years: '2012–2016' }),
    summary({ id: 3, slug: 'earlier', name: 'Earlier', years: '2006' }),
    summary({ id: 4, slug: 'crisis', name: 'Crisis', universe: 'DC Comics', years: '1985' }),
    summary({ id: 5, slug: 'reading', name: 'Reading now', years: '2020', read: 10 }),
  ] })
  show()
  await screen.findByRole('link', { name: 'Reading now' })
  const tabs = screen.getAllByRole('tab')
  expect(tabs.map((t) => t.textContent)).toEqual(['Marvel', 'DC Comics'])
  expect(tabs[0]).toHaveAttribute('aria-selected', 'true')
  // The rows' names, in order, whichever group each sits in.
  const shelf = () => [...document.querySelectorAll('.list-shelf__name')].map((h) => h.textContent)
  expect(shelf()).toEqual(['Reading now', 'Earlier', 'Later', 'Done'])

  fireEvent.click(tabs[1])
  expect(shelf()).toEqual(['Crisis'])
  expect(screen.getByRole('tab', { name: 'DC Comics' })).toHaveAttribute('aria-selected', 'true')
})

test('a Star Wars list gets a tab of its own, after Marvel and DC', async () => {
  vi.spyOn(api, 'getReadingLists').mockResolvedValue({ lists: [
    summary({ id: 6, slug: 'bounty', name: 'War of the Bounty Hunters', universe: 'Star Wars', years: '2021' }),
    summary({ id: 4, slug: 'crisis', name: 'Crisis', universe: 'DC Comics', years: '1985' }),
    summary({ id: 1, slug: 'later', name: 'Later', years: '2012–2016' }),
  ] })
  show()
  await screen.findByRole('link', { name: 'Later' })
  expect(screen.getByRole('tablist', { name: 'Universe' })).toBeInTheDocument()
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Marvel', 'DC Comics', 'Star Wars'])
})

test('the shelf opens on the default universe\'s tab', async () => {
  vi.spyOn(api, 'getSettings').mockResolvedValue({
    downloadConcurrency: 1, comicVineApiKey: '', hidePageBar: false, followingLayout: 'covers',
    defaultUniverse: 'DC Comics', starWarsTitles: [],
  })
  vi.spyOn(api, 'getUniverses').mockResolvedValue({ universes: [{ name: 'DC Comics', count: 1 }, { name: 'Marvel', count: 5 }] })
  vi.spyOn(api, 'getReadingLists').mockResolvedValue({ lists: [
    summary({ id: 4, slug: 'crisis', name: 'Crisis', universe: 'DC Comics', years: '1985' }),
    summary({ id: 1, slug: 'later', name: 'Later', years: '2012–2016' }),
  ] })
  show()
  await waitFor(() => expect(screen.getByRole('tab', { name: 'DC Comics' })).toHaveAttribute('aria-selected', 'true'))
  expect(screen.getByRole('link', { name: 'Crisis' })).toBeInTheDocument()
})

test('no lists says so rather than drawing nothing', async () => {
  vi.spyOn(api, 'getReadingLists').mockResolvedValue({ lists: [] })
  show()
  expect(await screen.findByText('No reading lists yet.')).toBeInTheDocument()
})

// --- Best of ---------------------------------------------------------------------------

/** A character's best stories as the shelf is handed them, counted in stories. */
const bestOf = (over: Partial<ApiReadingListSummary> = {}) => summary({
  id: 1001, slug: 'best-of-spider-man', name: 'Best of Spider-Man', years: '1962–2018',
  description: 'Picked from 10 published rankings, each story told in full.',
  size: { core: 165, full: 165 }, total: 165, stories: { total: 30, read: 0 }, ...over,
})

// "Best of should be its own tab, otherwise it will get lost in the reading lists."
test('the best-ofs have a tab of their own after the universes, and are not among the lists', async () => {
  vi.spyOn(api, 'getReadingLists').mockResolvedValue({ lists: [
    summary({ id: 2, slug: 'later', name: 'Later', years: '2012–2016' }),
    bestOf({ universe: 'DC Comics', id: 1002, slug: 'best-of-batman', name: 'Best of Batman' }),
    bestOf(),
    summary({ id: 4, slug: 'crisis', name: 'Crisis', universe: 'DC Comics', years: '1985' }),
  ] })
  show()
  await screen.findByRole('link', { name: 'Later' })
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Marvel', 'DC Comics', 'Best of'])
  expect(screen.queryByRole('link', { name: /Best of/ })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('tab', { name: 'DC Comics' }))
  expect(screen.queryByRole('link', { name: /Best of/ })).not.toBeInTheDocument()

  // Every universe's, in the order the tabs go.
  fireEvent.click(screen.getByRole('tab', { name: 'Best of' }))
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Best of Spider-Man', 'Best of Batman'])
  expect(screen.getByRole('link', { name: 'Best of Spider-Man' })).toHaveAttribute('href', '/lists/best-of-spider-man')
  expect(screen.getAllByText('1962–2018 · 30 stories · 165 issues')).toHaveLength(2)
})

test('a best-of counts the stories you have finished', async () => {
  vi.spyOn(api, 'getReadingLists').mockResolvedValue({ lists: [bestOf({ read: 14, stories: { total: 30, read: 2 } })] })
  show()
  expect(await screen.findByText('2 of 30 stories read')).toBeInTheDocument()
})
