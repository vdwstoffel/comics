import { test, expect } from 'vitest'
import { isYearTitled, isYearAnnualOf } from '../server/lib/runAnnuals.js'
import { runIssueLabel } from '../src/lib/tileLabel'

test('an annual titled by the year it began is year-titled', () => {
  expect(isYearTitled("The Amazing Spider-Man '96", 1996)).toBe(true)
  expect(isYearTitled("Spider-Man '98", 1998)).toBe(true)
  expect(isYearTitled('The Amazing Spider-Man 1999', 1999)).toBe(true)
})

test('a run with a year in its name, from another year, is not', () => {
  expect(isYearTitled("X-Men '97", 2024)).toBe(false)
  expect(isYearTitled('Spider-Man 2099', 1992)).toBe(false)
  expect(isYearTitled('The Amazing Spider-Man', 1963)).toBe(false)
  expect(isYearTitled("The Amazing Spider-Man '96", null)).toBe(false)
})

test('a year-titled annual is called by its year, any other by its number', () => {
  expect(runIssueLabel({ number: '1', annual: true, volumeName: "The Amazing Spider-Man '96" })).toBe("Annual '96")
  expect(runIssueLabel({ number: '1', annual: true, volumeName: 'The Amazing Spider-Man 1999' })).toBe('Annual 1999')
  expect(runIssueLabel({ number: '28', annual: true, volumeName: 'The Amazing Spider-Man Annual' })).toBe('Annual #28')
  expect(runIssueLabel({ number: '12' })).toBe('#12')
})

// DC named the annual of Batman (2025) "Batman 2026 Annual", and Comic Vine's answer to
// "Batman Annual" does not include it. Named for the run, with a year before "Annual".
test('an annual named for its run and a year is that run\'s', () => {
  expect(isYearAnnualOf('Batman', 'Batman 2026 Annual')).toBe(true)
  expect(isYearAnnualOf('The Amazing Spider-Man', 'Amazing Spider-Man 2026 Annual')).toBe(true)
})

test('another title\'s annual with a year is not', () => {
  expect(isYearAnnualOf('Batman', 'Batman: Bad Seeds 2026 Annual')).toBe(false)
  expect(isYearAnnualOf('Batman', 'Superman 2026 Annual')).toBe(false)
  // The plain annual is the search's to find, not this.
  expect(isYearAnnualOf('Batman', 'Batman Annual')).toBe(false)
})

test('an annual named for a year before "Annual" is called by that year', () => {
  expect(runIssueLabel({ number: '1', annual: true, volumeName: 'Batman 2026 Annual' })).toBe('Annual 2026')
})
