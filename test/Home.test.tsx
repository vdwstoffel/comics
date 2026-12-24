import { test, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import Home from '../src/pages/Home'
import { api } from '../src/api'
import type { ApiFollow, ApiLibraryBook } from '../src/api'

/** A comic on the shelf of edition `run`, which is also what a volume follow names. */
const book = (id: number, run: number, name: string, number: string, comicvineId: number | null = null): ApiLibraryBook => ({
  id, editionId: run, editionName: name, seriesName: name, arcs: [], title: null, number,
  pageCount: 20, comicinfoSynced: false, readState: 'unread', percent: 0, addedAt: '2026-01-01T00:00:00.000Z', comicvineId,
  shelfKey: `edition:${run}`, shelfName: name, shelfVolumeId: null, shelfEditionId: run,
})

const run = (refId: number, name: string, lastReadAt: string | null, state: ApiFollow['state'] = 'supplied'): ApiFollow =>
  ({ kind: 'volume', refId, name, state, lastReadAt })

const CAUGHT_UP = {
  kind: 'volume' as const, refId: 1, name: 'Iron Man', state: 'caught-up' as const,
  edition: { name: 'Iron Man (2020)', seriesName: 'Iron Man', cvName: 'Iron Man', cvStartYear: 2020 },
}

function solicited(headline: string, week: string, coverUrl: string | null) {
  return {
    publishers: [{
      name: 'Marvel',
      weeks: [{
        week,
        issues: [{
          sourceId: headline, headline, seriesName: 'Iron Man', number: '16',
          releaseDate: week, coverUrl, siteUrl: 'https://example.test', creators: null,
        }],
      }],
    }],
  }
}

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/']}><Home /></MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(api, 'getLibraryBooks').mockResolvedValue({ books: [] })
  vi.spyOn(api, 'getFollows').mockResolvedValue({ follows: [] })
  vi.spyOn(api, 'getUpcoming').mockResolvedValue({ publishers: [] })
  vi.spyOn(api, 'getStoryLines').mockResolvedValue({ lines: {} })
})

/** The Continue reading row's cover links, in the order drawn. */
const covers = () => [...document.querySelectorAll('.volume-tile__cover')].map((a) => a.getAttribute('aria-label'))

test('what you follow that is out, the one you read last first, each opening its next comic\'s page', async () => {
  vi.spyOn(api, 'getLibraryBooks').mockResolvedValue({
    books: [book(10, 1, 'Batman', '42'), book(11, 1, 'Batman', '43'), book(20, 2, 'Venom', '5'), book(40, 3, 'Carnage', '1')],
  })
  vi.spyOn(api, 'getFollows').mockResolvedValue({
    follows: [run(1, 'Batman', '2026-12-01T00:00:00.000Z'), run(2, 'Venom', '2026-12-05T00:00:00.000Z')],
  })
  show()
  // The comic's page in its run, not the reader.
  expect(await screen.findByRole('link', { name: 'Venom #5' })).toHaveAttribute('href', '/edition/2?issue=book-20')
  // Carnage is not followed, so it is not here.
  expect(covers()).toEqual(['Venom #5', 'Batman #42'])
})

test('a reading list is one tile across its series, opening its next comic\'s page', async () => {
  vi.spyOn(api, 'getLibraryBooks').mockResolvedValue({
    books: [book(30, 1, 'King in Black', '3', 503), book(31, 2, 'Venom', '31', 504)],
  })
  vi.spyOn(api, 'getFollows').mockResolvedValue({
    follows: [{
      kind: 'list', refId: 9, name: 'King in Black', state: 'supplied', lastReadAt: '2026-12-05T00:00:00.000Z',
      list: { slug: 'king-in-black', issueIds: [503, 504] },
    }],
  })
  show()
  expect(await screen.findByRole('link', { name: 'King in Black: King in Black #3' })).toHaveAttribute('href', '/edition/1?issue=book-30')
  expect(screen.getByRole('link', { name: 'King in Black' })).toHaveAttribute('href', '/lists/king-in-black')
  expect(covers()).toHaveLength(1)
})

test('a run whose next issue is out and not posted carries its Find, as on Following', async () => {
  vi.spyOn(api, 'getFollows').mockResolvedValue({
    follows: [{
      ...run(1, 'Iron Man', null, 'wanted'),
      want: { id: 2, number: '7', name: null, seriesName: 'Iron Man', coverDate: null }, queued: false,
    }],
  })
  show()
  expect(await screen.findByText(/#7 is out — not posted yet/)).toBeInTheDocument()
})

test('following nothing points you at the library', async () => {
  show()
  expect(await screen.findByText(/Not following anything yet/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Library' })).toHaveAttribute('href', '/library')
})

test('with nothing you follow out, it says so', async () => {
  vi.spyOn(api, 'getFollows').mockResolvedValue({ follows: [CAUGHT_UP] })
  show()
  expect(await screen.findByText('Nothing you follow has an issue out right now.')).toBeInTheDocument()
})

test('a followed run out next Wednesday is under Coming Wednesday', async () => {
  vi.spyOn(api, 'getFollows').mockResolvedValue({ follows: [CAUGHT_UP] })
  vi.spyOn(api, 'getUpcoming').mockResolvedValue(solicited('Iron Man (2020) #16', '2026-12-09', 'https://cv/im16.jpg'))
  show()
  expect(await screen.findByRole('heading', { name: 'Coming Wednesday' })).toBeInTheDocument()
  expect(screen.getByText('9 Dec 2026')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Following →' })).toHaveAttribute('href', '/following?tab=coming')
})

test('a follow out in a later week is left to Following', async () => {
  vi.spyOn(api, 'getFollows').mockResolvedValue({
    follows: [CAUGHT_UP, { ...CAUGHT_UP, refId: 2, name: 'Thor', edition: { name: 'Thor (2020)', seriesName: 'Thor', cvName: 'Thor', cvStartYear: 2020 } }],
  })
  // Iron Man is out next Wednesday; Thor the week after.
  vi.spyOn(api, 'getUpcoming').mockResolvedValue({
    publishers: [{
      name: 'Marvel',
      weeks: [
        { week: '2026-12-09', issues: [{ sourceId: 'im', headline: 'Iron Man (2020) #16', seriesName: 'Iron Man', number: '16', releaseDate: '2026-12-09', coverUrl: 'https://cv/im.jpg', siteUrl: 'https://example.test', creators: null }] },
        { week: '2026-12-16', issues: [{ sourceId: 'thor', headline: 'Thor (2020) #16', seriesName: 'Thor', number: '16', releaseDate: '2026-12-16', coverUrl: 'https://cv/thor.jpg', siteUrl: 'https://example.test', creators: null }] },
      ],
    }],
  })
  show()
  expect(await screen.findByText('Iron Man')).toBeInTheDocument()
  expect(screen.queryByText('Thor')).toBeNull()
})

test('Coming Wednesday is left out when nothing you follow is out then', async () => {
  vi.spyOn(api, 'getFollows').mockResolvedValue({ follows: [CAUGHT_UP] })
  show()
  await screen.findByText('Nothing you follow has an issue out right now.')
  expect(screen.queryByRole('heading', { name: 'Coming Wednesday' })).toBeNull()
})
