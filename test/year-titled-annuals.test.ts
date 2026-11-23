import { test, expect } from 'vitest'
import { isYearTitled } from '../server/lib/runAnnuals.js'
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
