import { test, expect } from 'vitest'
import { groupRun, normaliseName } from '../server/lib/storyGroups.js'
import type { RunVolume } from '../server/lib/storyGroups.js'
import type { Paperback } from '../server/lib/paperback.js'

// The books are Penguin Random House's, as listed on 2026-11-22; the runs are Comic Vine's.

let nextWork = 1
const book = (title: string, onSale: string, collecting: string, prefix = 'COLLECTING: '): Paperback => ({
  key: `prh:${nextWork++}`, title, onSale, format: 'TR', isbn: null, url: 'https://prh/', coverUrl: null,
  about: `<b>${title}</b><br><br>A blurb.<br><br>${prefix}${collecting}`,
})

/** A volume whose issue ids are `base + number`, so a test can name an issue by its number. */
const volume = (name: string, startYear: number, numbers: Array<number | string>, base: number, coverYear = startYear): RunVolume => ({
  name, startYear,
  issues: numbers.map((n) => ({ id: base + Number(n), number: String(n), coverDate: `${coverYear}-06-01` })),
})
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const ids = (base: number, numbers: number[]) => numbers.map((n) => ({ id: base + n, part: null }))

const ASM = volume('The Amazing Spider-Man', 2025, [...range(1, 35), 1000, 1001, 1002, 1003], 0)
const ASM_ANNUAL = volume('Amazing Spider-Man Annual', 2026, [1], 5000)

const ASM_BOOKS = [
  book('Amazing Spider-Man Vol. 1: Get Back Up', '2025-12-09', 'Amazing Spider-Man (2025) #1-5, Amazing Spider-Man (2022) #70 (B story), Free Comic Book Day 2025: Amazing Spider-Man/Ultimate Universe #1 (Amazing Spider-Man story)'),
  book('Amazing Spider-Man Vol. 2: Through The Gates Of Hell', '2026-03-03', 'Amazing Spider-Man (2025) #6-10'),
  book('Amazing Spider-Man Vol. 3: Resolute', '2026-06-09', 'Amazing Spider-Man (2025) #11 (A story), #12, #14, #16, #18, #20-21; Amazing Spider-Man Annual (2026) #1 (B story)'),
  book('Amazing Spider-Man Vol. 4: Broken', '2026-07-14', 'Amazing Spider-Man (2025) #11 (B-E stories), #13, #15, #17, #19, #22'),
  book('Amazing Spider-Man Vol. 5: Damage Control', '2027-02-02', 'Amazing Spider-Man (2025) #28-31, 32 (A story), #33-35; Amazing Spider-Man #1000/Queen in Black #1 CGD 2026 (Amazing Spider-Man story)'),
  book('Amazing Spider-Man Vol. 6', '2027-06-01', 'Amazing Spider-Man (2025) #1000-1002 and material from Amazing Spider-Man Annual (2026) #1'),
]

test('Amazing Spider-Man (2025): two stories told in alternating issues, and one issue split between them', () => {
  const groups = groupRun([ASM, ASM_ANNUAL], ASM_BOOKS)
  expect(groups.map((g) => g.title)).toEqual(ASM_BOOKS.map((b) => b.title))
  const [v1, v2, v3, v4, v5, v6] = groups
  expect(v1.issues).toEqual(ids(0, range(1, 5)))
  expect(v2.issues).toEqual(ids(0, range(6, 10)))
  expect(v3.issues).toEqual([
    { id: 11, part: 'A story' }, ...ids(0, [12, 14, 16, 18, 20, 21]), { id: 5001, part: 'B story' },
  ])
  expect(v4.issues).toEqual([{ id: 11, part: 'B-E stories' }, ...ids(0, [13, 15, 17, 19, 22])])
  // The giveaway's "#1000" is not this run's #1000.
  expect(v5.issues).toEqual([...ids(0, range(28, 31)), { id: 32, part: 'A story' }, ...ids(0, range(33, 35))])
  expect(v6.issues).toEqual([...ids(0, [1000, 1001, 1002]), { id: 5001, part: 'material' }])
  expect(v2.blurb).toBe('Amazing Spider-Man Vol. 2: Through The Gates Of Hell\n\nA blurb.')
})

test('a run named without its year still counts, when another claim in the line has one', () => {
  const thor = volume('The Immortal Thor', 2023, range(1, 25), 0)
  const groups = groupRun([thor], [
    book('Immortal Thor Vol. 1: All Weather Turns To Storm', '2024-03-12', 'IMMORTAL THOR #1-5 and material from THOR ANNUAL (2023) #1.', 'Collecting '),
  ])
  expect(groups[0].issues).toEqual(ids(0, range(1, 5)))
})

test('an issue claimed whole by one book is not also in another as a part', () => {
  const thor = volume('The Immortal Thor', 2023, range(1, 25), 0)
  const groups = groupRun([thor], [
    book('Immortal Thor Vol. 1: All Weather Turns To Storm', '2024-03-12', 'Immortal Thor (2023) 1-5, Thor Annual (2023) 1'),
    book('Immortal Thor Vol. 3: The End Of All Songs', '2024-12-03', 'Immortal Thor (2023) 11-15, 1 (G.O.D.S. bonus page)'),
  ])
  expect(groups[1].issues).toEqual(ids(0, range(11, 15)))
})

test('where two volumes of the line claim one issue, the earlier keeps it', () => {
  const thor = volume('The Immortal Thor', 2023, range(1, 25), 0)
  const groups = groupRun([thor], [
    // Listed out of order, as a search returns them.
    book('Immortal Thor Vol. 5: Death Of The Immortal Thor', '2025-09-30', 'Immortal Thor (2023) 21-26'),
    book('Immortal Thor Vol. 4: The Son of Thor', '2025-07-01', 'Immortal Thor (2023) 16-21'),
  ])
  expect(groups.map((g) => g.title)).toEqual(['Immortal Thor Vol. 4: The Son of Thor', 'Immortal Thor Vol. 5: Death Of The Immortal Thor'])
  expect(groups[0].issues).toEqual(ids(0, range(16, 21)))
  // ...and the #26 that does not exist is simply not there.
  expect(groups[1].issues).toEqual(ids(0, range(22, 25)))
})

test('Marvel\'s year may be one off Comic Vine\'s, and the line with the most books speaks for the run', () => {
  const avengers = volume('Avengers', 2013, range(1, 44), 0)
  const groups = groupRun([avengers], [
    book('Avengers By Jonathan Hickman Omnibus Vol. 1', '2027-06-22', 'Avengers (2012) #1-23, New Avengers (2013) #1-12'),
    book('Avengers By Jonathan Hickman: The Complete Collection Vol. 1', '2020-08-25', 'Avengers (2012) #1-5, New Avengers (2013) #1-6.'),
    book('Avengers By Jonathan Hickman: The Complete Collection Vol. 2', '2020-11-24', 'Avengers (2012) #6-17, New Avengers (2013) #7.'),
    book('Avengers By Jonathan Hickman: The Complete Collection Vol. 3', '2021-02-02', 'Infinity (2013) #1-6, New Avengers (2013) #8-12, Avengers (2012) #18-23.'),
  ])
  // The omnibus reprints what the Complete Collection already holds, so it holds nothing here.
  expect(groups.map((g) => g.title)).toEqual([
    'Avengers By Jonathan Hickman: The Complete Collection Vol. 1',
    'Avengers By Jonathan Hickman: The Complete Collection Vol. 2',
    'Avengers By Jonathan Hickman: The Complete Collection Vol. 3',
  ])
  expect(groups[2].issues).toEqual(ids(0, range(18, 23)))
})

test('a run named the same but years apart is not this run', () => {
  const asm2022 = volume('The Amazing Spider-Man', 2022, range(1, 70), 0)
  const groups = groupRun([asm2022], ASM_BOOKS)
  // Only Vol. 1's B story of #70 is about the 2022 run.
  expect(groups).toHaveLength(1)
  expect(groups[0].issues).toEqual([{ id: 70, part: 'B story' }])
})

test('DC gives no year: the book has to come out after the issues, and not long after', () => {
  const batman2025 = volume('Batman', 2025, range(1, 15), 0, 2026)
  const batman2016 = volume('Batman', 2016, range(1, 50), 0, 2017)
  const assassination = book('Batman Vol. 3: The Assassination of Bruce Wayne', '2027-06-29', 'Batman #15-19 and Batman 2026 Annual #1.', 'Collects ')
  const iAmBane = book('Batman Vol. 3: I Am Bane', '2017-10-10', 'Batman #16-20, #23-24.', 'Collects ')
  expect(groupRun([batman2025], [assassination, iAmBane]).map((g) => g.title)).toEqual([assassination.title])
  expect(groupRun([batman2016], [assassination, iAmBane]).map((g) => g.title)).toEqual([iAmBane.title])
})

test('DC\'s "issues #21-24" names no series, so it is the series in the title', () => {
  const batman2011 = volume('Batman', 2011, range(0, 52), 0, 2013)
  const groups = groupRun([batman2011], [
    book('Batman Vol. 4: Zero Year- Secret City (The New 52)', '2014-10-07', 'issues #21-24.', 'Collects: '),
  ])
  expect(groups[0].issues).toEqual(ids(0, range(21, 24)))
})

test('DC\'s line in the middle of a sentence still counts', () => {
  const batman2025 = volume('Batman', 2025, range(1, 15), 0, 2026)
  const groups = groupRun([batman2025], [{
    key: 'prh:99', title: 'Batman Vol. 2: Blood and Money', onSale: '2026-12-01', format: 'HC', isbn: null, url: '', coverUrl: null,
    about: 'The second volume. Batman Vol. 2: Blood &amp; Money collects Batman #7-12 by Matt Fraction.',
  }])
  expect(groups[0].issues).toEqual(ids(0, range(7, 12)))
})

test('the books of the run\'s line carry their volume number; any other book carries none', () => {
  const xmen = volume('X-Men', 2024, range(1, 40), 0)
  const groups = groupRun([xmen], [
    book('X-Men By Jed Mackay Vol. 2: Hostile Takeover', '2025-08-19', 'X-Men (2024) #11-18'),
    book('X-Men: Raid On Graymalkin', '2025-06-17', 'X-MEN (2024) #8-10'),
    book('X-Men By Jed Mackay Vol. 1: Homecoming', '2025-03-11', 'X-Men (2024) 1-6'),
  ])
  expect(groups.map((g) => [g.title, g.vol])).toEqual([
    ['X-Men By Jed Mackay Vol. 1: Homecoming', 1],
    ['X-Men By Jed Mackay Vol. 2: Hostile Takeover', 2],
    ['X-Men: Raid On Graymalkin', null],
  ])
})

test('a crossover book outside the line takes what the line leaves', () => {
  const xmen = volume('X-Men', 2024, range(1, 40), 0)
  const groups = groupRun([xmen], [
    book('X-Men By Jed Mackay Vol. 1: Homecoming', '2025-03-11', 'X-Men (2024) 1-6'),
    book('X-Men: Raid On Graymalkin', '2025-06-17', 'X-MEN (2024) #8-10 and UNCANNY X-MEN (2024) #7-8'),
    book('X-Men By Jed Mackay Vol. 2: Hostile Takeover', '2025-08-19', 'X-Men (2024) #11-18'),
  ])
  expect(groups.map((g) => g.title)).toEqual([
    'X-Men By Jed Mackay Vol. 1: Homecoming', 'X-Men By Jed Mackay Vol. 2: Hostile Takeover', 'X-Men: Raid On Graymalkin',
  ])
  expect(groups[2].issues).toEqual(ids(0, [8, 9, 10]))
})

test('a hardcover and the paperback of the same volume are one book', () => {
  const batman2025 = volume('Batman', 2025, range(1, 15), 0, 2026)
  const hc = book('Batman Vol. 1: Daylight', '2026-06-02', 'Batman #1-6.', 'Collects ')
  const tp = { ...book('Batman Vol. 1: Daylight', '2027-01-05', 'Batman #1-6.', 'Collects '), format: 'TR' }
  expect(groupRun([batman2025], [hc, tp])).toHaveLength(1)
})

test('Comic Vine\'s record of a book fills in where PRH\'s has no line, and gives way where it has one', () => {
  const batman2011 = volume('Batman', 2011, range(0, 52), 0, 2013)
  const cvBook = (id: number, name: string, onSale: string, about: string): Paperback => ({
    key: `cv:${id}`, title: `Batman ${name}`, onSale, format: null, about, isbn: null, url: `https://cv/${id}`, coverUrl: null,
  })
  const groups = groupRun([batman2011], [
    book('Batman Vol. 2: The City of Owls (The New 52)', '2013-10-15', 'A blurb with no issue numbers.', ''),
    book('Batman Vol. 5: Zero Year - Dark City (The New 52)', '2015-05-05', 'Batman #25-27 and 29-33.', 'Collects: '),
    cvBook(2, 'Volume 2: The City of Owls', '2013-03-20', 'Collects BATMAN #8-12 and BATMAN ANNUAL #1.'),
    cvBook(5, 'Volume 5: Zero Year - Dark City', '2014-10-15', 'collects BATMAN #25-27 and 29-33.'),
    cvBook(7, 'Volume 7: Endgame', '2015-09-16', 'The Joker is back in these stories from BATMAN #35-40! For years.'),
  ])
  // PRH's Vol. 2 says nothing of its issues, so Comic Vine's stands in; PRH's Vol. 5 says,
  // so Comic Vine's Vol. 5 is the same book twice and gives way.
  expect(groups.map((g) => g.key.split(':')[0])).toEqual(['cv', 'prh', 'cv'])
  expect(groups.map((g) => g.title)).toEqual([
    'Batman Volume 2: The City of Owls', 'Batman Vol. 5: Zero Year - Dark City (The New 52)', 'Batman Volume 7: Endgame',
  ])
  expect(groups[2].issues).toEqual(ids(0, range(35, 40)))
})

test('a book with no line, or none about this run, gives no group', () => {
  const thor = volume('The Immortal Thor', 2023, range(1, 25), 0)
  expect(groupRun([thor], [
    { key: 'prh:1', title: 'Tell Me Everything', onSale: '2025-08-12', format: 'TR', about: 'A novel.', isbn: null, url: '', coverUrl: null },
    book('Daredevil By Saladin Ahmed Vol. 1: Hell Breaks Loose', '2024-04-16', 'Daredevil (2023) 1-4'),
  ])).toEqual([])
})

test('names agree however they are spelled', () => {
  expect(normaliseName('The Amazing Spider-Man')).toBe(normaliseName('AMAZING SPIDER-MAN'))
  expect(normaliseName('X-Men')).toBe(normaliseName('X-MEN'))
  expect(normaliseName('Batman & Robin')).toBe(normaliseName('Batman and Robin'))
})
