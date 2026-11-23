import { test, expect, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { STAR_WARS, applyStarWarsTitles, isStarWarsName, universeOf } from '../server/lib/universe.js'
import { openDb } from '../server/db.js'
import { setStarWarsTitles } from '../server/models/settings.js'

// The list in force is the server's one rule; a test that edits it puts the built-in back.
afterEach(() => applyStarWarsTitles(null))

test('a volume Comic Vine calls Star Wars is Star Wars, whoever published it', () => {
  expect(universeOf(null, 'Star Wars: Doctor Aphra', null, 'Marvel')).toBe(STAR_WARS)
  expect(universeOf(null, 'Star Wars', null, 'Dark Horse Comics')).toBe(STAR_WARS)
  expect(universeOf(null, 'Journey to Star Wars: The Force Awakens - Shattered Empire', null, 'Marvel')).toBe(STAR_WARS)
})

// Darth Vader (2015) and (2017) are plain "Darth Vader" on Comic Vine.
test('the well-known Star Wars titles without "Star Wars" in them are Star Wars too', () => {
  for (const name of [
    'Darth Vader', 'Darth Maul', 'Vader Down', 'Kanan', 'Chewbacca', 'Lando', 'Han Solo',
    'Princess Leia', 'Obi-Wan & Anakin', 'Poe Dameron', 'Doctor Aphra', 'Jedi Knights',
    'Knights of the Old Republic', 'The High Republic', 'Boba Fett', 'The Mandalorian',
    'Ahsoka', 'Kylo Ren', 'Return of the Jedi', 'Clone Wars', 'TIE Fighter', 'Ewoks',
  ]) expect(isStarWarsName(name), name).toBe(true)
})

// "Empire", "Legacy" and "Republic" on their own would take these with them.
test('a title that only shares a generic word with Star Wars stays with its publisher', () => {
  expect(universeOf(null, 'Empire', null, 'IDW Publishing')).toBe('IDW Publishing')
  expect(universeOf(null, 'Marvel Legacy', null, 'Marvel')).toBe('Marvel')
  expect(universeOf(null, 'Amazing Spider-Man', null, 'Marvel')).toBe('Marvel')
  expect(universeOf(null, 'Batman', null, 'DC Comics')).toBe('DC Comics')
})

test('a run not matched to Comic Vine yet is read by its own name', () => {
  expect(universeOf(null, null, 'Star Wars (2020)', null)).toBe(STAR_WARS)
  expect(universeOf(null, null, 'Batman (2025)', null)).toBeNull()
})

test('a hand pick wins over the rule, either way', () => {
  expect(universeOf(STAR_WARS, 'Some Tie-In', null, 'Marvel')).toBe(STAR_WARS)
  expect(universeOf('Marvel', 'Star Wars: Something', null, 'Marvel')).toBe('Marvel')
})

test('an edited list catches a title the built-in one does not, and stops catching one removed', () => {
  expect(isStarWarsName('Tales of the Bad Batch')).toBe(false)
  applyStarWarsTitles(['Star Wars', 'Bad Batch'])
  expect(isStarWarsName('Tales of the Bad Batch')).toBe(true)
  expect(isStarWarsName('Darth Vader')).toBe(false)
})

test('a word must stand whole, and a phrase may span any spacing', () => {
  applyStarWarsTitles(['Sith', 'High Republic'])
  expect(isStarWarsName('Sithrak')).toBe(false)
  expect(isStarWarsName('Age of the Sith: Part 1')).toBe(true)
  expect(isStarWarsName('The  High   Republic')).toBe(true)
})

// Words, not patterns: what is typed is matched as typed.
test('brackets and dots are taken literally, so nothing typed can break the rule', () => {
  applyStarWarsTitles(['K-2SO (Special)', 'a.b'])
  expect(isStarWarsName('K-2SO (Special) #1')).toBe(true)
  expect(isStarWarsName('axb')).toBe(false)
})

test('an empty list shelves nothing under Star Wars by name', () => {
  applyStarWarsTitles(['', '  '])
  expect(universeOf(null, 'Star Wars', null, 'Marvel')).toBe('Marvel')
})

test('an edited list is the one in force after a restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'universe-'))
  try {
    const file = join(dir, 'test.sqlite')
    const db = openDb(file)
    setStarWarsTitles(db, ['Bad Batch'])
    db.close()
    applyStarWarsTitles(null)

    const reopened = openDb(file)
    expect(isStarWarsName('Bad Batch')).toBe(true)
    expect(isStarWarsName('Darth Vader')).toBe(false)
    reopened.close()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
