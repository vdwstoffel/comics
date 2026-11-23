/**
 * Which universe a run is shelved in: the grouping the library rail and the reading-list
 * shelf are split by.
 *
 * Usually the publisher, which is Comic Vine's to say. Star Wars is the exception: Comic
 * Vine files it under Marvel (and the 1991-2014 books under Dark Horse), and that record
 * is left alone - the issue page still says Marvel. The universe is a shelf drawn on top
 * of it, so Star Wars stops being one more Marvel run among a thousand.
 */
export const STAR_WARS = 'Star Wars'

/**
 * The words and phrases only a Star Wars book carries - the list Settings → Home starts
 * with, and goes back to when restored. Most of Comic Vine's volumes say "Star Wars" in
 * the name, but not all - Darth Vader (2015) is just "Darth Vader". Generic words are kept
 * out on purpose: "Empire", "Legacy" and "Republic" would take Marvel Legacy and IDW's
 * Empire with them. A run this misses is moved by hand.
 */
export const DEFAULT_STAR_WARS_TITLES = [
  'Star Wars', 'Vader', 'Darth', 'Jedi', 'Sith', 'Skywalker', 'Leia', 'Han Solo',
  'Chewbacca', 'Lando', 'Poe Dameron', 'Aphra', 'Kanan', 'Obi-Wan', 'Yoda', 'Mace Windu',
  'Ahsoka', 'Andor', 'Thrawn', 'Fett', 'Kylo Ren', 'Mandalorian', 'Grogu', 'Ewok', 'Ewoks',
  'Clone Wars', 'Old Republic', 'High Republic', 'Rogue One', 'TIE Fighter',
]

/** A list as typed: trimmed, blanks dropped, and each kept once whatever its case. */
export function cleanTitles(titles: string[]): string[] {
  const seen = new Set<string>()
  return titles.map((t) => t.trim().replace(/\s+/g, ' ')).filter((t) => {
    const key = t.toLowerCase()
    if (!t || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * Plain words and phrases, never a pattern: what is typed is escaped, so a stray bracket
 * cannot break the rule. Each must stand as a whole word - letters or digits on neither
 * side - so "Sith" does not catch "Sithrak", and a phrase ending in a colon still matches.
 * Null for an empty list, which matches nothing.
 */
function matcherFor(titles: string[]): RegExp | null {
  const clean = cleanTitles(titles)
  if (!clean.length) return null
  const alternatives = clean.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+'))
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives.join('|')})(?![\\p{L}\\p{N}])`, 'iu')
}

/**
 * The list in force. Held here rather than read per call because the rule runs once per
 * run on every library query; openDb loads it, and saving it in Settings replaces it.
 */
let starWarsName = matcherFor(DEFAULT_STAR_WARS_TITLES)

/** Null puts the built-in list back. */
export function applyStarWarsTitles(titles: string[] | null): void {
  starWarsName = matcherFor(titles ?? DEFAULT_STAR_WARS_TITLES)
}

export function isStarWarsName(name: string | null | undefined): boolean {
  return !!name && !!starWarsName?.test(name)
}

/**
 * The universe a run is shelved in. A hand pick wins; then the name rule, read against
 * both Comic Vine's name for the volume and the run's own (a run that has not been
 * matched yet has only the latter); then the publisher. Null when there is none of these.
 *
 * Also registered as the SQL function universe_of(pick, cv_name, name, publisher), so the
 * rail's counts and its filter come from this one rule rather than a copy of it in SQL.
 * Not declared deterministic to SQLite: the answer changes when the list is edited.
 */
export function universeOf(
  pick: string | null | undefined,
  cvName: string | null | undefined,
  name: string | null | undefined,
  publisher: string | null | undefined,
): string | null {
  if (pick) return pick
  if (isStarWarsName(cvName) || isStarWarsName(name)) return STAR_WARS
  return publisher ?? null
}

/** The SQL that calls universe_of for the edition aliased `e`. */
export const EDITION_UNIVERSE_SQL = 'universe_of(e.universe_pick, e.cv_name, e.name, e.publisher)'
