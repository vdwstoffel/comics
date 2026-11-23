import { test, expect } from 'vitest'
import { collectingText, parseCollecting, blurbText } from '../server/lib/collectingLine.js'

// Every line here is what Penguin Random House printed on 2026-11-22, word for word. The
// shapes are the point: Marvel's lines are regular, DC's are prose, and both make mistakes.

const nums = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i))

test('a plain Marvel line: a run, its year and a range', () => {
  expect(parseCollecting('Amazing Spider-Man (2025) #6-10')).toEqual([
    { series: 'Amazing Spider-Man', year: 2025, numbers: nums(6, 10), part: null },
  ])
})

test('the other runs and the giveaway in a line are claims of their own', () => {
  const claims = parseCollecting(
    'Amazing Spider-Man (2025) #1-5, Amazing Spider-Man (2022) #70 (B story), Free Comic Book Day 2025: Amazing Spider-Man/Ultimate Universe #1 (Amazing Spider-Man story).',
  )
  expect(claims).toEqual([
    { series: 'Amazing Spider-Man', year: 2025, numbers: nums(1, 5), part: null },
    { series: 'Amazing Spider-Man', year: 2022, numbers: ['70'], part: 'B story' },
    { series: 'Free Comic Book Day 2025: Amazing Spider-Man/Ultimate Universe', year: null, numbers: ['1'], part: 'Amazing Spider-Man story' },
  ])
})

// Two stories told in alternating issues, and an issue split between them.
test('bare numbers carry on the series before them, each with its own part', () => {
  const claims = parseCollecting(
    'Amazing Spider-Man (2025) #11 (A story), #12, #14, #16, #18, #20-21; Amazing Spider-Man Annual (2026) #1 (B story)',
  )
  expect(claims).toEqual([
    { series: 'Amazing Spider-Man', year: 2025, numbers: ['11'], part: 'A story' },
    { series: 'Amazing Spider-Man', year: 2025, numbers: ['12'], part: null },
    { series: 'Amazing Spider-Man', year: 2025, numbers: ['14'], part: null },
    { series: 'Amazing Spider-Man', year: 2025, numbers: ['16'], part: null },
    { series: 'Amazing Spider-Man', year: 2025, numbers: ['18'], part: null },
    { series: 'Amazing Spider-Man', year: 2025, numbers: ['20', '21'], part: null },
    { series: 'Amazing Spider-Man Annual', year: 2026, numbers: ['1'], part: 'B story' },
  ])
})

test('a number with no # still counts, after the year or after a comma', () => {
  expect(parseCollecting('Amazing Spider-Man (2025) #28-31, 32 (A story), #33-35')).toEqual([
    { series: 'Amazing Spider-Man', year: 2025, numbers: nums(28, 31), part: null },
    { series: 'Amazing Spider-Man', year: 2025, numbers: ['32'], part: 'A story' },
    { series: 'Amazing Spider-Man', year: 2025, numbers: nums(33, 35), part: null },
  ])
  expect(parseCollecting('Immortal Thor (2023) 11-15, 1 (G.O.D.S. bonus page)')).toEqual([
    { series: 'Immortal Thor', year: 2023, numbers: nums(11, 15), part: null },
    { series: 'Immortal Thor', year: 2023, numbers: ['1'], part: 'G.O.D.S. bonus page' },
  ])
})

test('"material from" is a part, whether of a named series or of the one before it', () => {
  expect(parseCollecting('Amazing Spider-Man (2025) #1000-1002 and material from Amazing Spider-Man Annual (2026) #1')).toEqual([
    { series: 'Amazing Spider-Man', year: 2025, numbers: ['1000', '1001', '1002'], part: null },
    { series: 'Amazing Spider-Man Annual', year: 2026, numbers: ['1'], part: 'material' },
  ])
  expect(parseCollecting('FANTASTIC FOUR (2025) #12-13, #15-18 and material from #14.')).toEqual([
    { series: 'FANTASTIC FOUR', year: 2025, numbers: ['12', '13'], part: null },
    { series: 'FANTASTIC FOUR', year: 2025, numbers: nums(15, 18), part: null },
    { series: 'FANTASTIC FOUR', year: 2025, numbers: ['14'], part: 'material' },
  ])
})

test('"and" between two runs splits them, but not inside a name', () => {
  expect(parseCollecting('X-MEN (2024) #8-10 and UNCANNY X-MEN (2024) #7-8')).toEqual([
    { series: 'X-MEN', year: 2024, numbers: ['8', '9', '10'], part: null },
    { series: 'UNCANNY X-MEN', year: 2024, numbers: ['7', '8'], part: null },
  ])
  expect(parseCollecting('Batman and Robin #9')).toEqual([
    { series: 'Batman and Robin', year: null, numbers: ['9'], part: null },
  ])
})

test('a comma inside a name does not split it', () => {
  expect(parseCollecting('Wolverine (2024) #13-16; Logan: Black, White & Blood (2026) #1 (B story)')).toEqual([
    { series: 'Wolverine', year: 2024, numbers: nums(13, 16), part: null },
    { series: 'Logan: Black, White & Blood', year: 2026, numbers: ['1'], part: 'B story' },
  ])
})

test('the slips in Marvel\'s own lines are read past', () => {
  // A doubled label and a placeholder.
  expect(parseCollecting('COLLECTING: X-Men (2024) 19-22, TBA')).toEqual([
    { series: 'X-Men', year: 2024, numbers: nums(19, 22), part: null },
  ])
  // A stray # at the end.
  expect(parseCollecting('Wolverine (2024) #17-21#')).toEqual([
    { series: 'Wolverine', year: 2024, numbers: nums(17, 21), part: null },
  ])
  // Credits run straight on after the last number.
  expect(parseCollecting('Material from Avengers (2012) #35-44; New Avengers (2013) #24-33 Written by Jonathan Hickman Penciled by Stefano Caselli')).toEqual([
    { series: 'Avengers', year: 2012, numbers: nums(35, 44), part: 'material' },
    { series: 'New Avengers', year: 2013, numbers: nums(24, 33), part: null },
  ])
})

test('a giveaway printed back to back with another is not the run\'s issue', () => {
  expect(parseCollecting('Amazing Spider-Man (2025) #33-35; Amazing Spider-Man #1000/Queen in Black #1 CGD 2026 (Amazing Spider-Man story)')).toEqual([
    { series: 'Amazing Spider-Man', year: 2025, numbers: ['33', '34', '35'], part: null },
  ])
})

test('a parenthesis that is not a year stays in the name', () => {
  expect(parseCollecting('Secret Wars (2015) #1-9, Free Comic Book Day 2015 (Secret Wars) #0 (A story)')).toEqual([
    { series: 'Secret Wars', year: 2015, numbers: nums(1, 9), part: null },
    { series: 'Free Comic Book Day 2015 (Secret Wars)', year: null, numbers: ['0'], part: 'A story' },
  ])
})

test('DC\'s lines: no years, prose around them', () => {
  expect(parseCollecting('Batman #46-50, as well as a story from Detective Comics #27.')).toEqual([
    { series: 'Batman', year: null, numbers: nums(46, 50), part: null },
    { series: 'Detective Comics', year: null, numbers: ['27'], part: 'material' },
  ])
  expect(parseCollecting('Batman #25-27 and 29-33.')).toEqual([
    { series: 'Batman', year: null, numbers: ['25', '26', '27'], part: null },
    { series: 'Batman', year: null, numbers: nums(29, 33), part: null },
  ])
  expect(parseCollecting('Batman #15-19 and Batman 2026 Annual #1.')).toEqual([
    { series: 'Batman', year: null, numbers: nums(15, 19), part: null },
    { series: 'Batman 2026 Annual', year: null, numbers: ['1'], part: null },
  ])
})

test('"stories from" is DC\'s way of naming whole issues; "a story from" is a part', () => {
  expect(collectingText('Collects stories&nbsp;from <i>Batman</i> #85-94 and <i>Batman Secret Files</i> #3, and features Punchline!'))
    .toBe('Batman #85-94 and Batman Secret Files #3, and features Punchline!')
  expect(parseCollecting('stories from Batman #85-94 and Batman Secret Files #3, and features Punchline!')).toEqual([
    { series: 'Batman', year: null, numbers: nums(85, 94), part: null },
    { series: 'Batman Secret Files', year: null, numbers: ['3'], part: null },
  ])
})

test('"issues" with no series leaves the series to the caller', () => {
  expect(parseCollecting('issues #21-24.')).toEqual([
    { series: null, year: null, numbers: nums(21, 24), part: null },
  ])
  expect(parseCollecting('issues #1-7 of Batman.')).toEqual([
    { series: 'Batman', year: null, numbers: nums(1, 7), part: null },
  ])
})

test('prose with no numbers in it claims nothing', () => {
  expect(parseCollecting('the first six issues, a series of brutal murders rocks Gotham')).toEqual([])
})

test('a point issue is one issue, not a range', () => {
  expect(parseCollecting('FANTASTIC FOUR (1998) #605-611 and #605.1 and FF (2011) #17-23.')).toEqual([
    { series: 'FANTASTIC FOUR', year: 1998, numbers: nums(605, 611), part: null },
    { series: 'FANTASTIC FOUR', year: 1998, numbers: ['605.1'], part: null },
    { series: 'FF', year: 2011, numbers: nums(17, 23), part: null },
  ])
})

// The blurb as the book page holds it, once the attribute is decoded: HTML, ending in the line.
const ASM_VOL_2 = '<b>Spider-Man is in for the battle of his life against Hellgate!</b><br><br>Peter Parker&rsquo;s life has been worse. He&rsquo;s got a steady job.<br><br>COLLECTING: Amazing Spider-Man (2025) #6-10'

test('the line is found at the foot of a Marvel blurb', () => {
  expect(collectingText(ASM_VOL_2)).toBe('Amazing Spider-Man (2025) #6-10')
})

test('the line is found mid-sentence in a DC blurb', () => {
  expect(collectingText('The thrilling second volume. Batman Vol. 2: Blood &amp; Money collects Batman #7-12 by Matt Fraction.'))
    .toBe('Batman #7-12 by Matt Fraction.')
})

test('a "collects" with no number after it is passed over for one that has', () => {
  expect(collectingText('COLLECTS: the entire run of the Detective Comics new 52 run, this is a perfect place to dive in. Collects: Detective Comics #0-26; Detective Comics Annual #1-2.'))
    .toBe('Detective Comics #0-26; Detective Comics Annual #1-2.')
})

test('Comic Vine\'s "in these tales from" and "stories from" say it too', () => {
  const graveyard = 'In these tales from BATMAN #0, 18-20, 28, 34 and BATMAN ANNUAL #2, look back to the early days.'
  expect(parseCollecting(collectingText(graveyard)!)).toEqual([
    { series: 'BATMAN', year: null, numbers: ['0'], part: null },
    { series: 'BATMAN', year: null, numbers: ['18', '19', '20'], part: null },
    { series: 'BATMAN', year: null, numbers: ['28'], part: null },
    { series: 'BATMAN', year: null, numbers: ['34'], part: null },
    { series: 'BATMAN ANNUAL', year: null, numbers: ['2'], part: null },
  ])
  expect(parseCollecting(collectingText('The Joker is back in these stories from BATMAN #35-40! For years, he has hidden.')!)).toEqual([
    { series: 'BATMAN', year: null, numbers: nums(35, 40), part: null },
  ])
})

test('no line at all is null', () => {
  expect(collectingText('<b>The Court of Owls</b><br>A new era begins.')).toBeNull()
  expect(collectingText('Collected in a new edition for the first time.')).toBeNull()
})

test('the blurb is the text without its collecting line', () => {
  expect(blurbText(ASM_VOL_2)).toBe(
    'Spider-Man is in for the battle of his life against Hellgate!\n\nPeter Parker’s life has been worse. He’s got a steady job.',
  )
})
