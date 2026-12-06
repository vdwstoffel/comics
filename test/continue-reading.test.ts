import { test, expect } from 'vitest'
import { continueReading } from '../src/lib/continueReading'
import type { ApiFollow, ApiLibraryBook } from '../src/api'

/** A comic on the shelf of edition `run`, which is also what a volume follow names. */
const book = (id: number, run: number, addedAt = '2026-01-01T00:00:00.000Z', comicvineId: number | null = null): ApiLibraryBook => ({
  id, editionId: run, editionName: `Run ${run}`, seriesName: null, arcs: [], title: null, number: String(id),
  pageCount: 20, comicinfoSynced: false, readState: 'unread', percent: 0, addedAt, comicvineId,
  shelfKey: `edition:${run}`, shelfName: `Run ${run}`, shelfVolumeId: null, shelfEditionId: run,
})

const run = (refId: number, name: string, lastReadAt: string | null, state: ApiFollow['state'] = 'supplied'): ApiFollow =>
  ({ kind: 'volume', refId, name, state, lastReadAt })

const names = (follows: ApiFollow[], unread: ApiLibraryBook[]) =>
  continueReading(follows, unread).map((i) => i.follow.name)

test('only what you follow is there, however much else you have read', () => {
  // Run 2 has unread comics and may well have been read in, but it is not followed.
  expect(names([run(1, 'Batman', '2026-12-01T00:00:00.000Z')], [book(1, 1), book(2, 2)])).toEqual(['Batman'])
})

test('a follow with nothing out is left to Coming soon', () => {
  expect(names([run(1, 'Batman', null, 'caught-up')], [])).toEqual([])
})

test('a run whose next issue is out but not posted is there, as on Following', () => {
  expect(names([run(1, 'Batman', null, 'wanted')], [])).toEqual(['Batman'])
})

test('the follow you read last leads', () => {
  expect(names(
    [run(1, 'Batman', '2026-12-01T00:00:00.000Z'), run(2, 'Venom', '2026-12-05T00:00:00.000Z'), run(3, 'X-Men', '2026-12-03T00:00:00.000Z')],
    [book(1, 1), book(2, 2), book(3, 3)],
  )).toEqual(['Venom', 'X-Men', 'Batman'])
})

test('a new issue of a run you had caught up on jumps to the front', () => {
  expect(names(
    // Read Batman a month ago; its next issue landed today.
    [run(1, 'Batman', '2026-11-06T00:00:00.000Z'), run(2, 'Venom', '2026-12-05T00:00:00.000Z')],
    [book(1, 1, '2026-12-06T09:00:00.000Z'), book(2, 2)],
  )).toEqual(['Batman', 'Venom'])
})

test('a reading list is one item holding its comics from every series, in the order it reads', () => {
  const list: ApiFollow = {
    kind: 'list', refId: 9, name: 'King in Black', state: 'supplied', lastReadAt: '2026-12-05T00:00:00.000Z',
    list: { slug: 'king-in-black', issueIds: [501, 502, 503] },
  }
  const [item] = continueReading([list], [book(3, 2, undefined, 503), book(1, 1, undefined, 501), book(4, 4)])
  expect(item.follow.name).toBe('King in Black')
  expect(item.held.map((b) => b.id)).toEqual([1, 3])
})
