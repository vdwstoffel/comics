import { test, expect } from 'vitest'
import { bookNames, groupRun, normaliseName, upcomingBooks } from '../server/lib/storyGroups.js'
import type { RunBook, RunVolume } from '../server/lib/storyGroups.js'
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

test('a book says how much of its story Comic Vine does not list yet', () => {
  // Comic Vine lists X-Men (2024) to #27; Vol. 5 is announced as #26-30.
  const xmen = volume('X-Men', 2024, range(1, 27), 0)
  const groups = groupRun([xmen], [
    book('X-Men By Jed Mackay Vol. 4: Ecstasy', '2026-09-01', 'X-Men (2024) #21-25'),
    book('X-Men By Jed Mackay Vol. 5: Danger Room', '2027-01-19', 'X-Men (2024) #26-30'),
  ])
  expect(groups.map((g) => g.toCome)).toEqual([0, 3])
})

test('an issue still to come that two volumes claim is the earlier one\'s', () => {
  const xmen = volume('X-Men', 2024, range(1, 31), 0)
  const groups = groupRun([xmen], [
    book('X-Men By Jed Mackay Vol. 6: One', '2027-03-01', 'X-Men (2024) #31-36'),
    book('X-Men By Jed Mackay Vol. 7: Two', '2027-06-01', 'X-Men (2024) #36-40'),
  ])
  // #36 is Vol. 6's; Vol. 7 has #37-40 to come and nothing listed, so it is no group yet.
  expect(groups.map((g) => [g.title, g.toCome])).toEqual([['X-Men By Jed Mackay Vol. 6: One', 5]])
})

test('a part of an issue is not counted as to come', () => {
  // Vol. 3 holds Annual #1's B story, and the run lists every issue it names whole.
  expect(groupRun([ASM, ASM_ANNUAL], [ASM_BOOKS[2]])[0].toCome).toBe(0)
})

test('a book that names a run without a year counts what is to come only beside what it lists', () => {
  // DC's habit: no year. #15-19 are listed; the book also names #20, which is not.
  const batman = volume('Batman', 2025, range(1, 19), 0, 2026)
  const groups = groupRun([batman], [book('Batman Vol. 4: Nightmare', '2026-11-01', 'Batman #15-20', 'Collects ')])
  expect(groups.map((g) => g.toCome)).toEqual([1])
})

test('the next story is the first book of the line announced for issues not out yet', () => {
  // Comic Vine lists X-Men (2024) to #30: Vol. 6 and Vol. 7 are all still to come.
  const xmen = volume('X-Men', 2024, range(1, 30), 0)
  const books = [
    book('X-Men By Jed Mackay Vol. 7: Two', '2027-06-01', 'X-Men (2024) #36-40'),
    book('X-Men By Jed Mackay Vol. 5: Danger Room', '2027-01-19', 'X-Men (2024) #26-30'),
    book('X-Men By Jed Mackay Vol. 6: One', '2027-03-01', 'X-Men (2024) #31-35'),
  ]
  expect(groupRun([xmen], books).map((g) => g.title)).toEqual(['X-Men By Jed Mackay Vol. 5: Danger Room'])
  expect(upcomingBooks([xmen], books)).toEqual([
    { key: books[2].key, vol: 6, title: 'X-Men By Jed Mackay Vol. 6: One', onSale: '2027-03-01', toCome: 5 },
    { key: books[0].key, vol: 7, title: 'X-Men By Jed Mackay Vol. 7: Two', onSale: '2027-06-01', toCome: 5 },
  ])
})

test('a book whose issues to come another book already names is not the next story', () => {
  // Vol. 5 is partly out and names #31-32 as to come; the omnibus names only those.
  const xmen = volume('X-Men', 2024, range(1, 30), 0)
  const books = [
    book('X-Men By Jed Mackay Vol. 5: Danger Room', '2027-01-19', 'X-Men (2024) #26-32'),
    book('X-Men Omnibus', '2027-09-01', 'X-Men (2024) #31-32'),
  ]
  expect(upcomingBooks([xmen], books)).toEqual([])
})

test('a book that names the run without a year is never taken for its next story', () => {
  // DC's habit: nothing listed to check its date against, and no year to say which Batman.
  const batman = volume('Batman', 2025, range(1, 19), 0, 2026)
  expect(upcomingBooks([batman], [book('Batman Vol. 5: Later', '2027-05-01', 'Batman #20-25', 'Collects ')])).toEqual([])
})

test('a run Comic Vine split in two is one run of numbers to a book that names it once', () => {
  // Comic Vine: "Thor" #1-6, then "Mortal Thor" #7-13. Marvel: "Thor (2025) #6-10".
  const thor = volume('Thor', 2025, range(1, 6), 0)
  const mortal = volume('Mortal Thor', 2025, range(7, 13), 0)
  const groups = groupRun([thor, mortal], [
    book('Mortal Thor Vol. 2: Come at the King', '2026-10-20', 'Thor (2025) #6-10'),
    book('Mortal Thor Vol. 3: Worldwyrm', '2027-03-30', 'Mortal Thor (2025) #11-14'),
  ])
  expect(groups.map((g) => [g.issues.map((i) => i.id), g.toCome])).toEqual([[range(6, 10), 0], [[11, 12, 13], 1]])
})

test('issues none of which is out are the run\'s only where they carry on from it', () => {
  // Venom (2026) stops at #2; the book is the run before it, a year off.
  const venom = volume('Venom', 2026, [1, 2], 0)
  const venomBook = book('Venom Vol. 1: Behind the Masque', '2026-11-17', 'Venom (2025) #250-254')
  expect(upcomingBooks([venom], [venomBook])).toEqual([])
  // X-Men stops at #30; #31-35 carries on, and #80 is too far past it to be this run's next.
  const xmen = volume('X-Men', 2024, range(1, 30), 0)
  const next = book('X-Men By Jed Mackay Vol. 6: One', '2027-03-01', 'X-Men (2024) #31-35')
  const far = book('X-Men Vol. 9', '2030-01-01', 'X-Men (2024) #80-84')
  expect(upcomingBooks([xmen], [next, far]).map((b) => b.title)).toEqual(['X-Men By Jed Mackay Vol. 6: One'])
})

// --- a run's own list on Comic Vine ------------------------------------------

/** A book from the run's own list: its record, where it has one, and where the list puts it. */
const listed = (title: string, rank: 0 | 1, range: string | null, collecting?: string): RunBook => ({
  key: `cvl:${nextWork++}`, title, onSale: '2020-01-01', format: null, isbn: null, url: 'https://cv/', coverUrl: null,
  about: collecting ? `A blurb.<br><br>Collecting ${collecting}` : '', listRank: rank, listRange: range,
})

const OLD_ASM = volume('The Amazing Spider-Man', 1963, range(1, 60), 0)

test('a run\'s list leads: its Epic Collection, then its story books, then Penguin Random House', () => {
  const groups = groupRun([OLD_ASM], [
    // Penguin Random House's Masterworks would take #31-40 were it first.
    book('Marvel Masterworks: The Amazing Spider-Man Vol. 4', '2025-08-19', 'AMAZING SPIDER-MAN (1963) #31-40'),
    book('Marvel Masterworks: The Amazing Spider-Man Vol. 6', '2025-09-19', 'AMAZING SPIDER-MAN (1963) #51-60'),
    listed('The Amazing Spider-Man Epic Collection Vol. 2: Great Responsibility', 0, '#18-38'),
    listed('The Amazing Spider-Man Epic Collection Vol. 1: Great Power', 0, '#1-17'),
    listed('The Amazing Spider-Man Epic Collection Vol. 3: Spider-Man No More', 0, '#39-52'),
    listed('The Original Kraven Saga', 1, '#15-20'),
  ])
  expect(groups.map((g) => [g.title, g.vol, g.issues.length])).toEqual([
    ['The Amazing Spider-Man Epic Collection Vol. 1: Great Power', 1, 17],
    ['The Amazing Spider-Man Epic Collection Vol. 2: Great Responsibility', 2, 21],
    ['The Amazing Spider-Man Epic Collection Vol. 3: Spider-Man No More', 3, 14],
    // What the list leaves: #53-60.
    ['Marvel Masterworks: The Amazing Spider-Man Vol. 6', null, 8],
  ])
})

test('a book\'s own record says what it prints; the list\'s range stands in only where it says nothing of the run', () => {
  const groups = groupRun([OLD_ASM], [
    // The record names Web of Spider-Man too: the book is everything it prints.
    listed('The Amazing Spider-Man Epic Collection Vol. 3: Spider-Man No More', 0, '#39-52',
      'AMAZING SPIDER-MAN (1963) #39-44, WEB OF SPIDER-MAN (1985) #1-2'),
    listed('The Amazing Spider-Man Epic Collection Vol. 4: The Goblin Lives', 0, '#45 & 53-55'),
  ])
  expect(groups.map((g) => g.issues.map((i) => i.id))).toEqual([range(39, 44), [45, 53, 54, 55]])
})

test('a story book holding a single issue of the run is an anthology reprinting it, and is left out', () => {
  const secretWars = volume('Secret Wars', 2015, range(1, 9), 0)
  const groups = groupRun([secretWars], [
    listed('Thanos Loses', 1, '#8'),
    listed('Secret Wars', 1, null, 'SECRET WARS (2015) #0-9'),
  ])
  expect(groups.map((g) => [g.title, g.issues.length])).toEqual([['Secret Wars', 9]])
})

test('a line whose numbers start again keeps both its Vol. 1s, and stands them by their first issue', () => {
  const catwoman = volume('Catwoman', 2018, range(1, 50), 0)
  const groups = groupRun([catwoman], [
    listed('Catwoman Vol. 1: Copycats', 1, '#1-6'),
    listed('Catwoman Vol. 2: Far from Gotham', 1, '#7-13'),
    listed('Catwoman Vol. 1: Dangerous Liaisons', 1, '#39-44'),
    listed('Catwoman Vol. 2: Cat International', 1, '#45-50'),
  ])
  expect(groups.map((g) => [g.title, g.vol])).toEqual([
    ['Catwoman Vol. 1: Copycats', null], ['Catwoman Vol. 1: Dangerous Liaisons', null],
    ['Catwoman Vol. 2: Far from Gotham', null], ['Catwoman Vol. 2: Cat International', null],
  ])
})

test('a hardcover and its paperback are still one book, named or not', () => {
  const batman = volume('Batman', 2011, range(1, 12), 0)
  const groups = groupRun([batman], [
    listed('Batman Vol. 1: The Court of Owls', 1, '#1-7'),
    book('Batman Vol. 1: The Court of Owls (The New 52)', '2012-05-01', 'BATMAN #1-7', 'Collects '),
    book('Batman Vol. 2', '2013-01-01', 'BATMAN #8-12', 'Collects '),
  ])
  expect(groups.map((g) => g.title)).toEqual(['Batman Vol. 1: The Court of Owls', 'Batman Vol. 2'])
})

test('an Epic Collection printed again is the list\'s book, not a second one', () => {
  const annual = { ...volume('The Amazing Spider-Man Annual', 1964, [23], 900), annual: true }
  const groups = groupRun([OLD_ASM, annual], [
    listed('The Amazing Spider-Man Epic Collection Vol. 2: Great Responsibility', 0, '#18-38'),
    book('Amazing Spider-Man Epic Collection: Great Responsibility [New Printing]', '2024-05-14',
      'AMAZING SPIDER-MAN (1963) #18-38, AMAZING SPIDER-MAN ANNUAL (1964) #23'),
  ])
  expect(groups.map((g) => g.title)).toEqual(['The Amazing Spider-Man Epic Collection Vol. 2: Great Responsibility'])
})

test('beside a list, a Penguin Random House book holding an annual and nothing more is left out', () => {
  const annual = { ...volume('The Amazing Spider-Man Annual', 1964, [22, 23], 900), annual: true }
  const groups = groupRun([OLD_ASM, annual], [
    listed('The Amazing Spider-Man Epic Collection Vol. 1: Great Power', 0, '#1-17'),
    book('Amazing Spider-Man Brick', '2024-01-01', 'AMAZING SPIDER-MAN ANNUAL (1964) #22-23, AMAZING SPIDER-MAN (1963) #17'),
    book('Amazing Spider-Man Omnibus Vol. 2', '2024-01-01', 'AMAZING SPIDER-MAN (1963) #18-30'),
  ])
  expect(groups.map((g) => [g.title, g.issues.length])).toEqual([
    ['The Amazing Spider-Man Epic Collection Vol. 1: Great Power', 17], ['Amazing Spider-Man Omnibus Vol. 2', 13],
  ])
})

test('a one-shot named without a number does not hide the series after it', () => {
  const asm = volume('The Amazing Spider-Man', 1963, range(289, 294), 0)
  const kraven = book('The Amazing Spider-Man Epic Collection Vol. 17: Kraven\'s Last Hunt', '2020-01-01',
    'AMAZING SPIDER-MAN (1963) #289-294, SPIDER-MAN VERSUS WOLVERINE, WEB OF SPIDER-MAN (1985) #29-32 and PETER PARKER, THE SPECTACULAR SPIDER-MAN (1976) #131-132.')
  expect(bookNames(kraven, { volumeName: 'Web of Spider-Man', number: '31' })).toBe(true)
  expect(bookNames(kraven, { volumeName: 'Peter Parker, the Spectacular Spider-Man', number: '131' })).toBe(true)
  expect(bookNames(kraven, { volumeName: 'Spectacular Spider-Man', number: '131' })).toBe(true)
  expect(groupRun([asm], [kraven])[0].issues).toHaveLength(6)
})
