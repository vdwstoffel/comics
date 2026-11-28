import { test, expect } from 'vitest'
import { storyLineText } from '../src/lib/storyLine'

test('a story says how much of it is read', () => {
  expect(storyLineText({ title: 'Vol. 3: Resolute', read: 2, total: 7, toCome: 0 }))
    .toBe('Vol. 3: Resolute · 2 of 7 read')
})

test('a story whose end is not out yet says how much of it is still to come', () => {
  expect(storyLineText({ title: 'Vol. 5: Danger Room', read: 1, total: 2, toCome: 3 }))
    .toBe('Vol. 5: Danger Room · 1 of 2 read · 3 not out yet')
})

test('a story read through says so', () => {
  expect(storyLineText({ title: 'Death Spiral', read: 8, total: 8, toCome: 0 }))
    .toBe('Death Spiral · all read')
})

test('a story read and all out gives way to the next one, where one is announced', () => {
  const read = { title: 'Vol. 5: Danger Room', read: 5, total: 5, toCome: 0 }
  const next = { title: 'Vol. 6: One', onSale: '2099-03-01' }
  expect(storyLineText(read, next)).toBe('Next: Vol. 6: One · Out Mar 2099')
  // Nothing announced: the story you finished still says so.
  expect(storyLineText(read, null)).toBe('Vol. 5: Danger Room · all read')
})

test('a story with some of it still to read, or still to come, keeps the line', () => {
  const next = { title: 'Vol. 6: One', onSale: '2099-03-01' }
  expect(storyLineText({ title: 'Vol. 5', read: 3, total: 5, toCome: 0 }, next)).toBe('Vol. 5 · 3 of 5 read')
  expect(storyLineText({ title: 'Vol. 5', read: 2, total: 2, toCome: 3 }, next)).toBe('Vol. 5 · all read · 3 not out yet')
})

test('a run whose place is in no book still says what is next, or nothing', () => {
  expect(storyLineText(null, { title: 'Vol. 7', onSale: null })).toBe('Next: Vol. 7')
  expect(storyLineText(null, null)).toBeNull()
})
