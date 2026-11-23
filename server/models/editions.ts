import { deriveSeriesName, seriesMatchKey, withoutSubtitle } from '../lib/seriesName.js'
import { EDITION_UNIVERSE_SQL, universeOf } from '../lib/universe.js'
import { removeFollowsForEdition } from './follows.js'
import type { FilterState } from './progress.js'
import type { Db, Edition, RunPart } from '../types.js'

interface EditionRow {
  id: number
  name: string
  folder: string
  publisher: string | null
  summary: string | null
  comicvine_id: number | null
  series_name: string | null
  cv_name: string | null
  cv_start_year: number | null
  cv_site_url: string | null
  collects_volume_id: number | null
  collects_cv_name: string | null
  collects_cv_start_year: number | null
  collects_cv_site_url: string | null
  collects_checked_at: string | null
  collects_proposal: string | null
  limited: number
  universe_pick: string | null
  cv_parts: string | null
  cv_parts_declined: string | null
  cv_parts_checked_at: string | null
  cv_parts_proposal: string | null
  cv_annuals: string | null
  cv_annuals_checked_at: string | null
  created_at: string
  book_count?: number
}

/**
 * A JSON list column, read back as a list. Anything that is not one - never written,
 * written by hand, or cut short - reads as empty: these columns add issues to a run, and
 * an unreadable one adding nothing is the safe failure.
 */
function listColumn<T>(stored: string | null | undefined, keep: (item: unknown) => item is T): T[] {
  if (!stored) return []
  try {
    const parsed: unknown = JSON.parse(stored)
    return Array.isArray(parsed) ? parsed.filter(keep) : []
  } catch {
    return []
  }
}

const isRunPart = (item: unknown): item is RunPart =>
  Number.isFinite((item as RunPart | null)?.volumeId)

const isVolumeId = (item: unknown): item is number => Number.isFinite(item)

function toEdition(row: EditionRow | undefined): Edition | undefined {
  if (!row) return undefined
  return {
    id: row.id, name: row.name, folder: row.folder,
    publisher: row.publisher ?? null, summary: row.summary ?? null,
    comicvineId: row.comicvine_id ?? null, seriesName: row.series_name ?? null,
    cvName: row.cv_name ?? null, cvStartYear: row.cv_start_year ?? null,
    cvSiteUrl: row.cv_site_url ?? null,
    collectsVolumeId: row.collects_volume_id ?? null,
    collectsCvName: row.collects_cv_name ?? null,
    collectsCvStartYear: row.collects_cv_start_year ?? null,
    collectsCvSiteUrl: row.collects_cv_site_url ?? null,
    collectsCheckedAt: row.collects_checked_at ?? null,
    collectsProposal: row.collects_proposal ?? null,
    limited: !!row.limited,
    universe: universeOf(row.universe_pick, row.cv_name, row.name, row.publisher),
    universePick: row.universe_pick ?? null,
    universeAuto: universeOf(null, row.cv_name, row.name, row.publisher),
    cvParts: listColumn(row.cv_parts, isRunPart),
    cvPartsDeclined: listColumn(row.cv_parts_declined, isVolumeId),
    cvPartsCheckedAt: row.cv_parts_checked_at ?? null,
    cvPartsProposal: row.cv_parts_proposal ?? null,
    cvAnnuals: listColumn(row.cv_annuals, isRunPart),
    cvAnnualsCheckedAt: row.cv_annuals_checked_at ?? null,
    createdAt: row.created_at, bookCount: row.book_count ?? undefined,
  }
}

/**
 * The series a new edition belongs to: derived from its name, then spelled the way the
 * library already spells it.
 *
 * Comic Vine names a run "The Amazing Spider-Man" and its annual "Amazing Spider-Man
 * Annual", so deriving alone leaves the two one article apart - two shelves, two folders,
 * for one series. Adopting the existing spelling verbatim puts the annual under the run
 * and keeps a single name in the column that names it.
 *
 * Only ever adopts a series that is already here, so nothing is invented. A series is
 * ordered by name so two candidates differing only by their article resolve the same way
 * on every call rather than however SQLite happened to return them.
 *
 * Failing that, the franchise the title hangs off: "Avengers: Armageddon" belongs under
 * Avengers, and without this every limited series becomes another series on the home
 * shelf - which is what four of them already were. The same "already here" rule carries
 * the weight, and it is the whole safety of it: "Miles Morales: Spider-Man" has exactly
 * this shape and is an ongoing in its own right, so it stays itself unless you happen
 * to own a series called Miles Morales.
 */
export function resolveSeriesName(db: Db, name: string): string {
  const derived = deriveSeriesName(name)
  const known = db
    .prepare(
      `SELECT DISTINCT series_name FROM edition
        WHERE series_name IS NOT NULL AND TRIM(series_name) <> ''
        ORDER BY series_name`,
    )
    .all() as Array<{ series_name: string }>

  const owned = (candidate: string): string | undefined => {
    const key = seriesMatchKey(candidate)
    return known.find((row) => seriesMatchKey(row.series_name) === key)?.series_name
  }

  const franchise = withoutSubtitle(derived)
  return owned(derived) ?? (franchise ? owned(franchise) : undefined) ?? derived
}

export function upsertEdition(
  db: Db,
  { name, folder, seriesName }: { name: string; folder: string; seriesName?: string | null },
): Edition {
  const existing = db.prepare('SELECT * FROM edition WHERE name = ?').get(name) as EditionRow | undefined
  if (existing) return toEdition(existing) as Edition
  const series = seriesName?.trim() || resolveSeriesName(db, name)
  // A limited series is one that had to lose a subtitle to find its franchise:
  // "Avengers: Armageddon" under Avengers. An annual adopting the run's spelling is an
  // article away, not a subtitle, so it is not one - and neither is a collection, which
  // deriveSeriesName already cuts back to the run's own name.
  const limited = seriesMatchKey(deriveSeriesName(name)) !== seriesMatchKey(series)
  const info = db
    .prepare('INSERT INTO edition (name, folder, series_name, limited, created_at) VALUES (?,?,?,?,?)')
    .run(name, folder, series, Number(limited), new Date().toISOString())
  return toEdition(db.prepare('SELECT * FROM edition WHERE id = ?').get(info.lastInsertRowid) as EditionRow) as Edition
}

export function getEdition(db: Db, id: number): Edition | undefined {
  return toEdition(db.prepare('SELECT * FROM edition WHERE id = ?').get(id) as EditionRow | undefined)
}

// Unread means unfinished, not untouched: a book with no read_progress row has never been
// opened, and one you are partway through still has pages left. Both are things you have
// yet to read, so both belong on the same shelf until they are completed.
const HAS_UNREAD = `EXISTS (
  SELECT 1 FROM book b2 LEFT JOIN read_progress p ON p.book_id = b2.id
  WHERE b2.edition_id = e.id AND (p.book_id IS NULL OR p.completed = 0))`

const HAS_READ = `EXISTS (
  SELECT 1 FROM book b2 JOIN read_progress p ON p.book_id = b2.id
  WHERE b2.edition_id = e.id AND p.completed = 1)`

// One rule for both: an edition matches a state when it holds at least one issue in it. A
// part-read edition is therefore both unread (issues left) and read (issues finished),
// which is what the tiles and their counts should say.
const READ_STATE_SQL: Record<FilterState, string> = {
  unread: HAS_UNREAD,
  read: HAS_READ,
}

// The same two states expressed against a book LEFT JOINed to its progress row,
// for counting and for listing the issues inside an edition.
export const BOOK_STATE_SQL: Record<FilterState, string> = {
  unread: '(p.book_id IS NULL OR p.completed = 0)',
  read: '(p.completed = 1)',
}

export interface EditionFilter {
  universe?: string
  readState?: FilterState
}

/** The rail's universe filter as a WHERE clause; `__unknown__` is the runs with none. */
export function universeClause(universe: string | undefined): { sql: string; params: unknown[] } | null {
  if (universe === '__unknown__') return { sql: `${EDITION_UNIVERSE_SQL} IS NULL`, params: [] }
  if (universe) return { sql: `${EDITION_UNIVERSE_SQL} = ?`, params: [universe] }
  return null
}

function buildEditionFilter({ universe, readState }: EditionFilter): {
  where: string
  params: unknown[]
} {
  const clauses: string[] = []
  const params: unknown[] = []

  const byUniverse = universeClause(universe)
  if (byUniverse) { clauses.push(byUniverse.sql); params.push(...byUniverse.params) }

  if (readState && READ_STATE_SQL[readState]) clauses.push(READ_STATE_SQL[readState])

  return { where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params }
}

export function listEditions(db: Db, opts?: EditionFilter): Edition[] {
  const { where, params } = buildEditionFilter(opts ?? {})
  // Under a filter the count must describe what the tile will actually open onto,
  // so it counts matching issues rather than every issue in the edition.
  const counted = opts?.readState ? BOOK_STATE_SQL[opts.readState] : 'b.id IS NOT NULL'
  return (db
    .prepare(`SELECT e.*, COUNT(CASE WHEN ${counted} THEN b.id END) AS book_count
              FROM edition e
              LEFT JOIN book b ON b.edition_id = e.id
              LEFT JOIN read_progress p ON p.book_id = b.id
              ${where}
              GROUP BY e.id ORDER BY e.name COLLATE NOCASE`)
    .all(...params) as EditionRow[])
    .map((r) => toEdition(r) as Edition)
}

export interface ReadStateFacet {
  name: FilterState
  count: number
}

/** Counts issues, not editions, so the numbers match what clicking through lists. */
export function listReadStates(db: Db): ReadStateFacet[] {
  const states: FilterState[] = ['unread', 'read']
  return states.map((name) => ({
    name,
    count: (db
      .prepare(`SELECT COUNT(*) AS n FROM book b
                LEFT JOIN read_progress p ON p.book_id = b.id
                WHERE ${BOOK_STATE_SQL[name]}`)
      .get() as { n: number }).n,
  }))
}

export interface UniverseFacet {
  name: string
  count: number
}

/** Runs per universe, for the rail. A run with none is counted by what is left over. */
export function listUniverses(db: Db): UniverseFacet[] {
  return (db
    .prepare(`SELECT universe AS name, COUNT(*) AS count
              FROM (SELECT ${EDITION_UNIVERSE_SQL} AS universe FROM edition e)
              WHERE universe IS NOT NULL
              GROUP BY universe
              ORDER BY universe COLLATE NOCASE`)
    .all() as Array<{ name: string; count: number }>)
}

// WARNING: Do NOT use updateEdition/EDITION_FIELDS to change an edition's `name`.
// Name changes must go through renameEdition() in services/library.ts, which also
// moves the files on disk and updates the `folder` column. Updating `name` directly
// here will leave files in the old folder and break the path invariant.
const EDITION_FIELDS: Record<string, string> = { publisher: 'publisher', summary: 'summary', comicvineId: 'comicvine_id', name: 'name', seriesName: 'series_name', cvName: 'cv_name', cvStartYear: 'cv_start_year', cvSiteUrl: 'cv_site_url', collectsVolumeId: 'collects_volume_id', collectsCvName: 'collects_cv_name', collectsCvStartYear: 'collects_cv_start_year', collectsCvSiteUrl: 'collects_cv_site_url', collectsCheckedAt: 'collects_checked_at', collectsProposal: 'collects_proposal', limited: 'limited', universePick: 'universe_pick', cvParts: 'cv_parts', cvPartsDeclined: 'cv_parts_declined', cvPartsCheckedAt: 'cv_parts_checked_at', cvPartsProposal: 'cv_parts_proposal', cvAnnuals: 'cv_annuals', cvAnnualsCheckedAt: 'cv_annuals_checked_at' }

export type EditionUpdate = Partial<Pick<Edition, 'publisher' | 'summary' | 'comicvineId' | 'name' | 'seriesName' | 'cvName' | 'cvStartYear' | 'cvSiteUrl' | 'collectsVolumeId' | 'collectsCvName' | 'collectsCvStartYear' | 'collectsCvSiteUrl' | 'collectsCheckedAt' | 'collectsProposal' | 'limited' | 'universePick' | 'cvParts' | 'cvPartsDeclined' | 'cvPartsCheckedAt' | 'cvPartsProposal' | 'cvAnnuals' | 'cvAnnualsCheckedAt'>>

export const EDITION_UPDATABLE_FIELDS = Object.keys(EDITION_FIELDS) as (keyof EditionUpdate)[]

/**
 * Everything a rename must carry over to the row it recreates: all updatable metadata
 * except the name itself. Derived from EDITION_FIELDS rather than listed by hand, so a
 * column added later is carried automatically instead of being silently dropped - which
 * is how publisher/summary/comicvineId and then the series name were each lost in turn.
 */
export function carryableMetadata(edition: Edition): EditionUpdate {
  const carried: Record<string, unknown> = {}
  for (const key of EDITION_UPDATABLE_FIELDS) {
    if (key === 'name') continue
    carried[key] = (edition as unknown as Record<string, unknown>)[key]
  }
  return carried as EditionUpdate
}

export function updateEdition(db: Db, id: number, fields: EditionUpdate): Edition | undefined {
  const sets: string[] = [], vals: unknown[] = []
  for (const [k, col] of Object.entries(EDITION_FIELDS)) {
    if (!(k in fields)) continue
    const value = (fields as Record<string, unknown>)[k]
    sets.push(`${col} = ?`)
    // SQLite has no boolean; `limited` is the only flag here and arrives as one. Nor a
    // list: the run's parts are stored as JSON, and an empty list as nothing at all.
    vals.push(
      typeof value === 'boolean' ? Number(value)
        : Array.isArray(value) ? (value.length ? JSON.stringify(value) : null)
          : value,
    )
  }
  if (sets.length) db.prepare(`UPDATE edition SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
  return getEdition(db, id)
}

/**
 * Write the folder column directly. Legitimate only from the reorganizer, which moves
 * the files this column describes in the same breath - see the warning above
 * EDITION_FIELDS about keeping name, folder and the files on disk in agreement.
 */
export function setEditionFolder(db: Db, id: number, folder: string): void {
  db.prepare('UPDATE edition SET folder = ? WHERE id = ?').run(folder, id)
}

/**
 * The edition that already holds a Comic Vine volume's run, if you have one.
 * `comicvine_id` IS the volume id, so this answers "do I already own some of this
 * series?" by identity rather than by name - the only reliable way to tell your
 * "Wolverine (2024)" from the 2026 relaunch that Comic Vine also just calls "Wolverine".
 * The column carries no unique constraint, so the lowest id wins for a stable answer.
 *
 * Failing that, the edition that took the volume in as a part of its run: Mortal Thor
 * #9 from the Latest tab belongs in Thor (2025), not in a new edition of its own. An
 * edition that IS the volume still wins - that is the stronger claim.
 */
export function getEditionByComicvineId(db: Db, comicvineId: number): Edition | undefined {
  const own = db
    .prepare('SELECT * FROM edition WHERE comicvine_id = ? ORDER BY id LIMIT 1')
    .get(comicvineId) as EditionRow | undefined
  if (own) return toEdition(own)
  return toEdition(db
    // json_each raises on malformed JSON, so a damaged column is read as an empty list
    // rather than taking every lookup down with it.
    .prepare(`SELECT e.* FROM edition e,
                json_each(CASE WHEN json_valid(e.cv_parts) THEN e.cv_parts END) part
               WHERE json_extract(part.value, '$.volumeId') = ?
               ORDER BY e.id LIMIT 1`)
    .get(comicvineId) as EditionRow | undefined)
}

/**
 * The edition a comic of this Comic Vine volume files into: the one the library already
 * has for it, under whatever it is called, or "Name (year)" for a new one. Null when the
 * volume has no name to give an edition.
 *
 * The edition you have wins over a composed name, which would otherwise file the comic
 * into a second edition beside the one already holding the run. A start year of 0 - which
 * the live library has - composes no year at all rather than "(0)".
 */
export function editionNameForVolume(
  db: Db,
  volumeId: number,
  volume: { name?: string; startYear?: number } | undefined,
): string | null {
  const existing = getEditionByComicvineId(db, volumeId)
  if (existing) return existing.name
  if (!volume?.name) return null
  const year = volume.startYear
  return Number.isInteger(year) && year! > 0 ? `${volume.name} (${year})` : volume.name
}

/**
 * Whether this is Unsorted, the edition a comic lands in when nothing was known about it
 * on the way in. It describes no volume and must never be given one.
 */
export function isUnsorted(edition: Pick<Edition, 'name'> | undefined): boolean {
  return edition?.name === 'Unsorted'
}

export function getEditionByName(db: Db, name: string): Edition | undefined {
  return toEdition(db.prepare('SELECT * FROM edition WHERE name = ?').get(name) as EditionRow | undefined)
}

export function deleteEdition(db: Db, id: number): void {
  // A follow names its edition by a polymorphic (kind, ref_id) key, which cannot carry a
  // foreign key, so this is what stands in for one. Every edition delete funnels through
  // here. It also matters beyond tidiness: rowids are reused, so a stale follow would
  // end up pointing at an unrelated edition created later.
  removeFollowsForEdition(db, id)
  db.prepare('DELETE FROM edition WHERE id = ?').run(id)
}
