import { test, expect } from 'vitest'
import { storySections, booksOfIssues, storyYouAreIn, REST_TITLE } from '../src/lib/storySections'
import type { StorySection } from '../src/lib/storySections'
import type { ApiStoryGroup, ApiVolumeIssue } from '../src/api'

const run: ApiVolumeIssue[] = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, number: String(i + 1), owned: true, bookId: 100 + i }))

const book = (workId: number, title: string, issues: Array<number | [number, string]>): ApiStoryGroup => ({
  key: `prh:${workId}`, title, onSale: '2026-03-03', blurb: 'A blurb.', url: `https://prh/${workId}`, coverUrl: null,
  issues: issues.map((i) => (Array.isArray(i) ? { id: i[0], part: i[1] } : { id: i, part: null })),
})

/** The run's issues by number; another series' by its series too. */
const numbers = (section: StorySection) =>
  section.entries.map((e) => (e.kind === 'issue' ? e.issue.number : `${e.issue.volumeName} #${e.issue.number}`))

test('no stories, no sections: the grid stays as it was', () => {
  expect(storySections(run, [])).toEqual([])
})

test('stories come in the order of their first issue, and the rest come last', () => {
  const sections = storySections(run, [
    book(2, 'Vol. 2', [6, 7, 8]),
    book(1, 'Vol. 1', [1, 2, 3, 4, 5]),
  ])
  expect(sections.map((s) => s.title)).toEqual(['Vol. 1', 'Vol. 2', REST_TITLE])
  expect(numbers(sections[2])).toEqual(['9', '10', '11', '12'])
  expect(sections[0]).toMatchObject({ kind: 'paperback', href: 'https://prh/1', onSale: '2026-03-03', blurb: 'A blurb.' })
})

test('two stories told in alternating issues, one issue split between them', () => {
  const sections = storySections(run, [
    book(3, 'Resolute', [[1, 'A story'], 2, 4, 6]),
    book(4, 'Broken', [[1, 'B-E stories'], 3, 5]),
  ])
  expect(numbers(sections[0])).toEqual(['1', '2', '4', '6'])
  expect(numbers(sections[1])).toEqual(['1', '3', '5'])
  expect(sections[1].entries[0]).toMatchObject({ part: 'B-E stories' })
})

test('a book is placed by the first issue it holds whole, not by a part of an earlier one', () => {
  const sections = storySections(run, [
    book(5, 'Vol. 5', [7, 8]),
    // Material from #3, an annual that came out early, and #10-12 whole.
    book(6, 'Vol. 6', [[3, 'material'], 10, 11, 12]),
    book(1, 'Vol. 1', [1, 2, 3, 4, 5, 6]),
  ])
  expect(sections.map((s) => s.title)).toEqual(['Vol. 1', 'Vol. 5', 'Vol. 6', REST_TITLE])
})

test('a story\'s issues are in run order whatever order the book lists them in', () => {
  const sections = storySections(run, [book(1, 'Vol. 1', [3, 1, 2])])
  expect(numbers(sections[0])).toEqual(['1', '2', '3'])
})

test('a crossover\'s own book is everything it prints, in reading order, the other series among the run\'s', () => {
  const sections = storySections(run, [
    book(1, 'Vol. 1', range(1, 8)),
    {
      ...book(7, 'Amazing Spider-Man/Venom: Death Spiral', [9, 10]),
      readingOrder: [
        { id: 900, number: '1', volumeName: 'Death Spiral', owned: false },
        { id: 9, number: '9', volumeName: 'The Amazing Spider-Man', owned: true },
        { id: 901, number: '255', volumeName: 'Venom', owned: true, bookId: 555 },
        { id: 902, number: '256', volumeName: 'Venom', owned: false },
        { id: 10, number: '10', volumeName: 'The Amazing Spider-Man', owned: true },
      ],
    },
  ])
  expect(sections.map((s) => s.title)).toEqual(['Vol. 1', 'Amazing Spider-Man/Venom: Death Spiral', REST_TITLE])
  expect(numbers(sections[1])).toEqual(['Death Spiral #1', '9', 'Venom #255', 'Venom #256', '10'])
  expect(numbers(sections[2])).toEqual(['11', '12'])
})

test('an issue the page does not list is passed over, and a story left empty is dropped', () => {
  const sections = storySections(run, [book(1, 'Vol. 1', [1, 2, 999]), book(2, 'Elsewhere', [998])])
  expect(sections.map((s) => s.title)).toEqual(['Vol. 1', REST_TITLE])
  expect(numbers(sections[0])).toEqual(['1', '2'])
})

function range(from: number, to: number) {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i)
}

test('each story counts what you have read of it, and the one holding your next unread issue says so', () => {
  const read = new Set([1, 2, 3, 4, 5, 6, 7])
  const sections = storySections(run, [
    book(1, 'Vol. 1', [1, 2, 3, 4, 5]),
    book(2, 'Vol. 2', [6, 7, 8, 9]),
    book(3, 'Vol. 3', [10, 11, 12]),
  ], (issue) => read.has(issue.id))
  expect(sections.map((s) => [s.title, s.read, s.total, s.here])).toEqual([
    ['Vol. 1', 5, 5, false],
    ['Vol. 2', 2, 4, true],
    ['Vol. 3', 0, 3, false],
  ])
})

test('an issue split between two books is "here" in the first of them only', () => {
  const sections = storySections(run, [
    book(3, 'Resolute', [[1, 'A story'], 2]),
    book(4, 'Broken', [[1, 'B-E stories'], 3]),
  ], () => false)
  expect(sections.filter((s) => s.here).map((s) => s.title)).toEqual(['Resolute'])
})

test('another series\' issue in a crossover\'s book counts by its own read state', () => {
  const sections = storySections(run, [{
    ...book(7, 'Death Spiral', [9]),
    readingOrder: [
      { id: 9, number: '9', owned: true },
      { id: 901, number: '255', volumeName: 'Venom', owned: true, bookId: 555, readState: 'read' },
      { id: 902, number: '256', volumeName: 'Venom', owned: false },
    ],
  }], (issue) => issue.id === 9)
  expect(sections[0]).toMatchObject({ read: 2, total: 3 })
})

test('the carousel learns which books an issue is in, both when it is split', () => {
  const books = booksOfIssues(storySections(run, [
    book(3, 'Resolute', [[1, 'A story'], 2]),
    book(4, 'Broken', [[1, 'B-E stories'], 3]),
  ]))
  expect(books.get(1)).toEqual([
    { title: 'Resolute', href: 'https://prh/3', blurb: 'A blurb.' }, { title: 'Broken', href: 'https://prh/4', blurb: 'A blurb.' },
  ])
  expect(books.get(3)).toEqual([{ title: 'Broken', href: 'https://prh/4', blurb: 'A blurb.' }])
  // What no book holds is in none.
  expect(books.get(12)).toBeUndefined()
})

test('the run\'s own line stands in volume order, and a one-off stands before the volume that starts after it', () => {
  const vol = (workId: number, n: number, title: string, issues: number[]) => ({ ...book(workId, title, issues), vol: n })
  const sections = storySections(run, [
    // Vol. 3 collects #1 - Batman's #0 - which opens the run; it is still the third book.
    vol(3, 3, 'Vol. 3', [1, 8]),
    vol(1, 1, 'Vol. 1', [2, 3]),
    vol(2, 2, 'Vol. 2', [4, 5]),
    vol(4, 4, 'Vol. 4', [9, 10]),
    // A crossover's book, holding #6-7: between the volume before it and the one after.
    book(9, 'Crossover', [6, 7]),
  ])
  expect(sections.map((s) => s.title)).toEqual(['Vol. 1', 'Vol. 2', 'Vol. 3', 'Crossover', 'Vol. 4', REST_TITLE])
})

test('the story you are in is the one "You\'re here" marks, with what of it is not out yet', () => {
  const read = new Set([1, 2, 3, 4, 5, 6])
  const sections = storySections(run, [
    { ...book(1, 'Amazing Spider-Man Vol. 1: Get Back Up', [1, 2, 3, 4, 5]), short: 'Vol. 1: Get Back Up', toCome: 0 },
    { ...book(2, 'Amazing Spider-Man Vol. 2: Gates', [6, 7, 8]), short: 'Vol. 2: Gates', toCome: 2 },
  ], (issue) => read.has(issue.id))
  expect(storyYouAreIn(sections, run)).toEqual({ title: 'Vol. 2: Gates', read: 1, total: 3, toCome: 2 })
})

test('a run read to its end is in the story of its last issue; one no book holds is in none', () => {
  const all = (issue: ApiVolumeIssue) => issue.id > 0
  const held = storySections(run, [{ ...book(1, 'Vol. 1', [10, 11, 12]), toCome: 2 }], all)
  expect(storyYouAreIn(held, run)).toEqual({ title: 'Vol. 1', read: 3, total: 3, toCome: 2 })

  // #9 is next and no book holds it.
  const read = new Set([1, 2, 3, 4, 5, 6, 7, 8])
  const loose = storySections(run, [book(1, 'Vol. 1', [1, 2, 3, 4, 5, 6, 7, 8])], (issue) => read.has(issue.id))
  expect(storyYouAreIn(loose, run)).toBeNull()
})
