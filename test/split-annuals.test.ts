import { test, expect } from 'vitest'
import { splitAnnuals, annualYear, seriesOfVolume } from '../src/lib/annuals'

function ed(name: string, id = 1) {
  return { id, name, bookCount: 1 }
}

test('a series with no annuals keeps every edition in the run', () => {
  const editions = [ed('The Amazing Spider-Man (2025)', 1), ed('Amazing Spider-Man Omnibus', 2)]

  expect(splitAnnuals(editions)).toEqual({ runs: editions, annuals: [] })
})

test('an annual is taken out of the run', () => {
  const run = ed('The Amazing Spider-Man (2025)', 1)
  const annual = ed('Amazing Spider-Man Annual (2026)', 2)

  expect(splitAnnuals([run, annual])).toEqual({ runs: [run], annuals: [annual] })
})

test('an annual with no year is an annual too', () => {
  const annual = ed('Amazing Spider-Man Annual', 2)

  expect(splitAnnuals([annual]).annuals).toEqual([annual])
})

test('a plural annuals volume is an annual', () => {
  const annual = ed('X-Men Annuals (2026)', 2)

  expect(splitAnnuals([annual]).annuals).toEqual([annual])
})

// "Annual" has to be the last word of the name, or a run that merely mentions it -
// Marvel has published "Annual Report" one-shots - would be filed as one.
test('a name that only contains the word annual stays in the run', () => {
  const run = ed('The Annual Report (2026)', 1)

  expect(splitAnnuals([run])).toEqual({ runs: [run], annuals: [] })
})

// Marvel titled Amazing Spider-Man's annuals of 1995-2001 by their year, and Comic Vine
// gives each a volume of its own: they arrive as one-issue editions with no "Annual" in them.
test('an annual titled by the year it came out is an annual', () => {
  const annuals = [
    ed("The Amazing Spider-Man '96 (1996)", 1),
    ed("The Amazing Spider-Man '97 (1997)", 2),
    ed("Spider-Man '98 (1998)", 3),
    ed('The Amazing Spider-Man 1999 (1999)', 4),
  ]
  const run = ed('The Amazing Spider-Man (1963)', 5)

  expect(splitAnnuals([run, ...annuals])).toEqual({ runs: [run], annuals })
  expect(annualYear("The Amazing Spider-Man '96 (1996)")).toBe('1996')
})

// The year in the title has to be the year the volume began. A run named for a year it
// does not come from is a run.
test('a run with a year in its name stays in the run', () => {
  const runs = [
    ed("X-Men '97 (2024)", 1),
    ed('Spider-Man 2099 (1992)', 2),
    ed("Batman '66 (2013)", 3),
    ed('Marvel 1602 (2003)', 4),
  ]

  expect(splitAnnuals(runs)).toEqual({ runs, annuals: [] })
})

test('the order of each list is the order they came in', () => {
  const a = ed('Venom Annual (2026)', 1)
  const b = ed('Venom (2025)', 2)
  const c = ed('Venom Annual (2027)', 3)

  expect(splitAnnuals([a, b, c])).toEqual({ runs: [b], annuals: [a, c] })
})

test('an annual is named by the year in its name', () => {
  expect(annualYear('Amazing Spider-Man Annual (2026)')).toBe('2026')
  expect(annualYear('The Amazing Spider-Man Annual (2024)')).toBe('2024')
})

test('an annual with no year in its name has none', () => {
  expect(annualYear('Amazing Spider-Man Annual')).toBe(null)
})

test('an annual volume is filed under the series of the run it is an annual of', () => {
  expect(seriesOfVolume('Batman Annual')).toBe('Batman')
  expect(seriesOfVolume('Amazing Spider-Man Annual (2026)')).toBe('Amazing Spider-Man')
  expect(seriesOfVolume('Batman')).toBe('Batman')
  // A volume that is nothing but the word keeps it, rather than becoming no series at all.
  expect(seriesOfVolume('Annual')).toBe('Annual')
})
