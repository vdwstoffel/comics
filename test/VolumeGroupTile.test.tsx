import { test, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import VolumeGroupTile from '../src/components/VolumeGroupTile'
import type { VolumeGroup } from '../src/lib/volumeGroups'
import type { ApiLibraryBook } from '../src/api'

const book = (id: number): ApiLibraryBook => ({
  id, editionId: 9, editionName: 'Venom (2025)', seriesName: 'Venom', arcs: [],
  title: `Secret ${id}`, number: String(254 + id),
  pageCount: 20, comicinfoSynced: false, readState: 'unread', percent: 0,
  shelfKey: 'edition:9', shelfName: 'Venom (2025)', shelfVolumeId: null, shelfEditionId: 9,
})

const group = (unread: number): VolumeGroup => ({
  editionId: 9,
  editionName: 'Venom (2025)',
  shelfKey: 'edition:9',
  shelfName: 'Venom (2025)',
  shelfVolumeId: null,
  books: Array.from({ length: unread }, (_, i) => book(i + 1)),
})

afterEach(() => { cleanup() })

function renderTile(unread: number) {
  const { container } = render(<MemoryRouter><VolumeGroupTile group={group(unread)} /></MemoryRouter>)
  return {
    plates: () => container.querySelectorAll('.volume-tile__plate'),
    cover: () => container.querySelector('.volume-tile__cover img'),
  }
}

/** A volume whose next comic is 40% read, with untouched issues stacked behind it. */
function partway(): VolumeGroup {
  const [next, ...rest] = group(3).books
  return { ...group(3), books: [{ ...next, readState: 'reading', percent: 40 }, ...rest] }
}

test('a volume with one unread comic is drawn as a single cover', () => {
  expect(renderTile(1).plates()).toHaveLength(0)
})

test('a volume you are a few issues behind on is drawn as a stack', () => {
  expect(renderTile(3).plates()).toHaveLength(1)
})

test('the stack thickens with the backlog', () => {
  expect(renderTile(6).plates()).toHaveLength(2)
  expect(renderTile(12).plates()).toHaveLength(3)
})

// The stack is a drawing, and a screen reader reading the same name four times would be
// the tile saying the same thing four times.
test('the cards behind the cover are not announced, and are not a second way in', () => {
  const { plates } = renderTile(12)
  for (const plate of plates()) {
    expect(plate).toHaveAttribute('aria-hidden', 'true')
    expect(plate.tagName).toBe('SPAN')
  }
  // The volume's name is the other link on the tile; the deck adds no more.
  expect(screen.getAllByRole('link')).toHaveLength(2)
})

// The whole premise of dropping the dialog: the comic you would pick is the one at the
// front, so the cover goes straight to it. The server sorts by issue number and the
// grouping keeps that order, so the first book is the lowest-numbered unread one.
test('the cover opens the comic you would read next', () => {
  renderTile(12)
  expect(screen.getByRole('link', { name: 'Venom (2025) #255' })).toHaveAttribute('href', '/read/1')
})

// A title spoils as readily as a cover does — it is why the dialog blurred and renamed
// what it hid — so the link is named by the issue's number and never by its title.
test('the comic behind the cover is named by its number, not its title', () => {
  renderTile(12)
  expect(screen.queryByRole('link', { name: /Secret/ })).toBeNull()
})

test('a volume is still a way through to the whole unread run', () => {
  renderTile(12)
  expect(screen.getByRole('link', { name: 'Venom (2025)' })).toHaveAttribute('href', '/edition/9?status=unread')
})

// An unmatched comic has no number to be called by, and falling back to the volume's name
// would put two links with the same name on one tile, going to different places.
test('a comic with no issue number is still named apart from the volume link', () => {
  const untagged: VolumeGroup = {
    editionId: 4,
    editionName: 'Knull (2026)',
    shelfKey: 'edition:4',
    shelfName: 'Knull (2026)',
    shelfVolumeId: null,
    books: [{ ...book(1), number: null, title: null }],
  }
  render(<MemoryRouter><VolumeGroupTile group={untagged} /></MemoryRouter>)

  expect(screen.getByRole('link', { name: 'Knull (2026), next unread' })).toHaveAttribute('href', '/read/1')
  expect(screen.getByRole('link', { name: 'Knull (2026)' })).toHaveAttribute('href', '/edition/4?status=unread')
})

// The cover has to picture the comic the tile opens. A volume's own thumbnail is its
// lowest-numbered issue overall - #1, read years ago on a run you are caught up to the
// middle of - so an unread shelf drawn from it is a wall of covers you have already seen,
// none of them the comic underneath.
test('the cover is the comic you would read next, not the volume\'s first issue', () => {
  expect(renderTile(12).cover()).toHaveAttribute('src', '/api/books/1/thumbnail')
})

// The unread shelf is where a comic you are partway through now lives, and the deck's
// cover IS that comic - so without the bar a run you are in the middle of looks exactly
// like one you have never opened.
test('a volume you are partway through draws its progress bar', () => {
  const { container } = render(<MemoryRouter><VolumeGroupTile group={partway()} /></MemoryRouter>)

  const bar = container.querySelector('.volume-tile__cover .tile-progress')
  expect(bar).toBeInTheDocument()
  expect(bar).toHaveStyle({ width: '40%' })
})

test('a volume you have not started draws no bar', () => {
  const { container } = render(<MemoryRouter><VolumeGroupTile group={group(3)} /></MemoryRouter>)
  expect(container.querySelector('.tile-progress')).toBeNull()
})

// The shelf is where you choose what to read next, so choosing one should start reading
// it rather than stopping at a page about it.
test('the deck opens the comic itself', () => {
  renderTile(3)
  const cover = screen.getByRole('link', { name: 'Venom (2025) #255' })
  expect(cover).toHaveAttribute('href', '/read/1')
})

/** Thirteen trades of one run, arriving as three editions. */
const collectedGroup = (): VolumeGroup => ({
  ...group(3),
  editionId: 84,
  editionName: 'By Zeb Wells (2023)',
  shelfKey: 'volume:142577',
  shelfName: 'The Amazing Spider-Man (2022)',
  shelfVolumeId: 142577,
})

test('a collapsed tile is named for the volume and links to its shelf', () => {
  render(<MemoryRouter><VolumeGroupTile group={collectedGroup()} /></MemoryRouter>)
  const name = screen.getByRole('link', { name: 'The Amazing Spider-Man (2022)' })
  expect(name).toHaveAttribute('href', '/volume/142577?status=unread')
})

// Following is where you check on a run rather than pick what to read, so its covers stop
// at the comic's page - the run, standing on that comic - instead of opening the reader.
test('asked to, the deck opens the comic in its run instead of the reader', () => {
  render(<MemoryRouter><VolumeGroupTile group={group(3)} coverOpens="page" /></MemoryRouter>)
  const cover = screen.getByRole('link', { name: 'Venom (2025) #255' })
  expect(cover).toHaveAttribute('href', '/edition/9?issue=book-1')
})

test('a collapsed shelf opens the comic on the volume\'s page', () => {
  render(<MemoryRouter><VolumeGroupTile group={collectedGroup()} coverOpens="page" /></MemoryRouter>)
  const cover = screen.getByRole('link', { name: 'The Amazing Spider-Man (2022) #255' })
  expect(cover).toHaveAttribute('href', '/volume/142577?issue=book-1')
})

test('an uncollapsed tile still links to its edition', () => {
  render(<MemoryRouter><VolumeGroupTile group={group(2)} /></MemoryRouter>)
  expect(screen.getByRole('link', { name: 'Venom (2025)' })).toHaveAttribute('href', '/edition/9?status=unread')
})

test('a tile says which story the comic on its cover is in, and nothing when it is in none', () => {
  const line = { title: 'Vol. 2: Venom War', read: 1, total: 5, toCome: 0 }
  render(<MemoryRouter><VolumeGroupTile group={group(3)} story={line} /></MemoryRouter>)
  expect(screen.getByText('Vol. 2: Venom War · 1 of 5 read')).toBeTruthy()
  cleanup()

  const { container } = render(<MemoryRouter><VolumeGroupTile group={group(3)} story={null} /></MemoryRouter>)
  expect(container.querySelector('.story-line')).toBeNull()
})
