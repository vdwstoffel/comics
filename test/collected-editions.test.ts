import { test, expect } from 'vitest'
import { namesAStory, pickStoryEditions, readCollectedEditions } from '../server/lib/collectedEditions.js'

// Cut down from The Amazing Spider-Man (1963)'s page on Comic Vine, as it was on 2026-11-29,
// with the hand-typed slips it has: a range with no "#", one with no closing bracket, "Vol:".
const ASM = `<p>The series continued until #441.</p><h2>Collected Editions</h2>
<h4><strong>Marvel Masterworks:</strong></h4><ul>
<li><a href="/mmw-1/4000-140400/" data-ref-id="4000-140400">Vol. 1</a> (#1-10)</li>
<li><a href="/mmw-18/4000-566715/" data-ref-id="4000-566715">Vol. 18</a> (#181-192</li></ul>
<h4><strong>Epic Collection:</strong></h4><ul>
<li>Vol. 1: <a href="/asm-epic-great-power/4050-77149/" data-ref-id="4050-77149">Great Power</a> (#1-17)</li>
<li>Vol: 24: <a href="https://comicvine.gamespot.com/asm-epic-spider-slayers/4050-147274/">Invasion of the Spider-Slayers</a> (368-377)</li>
<li>Vol. 25: <a href="https://comicvine.gamespot.com/asm-epic-maximum-car/4050-124287/">Maximum Carnage</a> (#378-380)</li>
<li>Vol. 27: The Clone Saga (#394-396)</li></ul>
<p>Complete, Ultimate &amp; Deluxe:</p><ul>
<li><a href="/kraven/4050-112703/" data-ref-id="4050-112703">Kraven's Last Hunt Deluxe</a> (#15 &amp; 293-294)</li>
<li><a href="/rotgg/4050-103849/" data-ref-id="4050-103849">Revenge of the Green Goblin</a> (Vol. 2's #20-29)</li>
<li><a href="/bnd/4000-527152/" data-ref-id="4000-527152">Brand New Day: The Complete Collection Vol. 1</a> (#546-564)</li></ul>
<p>Omnibuses:</p><ul><li><a href="/omni/4000-222986/">Volume One</a> (#1-38)</li></ul>
<p>From other collections:</p><ul><li><a href="/kirby/4050-83141/">King-Size Kirby</a> (#8)</li></ul>
<h4>Non-U.S. Collected Editions</h4><ul><li><a href="/de/4000-713394/">German: #1, #8</a></li></ul>
<h2>Trivia</h2><ul><li>Not a book (#1-2)</li></ul>`

test('a list is read as books under headings, with their links and ranges, however it was typed', () => {
  const books = readCollectedEditions(ASM)
  expect(books.slice(0, 7)).toEqual([
    { text: 'Vol. 1', heading: 'Marvel Masterworks', ref: { kind: 'issue', id: 140400 }, range: '#1-10' },
    { text: 'Vol. 18', heading: 'Marvel Masterworks', ref: { kind: 'issue', id: 566715 }, range: '#181-192' },
    { text: 'Vol. 1: Great Power', heading: 'Epic Collection', ref: { kind: 'volume', id: 77149 }, range: '#1-17' },
    { text: 'Vol. 24: Invasion of the Spider-Slayers', heading: 'Epic Collection', ref: { kind: 'volume', id: 147274 }, range: '368-377' },
    { text: 'Vol. 25: Maximum Carnage', heading: 'Epic Collection', ref: { kind: 'volume', id: 124287 }, range: '#378-380' },
    { text: 'Vol. 27: The Clone Saga', heading: 'Epic Collection', ref: null, range: '#394-396' },
    { text: "Kraven's Last Hunt Deluxe", heading: 'Complete, Ultimate & Deluxe', ref: { kind: 'volume', id: 112703 }, range: '#15 & 293-294' },
  ])
  // Nothing past the list's own section.
  expect(books.map((b) => b.text)).not.toContain('Not a book')
})

test('a run is grouped by its Epic Collection, then by books named for a story', () => {
  const picked = pickStoryEditions(readCollectedEditions(ASM), 'The Amazing Spider-Man')
  expect(picked.map((p) => [p.rank, p.title, p.range])).toEqual([
    [0, 'The Amazing Spider-Man Epic Collection Vol. 1: Great Power', '#1-17'],
    [0, 'The Amazing Spider-Man Epic Collection Vol. 24: Invasion of the Spider-Slayers', '368-377'],
    [0, 'The Amazing Spider-Man Epic Collection Vol. 25: Maximum Carnage', '#378-380'],
    [0, 'The Amazing Spider-Man Epic Collection Vol. 27: The Clone Saga', '#394-396'],
    [1, "Kraven's Last Hunt Deluxe", '#15 & 293-294'],
    // Its range is another volume's, so it has none here; its own record says what it holds.
    [1, 'Revenge of the Green Goblin', null],
    [1, 'Brand New Day: The Complete Collection Vol. 1', '#546-564'],
  ])
})

test('a book from another country is no book you are missing', () => {
  const html = `<h2>Collected Editions</h2><ul>
    <li><a href="/a/4050-1/">Batman: Detective Comics: League of Shadows</a> (#950-956) (German)</li>
    <li><a href="/b/4050-2/">Batman: Detective Comics Vol. 4: Deus Ex Machina</a> (#963-968)</li></ul>`
  expect(pickStoryEditions(readCollectedEditions(html), 'Detective Comics').map((p) => p.title))
    .toEqual(['Batman: Detective Comics Vol. 4: Deus Ex Machina'])
})

test('a book is named for a story, or for its run or the people who made it', () => {
  expect(namesAStory('Vol. 1: The Court of Owls', 'Batman')).toBe(true)
  expect(namesAStory('The Complete Clone Saga Epic Book 2', 'The Amazing Spider-Man')).toBe(true)
  expect(namesAStory('Venom by Donny Cates: Rex', 'Venom')).toBe(true)
  expect(namesAStory('Venom by Donny Cates Volume 1', 'Venom')).toBe(false)
  expect(namesAStory('Star Wars: Darth Vader by Kieron Gillen & Salvador Larroca', 'Darth Vader')).toBe(false)
  expect(namesAStory('The Next Chapter Volume One', 'The Amazing Spider-Man')).toBe(true)
  // The run's own book, called what the run is.
  expect(namesAStory('Secret Wars', 'Secret Wars')).toBe(true)
  expect(namesAStory('Avengers Volume 2', 'Avengers')).toBe(false)
})
