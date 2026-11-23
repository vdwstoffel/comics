import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseSearchResults, parseBookPage, searchUrl, bookUrl } from '../server/lib/prh.js'
import { collectingText } from '../server/lib/collectingLine.js'

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', 'prh', name), 'utf8')

test('a search reads its results and skips the menu\'s promoted books', () => {
  const ids = parseSearchResults(fixture('search-x-men.html'))
  // The menu links two readers' guides on every page; they are not results.
  expect(ids).not.toContain(706912)
  expect(ids).not.toContain(738749)
  expect(ids).toHaveLength(10)
  // In the page's order, each book once though it is linked three or four times.
  expect(ids.slice(0, 3)).toEqual([837695, 811012, 716025])
})

test('a book page gives the book, its blurb decoded to HTML', () => {
  const book = parseBookPage(fixture('book-asm-vol-2.html'))
  expect(book).toMatchObject({
    key: 'prh:797780',
    isbn: '9781302960735',
    url: 'https://www.penguinrandomhouse.com/books/797780/',
    coverUrl: 'https://images.penguinrandomhouse.com/cover/9781302960735',
    title: 'Amazing Spider-Man Vol. 2: Through The Gates Of Hell',
    onSale: '2026-03-03',
    format: 'TR',
  })
  expect(book!.about).toContain('<b>Spider-Man')
  expect(book!.about).toContain('Parker&rsquo;s')
  expect(collectingText(book!.about)).toBe('Amazing Spider-Man (2025) #6-10')
})

test('a page with no book on it is null', () => {
  expect(parseBookPage('<html><body>Not found</body></html>')).toBeNull()
  expect(parseBookPage('<div data-work="{not json"></div>')).toBeNull()
})

test('addresses', () => {
  expect(searchUrl('x-men jed mackay')).toBe('https://www.penguinrandomhouse.com/search/site?q=x-men+jed+mackay')
  expect(bookUrl(797780)).toBe('https://www.penguinrandomhouse.com/books/797780/')
})
