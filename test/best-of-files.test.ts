import { test, expect } from 'vitest'
import { BEST_OF } from '../server/bestOf/index.js'

// The best-ofs themselves, not a fixture: a best-of is a file Claude writes, and this is
// what stops a bad one at the merge rather than on the page. The typechecker has already
// said each one has the right shape; these are the rules a shape cannot state.

const each = BEST_OF.map((b) => [b.subject, b] as const)

test('no character is ranked in two files', () => {
  const names = BEST_OF.map((b) => b.subject.toLowerCase())
  expect(new Set(names).size).toBe(names.length)
})

test.each(each)('%s credits where its picks come from', (_subject, bestOf) => {
  expect(bestOf.sources.length).toBeGreaterThan(0)
  for (const source of bestOf.sources) expect(source.url).toMatch(/^https:\/\//)
})

// A story is a card on the page keyed by its name, and an empty one is a card over nothing.
test.each(each)('%s has named, non-empty stories', (_subject, bestOf) => {
  const names = bestOf.stories.map((s) => s.name)
  expect(new Set(names).size).toBe(names.length)
  for (const story of bestOf.stories) expect(story.issues.length, story.name).toBeGreaterThan(0)
})

test.each(each)('%s holds each issue once', (_subject, bestOf) => {
  const ids = bestOf.stories.flatMap((s) => s.issues.map((i) => i.cv))
  expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
})

// The tab reads in the order the stories came out, which is the order they are listed.
test.each(each)('%s lists its stories in the order they came out', (_subject, bestOf) => {
  const dates = bestOf.stories.map((s) => s.issues[0].coverDate ?? '')
  expect(dates).toEqual([...dates].sort())
})

test.each(each)('%s names every issue the way a download needs', (_subject, bestOf) => {
  for (const issue of bestOf.stories.flatMap((s) => s.issues)) {
    expect(issue.volume, `${issue.cv}`).not.toBe('')
    expect(issue.number, `${issue.cv}`).not.toBe('')
    expect(Number.isInteger(issue.volumeId), `${issue.cv}`).toBe(true)
  }
})
