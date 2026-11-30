import { test, expect } from 'vitest'
import { stripHtml, summaryText, toBlocks } from '../server/lib/html.js'

test('stripHtml still flattens a fragment to one line', () => {
  expect(stripHtml('<p>Bruce <i>returns</i>.</p>')).toBe('Bruce returns.')
})

// The bug that makes stripHtml useless for a whole article: the heading fuses into the
// sentence after it — "…and Shapeshifter.OriginRoderick Kingsley was a famous…"
test('a heading does not fuse into the paragraph after it', () => {
  const blocks = toBlocks('<p>See Shapeshifter.</p><h2>Origin</h2><p>Roderick Kingsley was famous.</p>')
  expect(blocks).toEqual([
    { kind: 'para', text: 'See Shapeshifter.' },
    { kind: 'heading', level: 2, text: 'Origin' },
    { kind: 'para', text: 'Roderick Kingsley was famous.' },
  ])
})

test('heading levels are kept so sections nest', () => {
  const blocks = toBlocks('<h2>Major Story Arcs</h2><h3>Blackmail</h3><h4>Details</h4>')
  expect(blocks.map((b) => b.kind === 'heading' && b.level)).toEqual([2, 3, 4])
})

// Every link in a Comic Vine profile is relative — href="/hobgoblin/4005-26374/". Rendered
// inside the app they would resolve against our own origin and 404, so they become text.
test('a link is reduced to the words it wrapped', () => {
  const blocks = toBlocks('<p>See <a href="/hobgoblin/4005-26374/"><i>Hobgoblin (Macendale)</i></a> too.</p>')
  expect(blocks).toEqual([{ kind: 'para', text: 'See Hobgoblin (Macendale) too.' }])
})

test('inline emphasis is unwrapped, not dropped', () => {
  expect(toBlocks('<p>He was <b>very</b> <em>rich</em>.</p>')).toEqual([
    { kind: 'para', text: 'He was very rich.' },
  ])
})

test('a list keeps its items', () => {
  expect(toBlocks('<ul><li>Super Strength</li><li>Agility</li></ul>')).toEqual([
    { kind: 'list', items: ['Super Strength', 'Agility'] },
  ])
})

test('an ordered list is a list too', () => {
  expect(toBlocks('<ol><li>First</li><li>Second</li></ol>')).toEqual([
    { kind: 'list', items: ['First', 'Second'] },
  ])
})

// Six of these per profile, all hotlinked to Comic Vine, all redundant next to the portrait.
test('figures and their images are dropped', () => {
  const blocks = toBlocks('<p>Before.</p><figure><img src="x.jpg"><figcaption>A caption</figcaption></figure><p>After.</p>')
  expect(blocks).toEqual([
    { kind: 'para', text: 'Before.' },
    { kind: 'para', text: 'After.' },
  ])
})

test('noscript blocks are dropped', () => {
  expect(toBlocks('<noscript><img src="x.jpg"></noscript><p>Real text.</p>')).toEqual([
    { kind: 'para', text: 'Real text.' },
  ])
})

test('entities are decoded', () => {
  expect(toBlocks('<p>Peter &amp; MJ &quot;married&quot; &#39;97 &lt;here&gt;&nbsp;now</p>')).toEqual([
    { kind: 'para', text: 'Peter & MJ "married" \'97 <here> now' },
  ])
})

test('whitespace inside a block is collapsed', () => {
  expect(toBlocks('<p>Too\n\n   many     spaces</p>')).toEqual([
    { kind: 'para', text: 'Too many spaces' },
  ])
})

test('an empty block contributes nothing', () => {
  expect(toBlocks('<p></p><p>   </p><h2></h2><p>Kept.</p>')).toEqual([
    { kind: 'para', text: 'Kept.' },
  ])
})

test('no description means no blocks', () => {
  expect(toBlocks(undefined)).toEqual([])
  expect(toBlocks(null)).toEqual([])
  expect(toBlocks('')).toEqual([])
})

test('text outside any block tag is not lost', () => {
  expect(toBlocks('Loose words.<p>In a block.</p>')).toEqual([
    { kind: 'para', text: 'Loose words.' },
    { kind: 'para', text: 'In a block.' },
  ])
})

// --- summaryText: an issue description as the summary a comic is shown and saved with.

test('a summary keeps each paragraph on a line of its own', () => {
  expect(summaryText('<p><em><b>NEW FRIENDS, NEW ENEMIES!</b></em></p><p><em>Batman and Alfred have formed a tentative alliance.</em></p>'))
    .toBe('NEW FRIENDS, NEW ENEMIES!\nBatman and Alfred have formed a tentative alliance.')
})

test('a summary decodes the entities Comic Vine escapes', () => {
  expect(summaryText('<p>FRACTION &amp; CHING REACH THE CENTER &#8211; Spider&#x2011;Man&rsquo;s turn</p>'))
    .toBe('FRACTION & CHING REACH THE CENTER – Spider‑Man’s turn')
})

test('an escaped tag in a summary survives as text', () => {
  expect(summaryText('<p>Press &lt;here&gt; to read</p>')).toBe('Press <here> to read')
})

test('a heading in a summary is a line, not glued to the prose under it', () => {
  expect(summaryText('<p>Carnage unleashed!</p><h4>Plot</h4><p>Carnage invades Empire State University.</p>'))
    .toBe('Carnage unleashed!\nPlot\nCarnage invades Empire State University.')
})

test('the list of covers goes from a summary, heading and all', () => {
  expect(summaryText(
    '<p><em>CAP RETURNS!</em></p><h4>List of covers and their creators:</h4>'
    + '<table><thead><tr><th>Cover</th><th>Creator(s)</th></tr></thead>'
    + '<tbody><tr><td>B</td><td>Leinil Francis Yu &amp; Romulo Fajardo Jr.</td></tr></tbody></table>',
  )).toBe('CAP RETURNS!')
})

test('a heading followed only by another heading goes', () => {
  expect(summaryText('<p>Intro.</p><h4>Empty</h4><h4>Notes</h4><p>First appearance.</p>'))
    .toBe('Intro.\nNotes\nFirst appearance.')
})

test('a line break in a summary is a line break, as older issues list their stories', () => {
  expect(summaryText('<u><b>Features Include:</b></u><br/>Combat Casey<br/>Second Chance<br />The Red Horde!'))
    .toBe('Features Include:\nCombat Casey\nSecond Chance\nThe Red Horde!')
})

test('list items in a summary are lines', () => {
  expect(summaryText('<h2>Five stories:</h2><ul><li>Hands Off!</li><li>The Corpse!</li></ul>'))
    .toBe('Five stories:\nHands Off!\nThe Corpse!')
})

test('figures and empty paragraphs leave nothing in a summary', () => {
  expect(summaryText('<h4>Last Man!</h4><p><i>He looked like any other dogface.</i></p><figure data-x="1"><img src="x.jpg"></figure><p> </p><p>&nbsp;</p>'))
    .toBe('Last Man!\nHe looked like any other dogface.')
})

test('a description with nothing to say is no summary', () => {
  expect(summaryText('<br/>')).toBeUndefined()
  expect(summaryText('')).toBeUndefined()
  expect(summaryText(null)).toBeUndefined()
})

test('plain text with no markup is its own summary', () => {
  expect(summaryText('Just  words,   no tags.')).toBe('Just words, no tags.')
})

// The note under the table is Comic Vine's; the heading was the table's title, not the note's.
test('the list of covers goes with its heading even when a note follows the table', () => {
  expect(summaryText(
    "<p>WHAT'S A GOD TO A KING?</p><h4>List of covers and their creators:</h4>"
    + '<table><tr><td>A</td><td>Cover A</td></tr></table><p>Note: Includes an exclusive prelude to Demon Days.</p>',
  )).toBe("WHAT'S A GOD TO A KING?\nNote: Includes an exclusive prelude to Demon Days.")
})

test('a heading over prose is kept when a table comes later', () => {
  expect(summaryText('<h4>Plot</h4><p>Things happen.</p><table><tr><td>x</td></tr></table>'))
    .toBe('Plot\nThings happen.')
})
