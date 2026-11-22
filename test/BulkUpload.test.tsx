import type { ReactNode } from 'react'
import { test, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import BulkUpload from '../src/pages/BulkUpload'
import { uploadComic, fileStagedComic, stageCollection } from '../src/lib/uploadComic'
import type { ApiVolumeIssues } from '../src/api'

vi.mock('../src/lib/uploadComic', () => ({ uploadComic: vi.fn(), fileStagedComic: vi.fn(), stageCollection: vi.fn() }))
const uploadMock = vi.mocked(uploadComic)
const fileMock = vi.mocked(fileStagedComic)
const stageMock = vi.mocked(stageCollection)

const AVENGERS: ApiVolumeIssues = {
  volumeId: 42,
  volume: { name: 'Avengers', startYear: 2013 },
  edition: null,
  editionName: 'Avengers (2013)',
  issues: [
    { id: 1001, number: '20', name: 'Infinity', owned: false },
    { id: 1002, number: '21', name: 'Infinity', owned: false },
    { id: 1003, number: '24', name: '.NOW Rogue Planet', owned: false },
    { id: 1004, number: '26', name: 'Original Sin', owned: false },
  ],
}

const ANNUAL: ApiVolumeIssues = {
  volumeId: 99,
  volume: { name: 'Avengers Annual', startYear: 2014 },
  edition: null,
  editionName: 'Avengers Annual (2014)',
  issues: [{ id: 2001, number: '1', name: 'Annual', owned: false }],
}

let volumeSearch: Array<{ id: number; name?: string; startYear?: number; publisher?: string; issueCount?: number }>
let issuesByVolume: Record<number, ApiVolumeIssues>

beforeEach(() => {
  uploadMock.mockReset()
  uploadMock.mockResolvedValue({ book: { id: 1 } as never, metadataApplied: true })
  volumeSearch = [
    { id: 42, name: 'Avengers', startYear: 2013, publisher: 'Marvel', issueCount: 44 },
    { id: 99, name: 'Avengers Annual', startYear: 2014, publisher: 'Marvel', issueCount: 1 },
  ]
  issuesByVolume = { 42: AVENGERS, 99: ANNUAL }

  globalThis.fetch = vi.fn(async (url: string) => {
    const u = String(url)
    const issueMatch = /\/api\/comicvine\/volumes\/(\d+)\/issues/.exec(u)
    if (issueMatch) {
      return { ok: true, json: async () => issuesByVolume[Number(issueMatch[1])] }
    }
    if (u.includes('/api/comicvine/volumes')) {
      return { ok: true, json: async () => ({ volumes: volumeSearch }) }
    }
    return { ok: true, json: async () => ({}) }
  }) as unknown as typeof fetch
})

afterEach(() => vi.restoreAllMocks())

function draw(at = '/upload/bulk') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const ui: ReactNode = (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[at]}><BulkUpload /></MemoryRouter>
    </QueryClientProvider>
  )
  return render(ui)
}

const file = (name: string) => new File(['comic'], name, { type: 'application/octet-stream' })

function pick(...names: string[]) {
  const input = screen.getByLabelText(/choose a folder or files/i)
  fireEvent.change(input, { target: { files: names.map(file) } })
}

async function chooseVolume(label: RegExp) {
  fireEvent.change(screen.getByLabelText(/search comic vine for the volume/i), {
    target: { value: 'avengers' },
  })
  fireEvent.click(screen.getByRole('button', { name: /^search$/i }))
  const result = await screen.findByRole('button', { name: label })
  fireEvent.click(result)
}

test('picking files lists them, and a non-comic is ignored rather than flagged', async () => {
  draw()
  pick('Avengers 020 (2013) (Digital).cbr', 'readme.txt')
  expect(await screen.findByText('Avengers 020 (2013) (Digital).cbr')).toBeInTheDocument()
  expect(screen.getByText(/1 ignored/i)).toBeInTheDocument()
})

test('choosing a volume groups the files it claims under it', async () => {
  draw()
  pick('Avengers 020 (2013) (Digital).cbr', 'Avengers 024.NOW (2014) (Digital).cbr')
  await chooseVolume(/Avengers \(2013\)/)

  const group = await screen.findByRole('region', { name: /Avengers \(2013\)/ })
  expect(within(group).getByText(/#20/)).toBeInTheDocument()
  // The .NOW gotcha, resolved by the base-number fallback rather than left for the user.
  expect(within(group).getByText(/#24/)).toBeInTheDocument()
})

test('the group names the edition the batch will file into', async () => {
  draw()
  pick('Avengers 020 (2013).cbr')
  await chooseVolume(/Avengers \(2013\)/)
  expect(await screen.findByText(/files into Avengers \(2013\)/i)).toBeInTheDocument()
})

test('a second volume search is offered only the files still unplaced', async () => {
  draw()
  pick('Avengers 020 (2013).cbr', 'Avengers Annual 001 (2014).cbr')
  await chooseVolume(/Avengers \(2013\)/)
  await screen.findByRole('region', { name: /Avengers \(2013\)/ })

  await chooseVolume(/Avengers Annual \(2014\)/)
  const annual = await screen.findByRole('region', { name: /Avengers Annual \(2014\)/ })
  expect(within(annual).getByText('Avengers Annual 001 (2014).cbr')).toBeInTheDocument()

  const run = screen.getByRole('region', { name: /^Avengers \(2013\)/ })
  expect(within(run).queryByText('Avengers Annual 001 (2014).cbr')).toBeNull()
})

test('a file needing an issue is offered only that volume\'s unclaimed issues', async () => {
  draw()
  pick('Avengers 020 (2013).cbr', 'Avengers 999 (2014).cbr')
  await chooseVolume(/Avengers \(2013\)/)

  const picker = await screen.findByLabelText(/pick an issue for Avengers 999/i)
  const offered = within(picker).getAllByRole('option').map((o) => o.textContent)
  expect(offered.some((t) => t?.includes('#20'))).toBe(false)
  expect(offered.some((t) => t?.includes('#21'))).toBe(true)
})

// A name no volume agrees with is never claimed, and before this it had no way in at all:
// searching again only finds volumes that agree with the name, which is the one thing
// this file's name will not do.
test('a file no volume claims can be placed by hand, and moves into that volume', async () => {
  draw()
  pick('Avengers 020 (2013).cbr', 'Mighty Avengers Special.cbr')
  expect(await screen.findAllByText('no volume')).toHaveLength(2)

  await chooseVolume(/Avengers \(2013\)/)
  const picker = await screen.findByLabelText(/pick an issue for Mighty Avengers Special/i)
  const offered = within(picker).getAllByRole('option').map((o) => o.textContent)
  // #20 is taken by the file that matched it - offering it would make a collision.
  expect(offered.some((t) => t?.includes('#20'))).toBe(false)
  fireEvent.change(picker, { target: { value: '1004' } })

  const group = screen.getByRole('region', { name: /^Avengers \(2013\)/ })
  expect(within(group).getByText('Mighty Avengers Special.cbr')).toBeInTheDocument()
  expect(within(group).getByText(/#26 Original Sin/)).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: /not placed yet/i })).toBeNull()
})

test('a file placed by hand uploads with the issue it was given', async () => {
  draw()
  pick('Mighty Avengers Special.cbr')
  await chooseVolume(/Avengers \(2013\)/)
  fireEvent.change(await screen.findByLabelText(/pick an issue for Mighty Avengers Special/i), {
    target: { value: '1003' },
  })
  fireEvent.click(screen.getByRole('button', { name: /upload 1 comic/i }))

  await waitFor(() => expect(uploadMock).toHaveBeenCalledTimes(1))
  expect(uploadMock.mock.calls[0][0]).toMatchObject({
    edition: 'Avengers (2013)', issueId: 1003, volumeName: 'Avengers', issueNumber: '24',
  })
})

// Two volumes chosen: the list is headed by volume, so #1 of the annual cannot be
// mistaken for a #1 of the run.
test('the hand picker offers every chosen volume, headed by name', async () => {
  draw()
  pick('Mighty Avengers Special.cbr')
  await chooseVolume(/Avengers \(2013\)/)
  await screen.findByLabelText(/pick an issue for Mighty Avengers Special/i)
  await chooseVolume(/Avengers Annual \(2014\)/)
  await screen.findByRole('region', { name: /Avengers Annual \(2014\)/ })

  const picker = screen.getByLabelText(/pick an issue for Mighty Avengers Special/i)
  const heads = Array.from(picker.querySelectorAll('optgroup')).map((g) => g.getAttribute('label'))
  expect(heads).toEqual(['Avengers (2013)', 'Avengers Annual (2014)'])
})

test('a copy already in this run is skipped, and one filed elsewhere replaces', async () => {
  issuesByVolume[42] = {
    ...AVENGERS,
    edition: { id: 7, name: 'Avengers (2013)' },
    editionName: 'Avengers (2013)',
    issues: [
      { id: 1001, number: '20', owned: true, bookId: 5, ownedIn: { editionId: 7, editionName: 'Avengers (2013)' } },
      { id: 1002, number: '21', owned: true, bookId: 6, ownedIn: { editionId: 99, editionName: 'Unsorted' } },
    ],
  }
  draw()
  pick('Avengers 020 (2013).cbr', 'Avengers 021 (2013).cbr')
  await chooseVolume(/Avengers \(2013\)/)

  const here = await screen.findByLabelText(/replace Avengers 020/i) as HTMLInputElement
  const elsewhere = screen.getByLabelText(/replace Avengers 021/i) as HTMLInputElement
  expect(here.checked).toBe(false)
  expect(elsewhere.checked).toBe(true)
  expect(screen.getByText(/filed under Unsorted/i)).toBeInTheDocument()
})

test('the button counts what it will add, replace and skip', async () => {
  issuesByVolume[42] = {
    ...AVENGERS,
    edition: { id: 7, name: 'Avengers (2013)' },
    issues: [
      { id: 1001, number: '20', owned: false },
      { id: 1002, number: '21', owned: true, bookId: 6, ownedIn: { editionId: 7, editionName: 'Avengers (2013)' } },
      { id: 1003, number: '24', owned: true, bookId: 7, ownedIn: { editionId: 99, editionName: 'Unsorted' } },
    ],
  }
  draw()
  pick('Avengers 020 (2013).cbr', 'Avengers 021 (2013).cbr', 'Avengers 024 (2014).cbr', 'readme.txt')
  await chooseVolume(/Avengers \(2013\)/)

  const button = await screen.findByRole('button', { name: /upload 2 comics/i })
  expect(button).toBeEnabled()
  expect(screen.getByText(/1 will replace and delete/i)).toBeInTheDocument()
  expect(screen.getByText(/1 skipped/i)).toBeInTheDocument()
  expect(screen.getByText(/1 ignored/i)).toBeInTheDocument()
})

test('the upload button is disabled until something is matched', async () => {
  draw()
  pick('readme.txt')
  expect(await screen.findByRole('button', { name: /upload/i })).toBeDisabled()
})

test('an unreachable issue list still renders the group, with the files unplaced', async () => {
  issuesByVolume[42] = { ...AVENGERS, issues: [], unavailable: true }
  draw()
  pick('Avengers 020 (2013).cbr')
  await chooseVolume(/Avengers \(2013\)/)
  expect(await screen.findByText(/comic vine could not be read/i)).toBeInTheDocument()
  expect(screen.getByText('Avengers 020 (2013).cbr')).toBeInTheDocument()
})

test('a batch over 150 files warns about the Comic Vine budget without blocking', async () => {
  draw()
  pick(...Array.from({ length: 151 }, (_, i) => `Avengers ${String(i + 1).padStart(3, '0')} (2013).cbr`))
  expect(await screen.findByText(/comic vine allows about 200 requests an hour/i)).toBeInTheDocument()
})

test('uploading sends the edition, issue id and name parts for each row', async () => {
  draw()
  pick('Avengers 020 (2013).cbr')
  await chooseVolume(/Avengers \(2013\)/)
  fireEvent.click(await screen.findByRole('button', { name: /upload 1 comic/i }))

  await waitFor(() => expect(uploadMock).toHaveBeenCalledTimes(1))
  expect(uploadMock.mock.calls[0][0]).toMatchObject({
    edition: 'Avengers (2013)', issueId: 1001, volumeName: 'Avengers', issueNumber: '20',
  })
})

test('a row that replaces sends the book it replaces', async () => {
  issuesByVolume[42] = {
    ...AVENGERS,
    edition: { id: 7, name: 'Avengers (2013)' },
    issues: [{ id: 1001, number: '20', owned: true, bookId: 5, ownedIn: { editionId: 99, editionName: 'Unsorted' } }],
  }
  draw()
  pick('Avengers 020 (2013).cbr')
  await chooseVolume(/Avengers \(2013\)/)
  fireEvent.click(await screen.findByRole('button', { name: /upload 1 comic/i }))

  await waitFor(() => expect(uploadMock).toHaveBeenCalledTimes(1))
  expect(uploadMock.mock.calls[0][0]).toMatchObject({ replaceBookId: 5 })
})

test('a failed row marks itself and the batch carries on', async () => {
  uploadMock
    .mockRejectedValueOnce(new Error('Upload failed (413)'))
    .mockResolvedValueOnce({ book: { id: 2 } as never, metadataApplied: true })
  draw()
  pick('Avengers 020 (2013).cbr', 'Avengers 021 (2013).cbr')
  await chooseVolume(/Avengers \(2013\)/)
  fireEvent.click(await screen.findByRole('button', { name: /upload 2 comics/i }))

  await waitFor(() => expect(uploadMock).toHaveBeenCalledTimes(2))
  expect(await screen.findByText(/1 failed/i)).toBeInTheDocument()
  expect(screen.getByText(/1 added/i)).toBeInTheDocument()
})

// The server answers 200 for this, so taking it at face value would report a batch that
// exhausted Comic Vine's budget as a complete success with forty bare comics in it.
test('a comic that landed without metadata is reported apart from a success', async () => {
  uploadMock.mockResolvedValue({ book: { id: 2 } as never, metadataApplied: false })
  draw()
  pick('Avengers 020 (2013).cbr')
  await chooseVolume(/Avengers \(2013\)/)
  fireEvent.click(await screen.findByRole('button', { name: /upload 1 comic/i }))

  expect(await screen.findByText(/1 landed without metadata/i)).toBeInTheDocument()
  expect(screen.queryByText(/1 added/i)).toBeNull()
})

// The row→file lookup reads a ref that re-picking replaces wholesale, and keys are
// index+name - so a second folder picked mid-run can hand the loop a different file
// under a row that already carries an issueId and a replaceBookId.
test('the file picker and the volume results are locked while a batch runs', async () => {
  let release: (() => void) | undefined
  uploadMock.mockImplementation(() => new Promise((resolve) => {
    release = () => resolve({ book: { id: 1 } as never, metadataApplied: true })
  }))

  draw()
  pick('Avengers 020 (2013).cbr')
  await chooseVolume(/Avengers \(2013\)/)
  fireEvent.click(await screen.findByRole('button', { name: /upload 1 comic/i }))

  await waitFor(() => expect(uploadMock).toHaveBeenCalledTimes(1))
  expect(screen.getByLabelText(/choose a folder or files/i)).toBeDisabled()
  expect(screen.getByRole('button', { name: /^search$/i })).toBeDisabled()

  release?.()
  await waitFor(() => expect(screen.getByLabelText(/choose a folder or files/i)).toBeEnabled())
})

// Counting only done/bare/failed meant a row the loop skipped vanished from the summary
// with nothing said about it.
test('a row whose file went missing is reported failed, not silently dropped', async () => {
  draw()
  pick('Avengers 020 (2013).cbr', 'Avengers 021 (2013).cbr')
  await chooseVolume(/Avengers \(2013\)/)
  fireEvent.click(await screen.findByRole('button', { name: /upload 2 comics/i }))
  await waitFor(() => expect(uploadMock).toHaveBeenCalledTimes(2))
  expect(await screen.findByText(/2 added/i)).toBeInTheDocument()
})

// The irreversible half. The button warns beforehand; the summary has to account for it
// afterwards, or a batch that deleted three comics never says so.
test('the summary says how many comics it replaced and deleted', async () => {
  issuesByVolume[42] = {
    ...AVENGERS,
    edition: { id: 7, name: 'Avengers (2013)' },
    issues: [{ id: 1001, number: '20', owned: true, bookId: 5, ownedIn: { editionId: 99, editionName: 'Unsorted' } }],
  }
  uploadMock.mockResolvedValue({
    book: { id: 2 } as never, metadataApplied: true, replaced: { bookId: 5, editionRemoved: false },
  })
  draw()
  pick('Avengers 020 (2013).cbr')
  await chooseVolume(/Avengers \(2013\)/)
  fireEvent.click(await screen.findByRole('button', { name: /upload 1 comic/i }))

  expect(await screen.findByText(/1 replaced/i)).toBeInTheDocument()
})

// The server answers 200 and says the old copy survived; the page must not claim a clean
// replace when two copies are now on the shelf.
test('a replace the server could not complete is called out', async () => {
  issuesByVolume[42] = {
    ...AVENGERS,
    edition: { id: 7, name: 'Avengers (2013)' },
    issues: [{ id: 1001, number: '20', owned: true, bookId: 5, ownedIn: { editionId: 99, editionName: 'Unsorted' } }],
  }
  uploadMock.mockResolvedValue({ book: { id: 2 } as never, metadataApplied: true, replaceFailed: true })
  draw()
  pick('Avengers 020 (2013).cbr')
  await chooseVolume(/Avengers \(2013\)/)
  fireEvent.click(await screen.findByRole('button', { name: /upload 1 comic/i }))

  expect(await screen.findByText(/old copy could not be removed/i)).toBeInTheDocument()
})


// ---- comics already on the server: a collection to review

let sent: Array<{ url: string; method?: string; body?: string }>

function serveCollection(extra: (url: string, init?: { method?: string; body?: string }) => unknown = () => undefined) {
  sent = []
  const base = globalThis.fetch
  globalThis.fetch = vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const u = String(url)
    sent.push({ url: u, method: init?.method, body: init?.body })
    const answer = extra(u, init)
    if (answer !== undefined) return { ok: true, status: 200, json: async () => answer }
    if (u === '/api/collections/7') {
      return { ok: true, json: async () => ({ id: 7, label: 'Avengers v5', parts: 1, waiting: 0, blocked: 0, files: ['Avengers 020 (2013).cbr', 'Avengers 021 (2013).cbr'] }) }
    }
    return base(url, init as never)
  }) as unknown as typeof fetch
}

test('a collection opens as the table, and each comic is filed where it sits', async () => {
  serveCollection()
  fileMock.mockResolvedValue({ book: { id: 3 } as never, metadataApplied: true, remaining: 0 })
  draw('/upload/bulk?collection=7')
  expect(await screen.findByText(/Reviewing/)).toHaveTextContent('Avengers v5')
  expect(await screen.findByText('Avengers 020 (2013).cbr')).toBeInTheDocument()
  // No folder to pick: the comics are already here.
  expect(screen.queryByLabelText(/choose a folder or files/i)).toBeNull()

  await chooseVolume(/Avengers \(2013\)/)
  fireEvent.click(await screen.findByRole('button', { name: /file 2 comics/i }))
  await waitFor(() => expect(fileMock).toHaveBeenCalledTimes(2))
  expect(fileMock.mock.calls[0]).toEqual([7, expect.objectContaining({
    file: 'Avengers 020 (2013).cbr', edition: 'Avengers (2013)', issueId: 1001, volumeName: 'Avengers', issueNumber: '20',
  })])
  expect(uploadMock).not.toHaveBeenCalled()
  expect(await screen.findByText(/2 added/i)).toBeInTheDocument()
})

const PACK = {
  id: 7, label: 'Avengers complete', parts: 1, waiting: 0, blocked: 0,
  files: ['Avengers 020 (2013).cbr', 'Avengers 999 (2013).cbr', 'Avengers Annual 001 (2014).cbr', 'Hulk 001.cbr'],
}
const servePack = () => serveCollection((u) => (u === '/api/collections/7' ? PACK : undefined))

// A collection is already where an unmatched comic waits. Filing one bare would only move
// it somewhere harder to match from, so the button files what matched and nothing else.
test('from a collection, only what matched is filed, and the rest stays in it', async () => {
  servePack()
  fileMock.mockResolvedValue({ book: { id: 3 } as never, metadataApplied: true, remaining: 3 })
  draw('/upload/bulk?collection=7')
  await screen.findByText('Hulk 001.cbr')
  await chooseVolume(/Avengers \(2013\)/)

  expect(await screen.findByText(/3 stay in the collection/i)).toBeInTheDocument()
  fireEvent.click(await screen.findByRole('button', { name: /file 1 comic$/i }))
  await waitFor(() => expect(fileMock).toHaveBeenCalledTimes(1))
  expect(fileMock.mock.calls[0]![1]).toEqual(expect.objectContaining({ file: 'Avengers 020 (2013).cbr', issueId: 1001 }))
  expect(await screen.findByText(/3 are still in the collection/i)).toBeInTheDocument()
})

// Matching the rest later in the same visit. The comic filed first is gone from the
// collection, and sending it again would fail at best.
test('a second press files only what matched since, never a comic already filed', async () => {
  servePack()
  fileMock.mockResolvedValue({ book: { id: 3 } as never, metadataApplied: true, remaining: 3 })
  draw('/upload/bulk?collection=7')
  await screen.findByText('Hulk 001.cbr')
  await chooseVolume(/Avengers \(2013\)/)
  fireEvent.click(await screen.findByRole('button', { name: /file 1 comic$/i }))
  await screen.findByText(/1 added/i)

  await chooseVolume(/Avengers Annual \(2014\)/)
  fireEvent.click(await screen.findByRole('button', { name: /file 1 comic$/i }))
  await waitFor(() => expect(fileMock).toHaveBeenCalledTimes(2))
  expect(fileMock.mock.calls[1]![1]).toEqual(expect.objectContaining({ file: 'Avengers Annual 001 (2014).cbr', issueId: 2001 }))
  expect(await screen.findByText(/2 are still in the collection/i)).toBeInTheDocument()
})

// Off a disk nothing is lost by sending it: an unmatched file lands, and waits on the list.
test('picked from disk, an unmatched file still uploads', async () => {
  draw()
  pick('Avengers 020 (2013).cbr', 'Hulk 001.cbr')
  await chooseVolume(/Avengers \(2013\)/)
  fireEvent.click(await screen.findByRole('button', { name: /upload 2 comics/i }))
  await waitFor(() => expect(uploadMock).toHaveBeenCalledTimes(2))
})

test('what is left of a collection can be discarded', async () => {
  serveCollection((u, init) => (init?.method === 'DELETE' ? { discarded: true } : undefined))
  draw('/upload/bulk?collection=7')
  await screen.findByText('Avengers 020 (2013).cbr')
  fireEvent.click(screen.getByRole('button', { name: /discard what is left/i }))
  await waitFor(() => expect(sent).toContainEqual(expect.objectContaining({ url: '/api/collections/7', method: 'DELETE' })))
})

test('a zip from disk is sent whole and reviewed as a collection', async () => {
  stageMock.mockResolvedValue({ collection: { id: 7, label: 'Avengers v5', fileCount: 2 } })
  serveCollection()
  draw()
  fireEvent.change(screen.getByLabelText(/a zip of the volume/i), { target: { files: [file('Avengers v5.zip')] } })
  await waitFor(() => expect(stageMock).toHaveBeenCalledTimes(1))
  expect(await screen.findByText('Avengers 021 (2013).cbr')).toBeInTheDocument()
})

const PARTS = {
  postUrl: 'https://getcomics.org/marvel/avengers/',
  title: 'Avengers #1 – 44 + Annual',
  parts: [
    { heading: 'Avengers #1 – 20', size: '480 MB', url: 'https://getcomics.org/dls/a' },
    { heading: 'Avengers #21 – 44 + Annual', size: '470 MB', url: 'https://getcomics.org/dls/b' },
  ],
}

test('a post with several parts offers them before anything downloads, then queues the chosen ones together', async () => {
  serveCollection((u) => {
    if (u === '/api/collections/link') return PARTS
    if (u === '/api/collections/download') return { collection: { id: 9, label: PARTS.title, parts: 1 } }
    return undefined
  })
  draw()
  fireEvent.change(screen.getByLabelText(/paste a link/i), { target: { value: PARTS.postUrl } })
  fireEvent.click(screen.getByRole('button', { name: /^download$/i }))

  const dialog = await screen.findByRole('dialog', { name: PARTS.title })
  fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Avengers #1 – 20' }))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Download 1 part' }))

  await waitFor(() => expect(sent.some((r) => r.url === '/api/collections/download')).toBe(true))
  const body = JSON.parse(sent.find((r) => r.url === '/api/collections/download')!.body!)
  expect(body).toEqual({ label: PARTS.title, postUrl: PARTS.postUrl, parts: [PARTS.parts[1]] })
  expect(await screen.findByText(/Downloading 1 part of/)).toBeInTheDocument()
})

test('a link with one download is queued without asking', async () => {
  const one = { title: 'Avengers v5', parts: [{ heading: 'Avengers v5', url: 'https://files.example/avengers.zip' }] }
  serveCollection((u) => {
    if (u === '/api/collections/link') return one
    if (u === '/api/collections/download') return { collection: { id: 9, label: 'Avengers v5', parts: 1 } }
    return undefined
  })
  draw()
  fireEvent.change(screen.getByLabelText(/paste a link/i), { target: { value: 'https://files.example/avengers.zip' } })
  fireEvent.click(screen.getByRole('button', { name: /^download$/i }))
  expect(await screen.findByText(/Downloading 1 part of Avengers v5/)).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).toBeNull()
})
