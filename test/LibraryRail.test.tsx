import { test, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import LibraryRail from '../src/components/LibraryRail'
import { api } from '../src/api'

function show(includeRead?: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><LibraryRail includeRead={includeRead} /></MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(api, 'getUniverses').mockResolvedValue({ universes: [] })
  vi.spyOn(api, 'getEditions').mockResolvedValue({ editions: [] })
  vi.spyOn(api, 'getReadStates').mockResolvedValue({
    readStates: [{ name: 'unread', count: 2 }, { name: 'read', count: 1 }],
  } as never)
  vi.spyOn(api, 'getArcs').mockResolvedValue({ arcs: [] })
  vi.spyOn(api, 'getFollows').mockResolvedValue({ follows: [] })
  vi.spyOn(api, 'getReadingLists').mockResolvedValue({ lists: [] })
})

test('the shelf rail offers Unread and no Read', async () => {
  show()
  expect(await screen.findByRole('button', { name: 'Unread' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Read' })).toBeNull()
})

test('a rail asked to include Read offers it', async () => {
  show(true)
  expect(await screen.findByRole('button', { name: 'Read' })).toBeInTheDocument()
})

test('the rail opens the reading lists when there are any', async () => {
  vi.spyOn(api, 'getReadingLists').mockResolvedValue({ lists: [{
    id: 1, slug: 'hickmans-avengers', name: "Hickman's Avengers", universe: 'Marvel', years: null,
    description: null, cover: null, size: { core: 92, full: 92 }, length: 'core', total: 92, read: 0, stories: null, next: null,
  }] })
  show()
  expect(await screen.findByRole('link', { name: 'Reading Lists' })).toHaveAttribute('href', '/lists')
})

// --- on a phone ----------------------------------------------------------------
// The rail stacks above the shelf there, and unfolded it fills the first screen, so it
// folds to one bar that says what you are looking at. jsdom applies no media queries;
// these test the bar, and styles.css decides which width shows it.

function showWith(props: Parameters<typeof LibraryRail>[0], at = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}><LibraryRail {...props} /></MemoryRouter>
    </QueryClientProvider>,
  )
}

test('the folded rail names the universe and status you are looking at', async () => {
  vi.spyOn(api, 'getUniverses').mockResolvedValue({ universes: [{ name: 'Marvel', count: 3 }] })
  showWith({ activeUniverse: 'Marvel', activeStatus: 'unread', onUniverse: vi.fn(), onStatus: vi.fn() })
  const bar = await screen.findByRole('button', { name: /^Marvel · Unread/ })
  expect(bar).toHaveAttribute('aria-expanded', 'false')
})

test('on a shelf the folded rail names the shelf', async () => {
  vi.spyOn(api, 'getFollows').mockResolvedValue({ follows: [{}] } as never)
  showWith({}, '/following')
  expect(await screen.findByRole('button', { name: /^Following/ })).toBeInTheDocument()
})

test('the folded rail opens, and choosing from it folds it again', async () => {
  const onStatus = vi.fn()
  showWith({ onStatus })
  const bar = await screen.findByRole('button', { name: /Filters/ })
  fireEvent.click(bar)
  expect(bar).toHaveAttribute('aria-expanded', 'true')
  fireEvent.click(await screen.findByRole('button', { name: 'Unread' }))
  expect(onStatus).toHaveBeenCalledWith('unread')
  expect(bar).toHaveAttribute('aria-expanded', 'false')
})
