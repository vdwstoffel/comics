import { test, expect } from 'vitest'
import { isReprintVolume } from '../server/lib/reprintVolume.js'

// Comic Vine's own words, read from the live API on 2026-11-23: the volume searches for
// "carnage" and "amazing spider-man", first issue name and description as they came back.

test('a first issue named for the book marks a collected line', () => {
  expect(isReprintVolume('Volume 1: Killing Me', null)).toBe(true) // Eddie Brock: Carnage (2025)
  expect(isReprintVolume('Vol. 2', null)).toBe(true) // Carnage: Carnage in Hell
  expect(isReprintVolume('Volume 2', null)).toBe(true) // Carnage Epic Collection
  expect(isReprintVolume('Volume One', null)).toBe(true) // Amazing Spider-Man Omnibus
  expect(isReprintVolume('TPB', null)).toBe(true)
  expect(isReprintVolume('HC', null)).toBe(true)
})

test('a description that opens by saying it reprints marks a reprint', () => {
  for (const html of [
    '<p>Trade paperback collecting Carnage (2022) #6-12.</p>',
    '<p>Hardcover omnibus collecting <a href="/x/4050-1/">Venom vs. Carnage</a>, Carnage</p>',
    '<p>Collects Carnage Reigns Alpha (2023) #1</p>',
    '<p>Collecting AMAZING SPIDER-MAN (1963) #403 and #410</p>',
    '<p>A hardcover book which reprints the Carnage USA miniseries.</p>',
    '<p>Series of deluxe hardcovers collecting Amazing Spider-Man.</p>',
    '<p>Black and White reprints of classic issues of Amazing Spider-Man</p>',
    '<p>Reprinting of Marvel Graphic Novel #22: Spider-Man - Hooky.</p>',
    // True Believers: one issue, reprinted for a dollar.
    '<p>Value priced reprint of <a href="/x/4050-2/">Amazing Spider-Man</a> #361.</p>',
  ]) {
    expect(isReprintVolume(null, html), html).toBe(true)
  }
})

// Runs name their collections too, and one-shots say where they were collected. Reading
// for "collect" anywhere in the description would hide the runs themselves.
test('a run that mentions its collections is not a reprint', () => {
  expect(isReprintVolume(null, '<p>Ongoing series.</p><h4>Collected Editions</h4><ul><li>Carnage: Born Again (#1-4)</li></ul>')).toBe(false)
  expect(isReprintVolume('In the Court of Crimson', '<h4>Collected Editions</h4><ul><li>Carnage Vol. 1</li></ul>')).toBe(false)
  expect(isReprintVolume('A Tangled Web We Weave', '<p>Collected in Carnage: Born Again.</p>')).toBe(false)
  expect(isReprintVolume('Mind Bomb!', '<p>One shot. Collected in Carnage Classic.</p>')).toBe(false)
  expect(isReprintVolume(null, '<p>A year after the Carnage U.S.A. mini-series, Carnage returns</p>')).toBe(false)
})

test('a run whose issue title only starts like a format word is not a reprint', () => {
  expect(isReprintVolume('Homecoming; Unmade In His Image', null)).toBe(false)
  expect(isReprintVolume('Volumes of Blood', null)).toBe(false)
})

test('a volume with neither is not a reprint', () => {
  expect(isReprintVolume(null, null)).toBe(false)
  expect(isReprintVolume('', '')).toBe(false)
})
