import { test, expect } from 'vitest'
import { openDb } from '../server/db.js'
import { upsertEdition, updateEdition, getEdition, listEditions, listUniverses } from '../server/models/editions.js'
import { insertBook, listLibraryBooks } from '../server/models/books.js'
import { listSeries } from '../server/models/series.js'
import type { Db } from '../server/types.js'

function seed(db: Db, name: string, publisher: string | null, cvName: string | null = null) {
  const edition = upsertEdition(db, { name, folder: name })
  updateEdition(db, edition.id, { publisher, cvName })
  insertBook(db, { editionId: edition.id, filePath: `${name}/1.cbz`, pageCount: 10, fileSize: 100 })
  return edition
}

function library(db: Db) {
  return {
    spiderMan: seed(db, 'Amazing Spider-Man (2022)', 'Marvel', 'The Amazing Spider-Man'),
    aphra: seed(db, 'Star Wars - Doctor Aphra (2020)', 'Marvel', 'Star Wars: Doctor Aphra'),
    vader: seed(db, 'Darth Vader (2015)', 'Marvel', 'Darth Vader'),
    batman: seed(db, 'Batman (2025)', 'DC Comics', 'Batman'),
    loose: seed(db, 'Unmatched Thing', null),
  }
}

const names = (editions: Array<{ name: string }>) => editions.map((e) => e.name).sort()

test('the rail counts Star Wars apart from the Marvel it is published by', () => {
  const db = openDb(':memory:')
  library(db)
  expect(listUniverses(db)).toEqual([
    { name: 'DC Comics', count: 1 },
    { name: 'Marvel', count: 1 },
    { name: 'Star Wars', count: 2 },
  ])
  db.close()
})

test('the universe filter narrows editions, series and the unread shelf alike', () => {
  const db = openDb(':memory:')
  library(db)
  expect(names(listEditions(db, { universe: 'Star Wars' })))
    .toEqual(['Darth Vader (2015)', 'Star Wars - Doctor Aphra (2020)'])
  expect(names(listEditions(db, { universe: 'Marvel' }))).toEqual(['Amazing Spider-Man (2022)'])
  expect(names(listEditions(db, { universe: '__unknown__' }))).toEqual(['Unmatched Thing'])
  expect(listSeries(db, { universe: 'DC Comics' }).map((s) => s.name)).toEqual(['Batman'])
  expect(listLibraryBooks(db, { readState: 'unread', universe: 'Star Wars' })).toHaveLength(2)
  db.close()
})

test('a run picked into a universe moves there, and back when the pick is cleared', () => {
  const db = openDb(':memory:')
  const { spiderMan } = library(db)

  updateEdition(db, spiderMan.id, { universePick: 'Star Wars' })
  expect(getEdition(db, spiderMan.id)).toMatchObject({
    universe: 'Star Wars', universePick: 'Star Wars', universeAuto: 'Marvel',
  })
  expect(listUniverses(db).find((u) => u.name === 'Marvel')).toBeUndefined()

  updateEdition(db, spiderMan.id, { universePick: null })
  expect(getEdition(db, spiderMan.id)).toMatchObject({ universe: 'Marvel', universePick: null })
  db.close()
})

// Comic Vine's record is left alone: Star Wars is shelved apart, but still Marvel's.
test('the publisher is not rewritten', () => {
  const db = openDb(':memory:')
  const { vader } = library(db)
  expect(getEdition(db, vader.id)).toMatchObject({ universe: 'Star Wars', publisher: 'Marvel' })
  db.close()
})
