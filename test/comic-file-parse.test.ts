import { test, expect } from 'vitest'
import {
  parseComicFileName,
  normalizeIssueNumber,
  seriesKey,
  baseIssueNumber,
} from '../src/lib/comicFileParse'

// The shape the user's own folder arrives in: zero-padded number, cover year, a format
// tag and a group tag, none of which are part of the comic's identity.
test('the real folder: tags stripped, padding dropped', () => {
  expect(parseComicFileName('Avengers 020 (2013) (Digital) (Zone-Empire).cbr'))
    .toEqual({ series: 'Avengers', number: '20', volumeMarker: null })
})

// Marvel's branding rode on the cover, and the scene name carries it. Comic Vine calls
// this issue 24; keeping the suffix here is what lets the matcher try both.
test('a dotted suffix survives the parse', () => {
  expect(parseComicFileName('Avengers 024.NOW (2014) (Digital) (Zone-Empire).cbr'))
    .toEqual({ series: 'Avengers', number: '24.now', volumeMarker: null })
})

// DC's Villains Month names the issue after its number. Reading the title as part of the
// series left these four unclaimable by Batman (2011), which lists them as 23.1 to 23.4.
test('an issue title after the number is not part of the series', () => {
  expect(parseComicFileName('Batman 023.1 - Featuring Joker (2013) (digital) (Minutemen-PhD).cbr'))
    .toEqual({ series: 'Batman', number: '23.1', volumeMarker: null })
})

// The dash belongs to the series here, and the number that closes the name is the issue.
test('a dashed series name still ends at its trailing number', () => {
  expect(parseComicFileName('Spider-Man 2099 - Dark Genesis 001 (2023).cbz'))
    .toEqual({ series: 'Spider-Man 2099 - Dark Genesis', number: '1', volumeMarker: null })
})

test('a collection has no trailing number', () => {
  expect(parseComicFileName('Avengers Omnibus.cbz'))
    .toEqual({ series: 'Avengers Omnibus', number: null, volumeMarker: null })
})

// How a complete-run pack names its files. The "v1" says which Amazing Spider-Man, not
// what the series is called, and left in the series no volume's name could ever agree.
test('a volume marker before the number comes off the series', () => {
  expect(parseComicFileName('Amazing Spider-Man v1 001.cbr'))
    .toEqual({ series: 'Amazing Spider-Man', number: '1', volumeMarker: '1' })
})

test('a spelled-out volume marker comes off the same way', () => {
  expect(parseComicFileName('Amazing Spider-Man Vol. 2 054 (2003) (Digital).cbr'))
    .toEqual({ series: 'Amazing Spider-Man', number: '54', volumeMarker: '2' })
})

// With no issue number after it, the "v02" is which book of a collection this is - part
// of its title, as it always was.
test('a collection keeps its own volume in its title', () => {
  expect(parseComicFileName('Avengers Omnibus v02.cbz'))
    .toEqual({ series: 'Avengers Omnibus v02', number: null, volumeMarker: null })
})

// The same pack's annuals put the year after the number. The year closing the name was
// read as issue 1964.
test('a number after "#" is the issue, whatever trails it', () => {
  expect(parseComicFileName('Amazing Spider-Man Annual #01 - 1964.cbr'))
    .toEqual({ series: 'Amazing Spider-Man Annual', number: '1', volumeMarker: null })
})

test('a number after "#" is the issue when nothing trails it', () => {
  expect(parseComicFileName('Batman #1 (2016).cbr'))
    .toEqual({ series: 'Batman', number: '1', volumeMarker: null })
})

test('bracketed tags come off as well as parenthesised ones', () => {
  expect(parseComicFileName('Avengers 020 [Digital].cbz').number).toBe('20')
})

test('a path is reduced to its basename', () => {
  expect(parseComicFileName('Avengers (2013)/Avengers 020 (2013).cbr').number).toBe('20')
})

test('normalizeIssueNumber folds padding and case', () => {
  expect(normalizeIssueNumber('020')).toBe('20')
  expect(normalizeIssueNumber('24.NOW')).toBe('24.now')
  expect(normalizeIssueNumber('16.1')).toBe('16.1')
  expect(normalizeIssueNumber('  7 ')).toBe('7')
})

test('normalizeIssueNumber reports nothing for a blank', () => {
  expect(normalizeIssueNumber('')).toBe(null)
  expect(normalizeIssueNumber(null)).toBe(null)
  expect(normalizeIssueNumber(undefined)).toBe(null)
})

// Comic Vine writes "The Uncanny X-Men" where a file says "Uncanny X-Men", and
// "Avengers: Armageddon" where a scrape says "Avengers – Armageddon".
test('seriesKey folds punctuation and a leading "the"', () => {
  expect(seriesKey('The Uncanny X-Men')).toBe(seriesKey('Uncanny X-Men'))
  expect(seriesKey('Avengers: Armageddon')).toBe(seriesKey('Avengers – Armageddon'))
})

// The distinction that must survive: a hyphen inside a word is part of the name.
test('seriesKey keeps a hyphen inside a word', () => {
  expect(seriesKey('Spider-Man')).not.toBe(seriesKey('Spider Man'))
})

// The guard in the rule: a title that is nothing but a parenthetical would strip to
// nothing, and two unrelated titles keying alike is how a wrong volume claims a file.
test('seriesKey keeps a title that would otherwise strip to nothing', () => {
  expect(seriesKey('(2011)')).toBe('(2011)')
  expect(seriesKey('(2011)')).not.toBe(seriesKey('(One Shot)'))
})

test('baseIssueNumber reports the part before the dot, or nothing', () => {
  expect(baseIssueNumber('24.now')).toBe('24')
  expect(baseIssueNumber('16.1')).toBe('16')
  expect(baseIssueNumber('24')).toBe(null)
})
