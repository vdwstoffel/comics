import Database from 'better-sqlite3'
import type { Db } from './types.js'
import { applyStarWarsTitles, universeOf } from './lib/universe.js'
import { getStarWarsTitles } from './models/settings.js'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS edition (
  id           INTEGER PRIMARY KEY,
  name         TEXT NOT NULL UNIQUE,
  folder       TEXT NOT NULL,
  publisher    TEXT,
  summary      TEXT,
  comicvine_id INTEGER,
  series_name  TEXT,
  created_at   TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS book (
  id           INTEGER PRIMARY KEY,
  edition_id   INTEGER NOT NULL REFERENCES edition(id) ON DELETE CASCADE,
  file_path    TEXT NOT NULL UNIQUE,
  title        TEXT,
  number       TEXT,
  page_count   INTEGER NOT NULL,
  file_size    INTEGER NOT NULL,
  writer       TEXT,
  penciller    TEXT,
  summary      TEXT,
  date         TEXT,
  comicvine_id INTEGER,
  comicinfo_synced INTEGER NOT NULL DEFAULT 0,
  added_at     TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS read_progress (
  book_id     INTEGER PRIMARY KEY REFERENCES book(id) ON DELETE CASCADE,
  last_page   INTEGER NOT NULL DEFAULT 0,
  completed   INTEGER NOT NULL DEFAULT 0,
  updated_at  TEXT NOT NULL,
  completed_at TEXT
);
`

const MIGRATION = `
CREATE TABLE IF NOT EXISTS book_credit (
  id INTEGER PRIMARY KEY,
  book_id INTEGER NOT NULL REFERENCES book(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  role TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_book_credit_book ON book_credit(book_id);
CREATE INDEX IF NOT EXISTS idx_book_credit_name ON book_credit(name);
CREATE TABLE IF NOT EXISTS book_tag (
  id INTEGER PRIMARY KEY,
  book_id INTEGER NOT NULL REFERENCES book(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  value TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_book_tag_book ON book_tag(book_id);
CREATE INDEX IF NOT EXISTS idx_book_tag_kind_value ON book_tag(kind, value);

CREATE TABLE IF NOT EXISTS comic_index (
  id          INTEGER PRIMARY KEY,
  title       TEXT NOT NULL,
  url         TEXT NOT NULL UNIQUE,
  category    TEXT NOT NULL,
  year        INTEGER,
  number      TEXT,
  imported_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_comic_index_category ON comic_index(category);

-- Gathers the handful of rows that could be a given missing issue. Without it each
-- lookup scans all 67,300 rows; with it, matching a whole edition's missing run costs
-- 31ms instead of 149ms.
CREATE INDEX IF NOT EXISTS idx_comic_index_number_year ON comic_index(number, year);

-- Comic Vine's issue list for a volume, so an edition can show the whole run without
-- asking Comic Vine on every page view. A running volume gains an issue a month, so this
-- is a cache with an age, not a source of truth - volume_cache records when we last asked.
-- It is a separate table because a volume Comic Vine lists NO issues for still has to
-- record the attempt; otherwise "no rows" and "never asked" are indistinguishable and it
-- would refetch forever.
CREATE TABLE IF NOT EXISTS volume_cache (
  volume_id  INTEGER PRIMARY KEY,
  fetched_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS volume_issue (
  volume_id   INTEGER NOT NULL,
  cv_issue_id INTEGER NOT NULL,
  number      TEXT,
  name        TEXT,
  cover_date  TEXT,
  site_url    TEXT,
  PRIMARY KEY (volume_id, cv_issue_id)
);

-- A story arc's issue list, for the same reason volume_issue exists: the arc page and every
-- issue's "Part 2 of 6" line would otherwise each cost a Comic Vine read. It is a cache with
-- an age for the same reason too - a running arc gains issues - and split in two so an arc
-- Comic Vine lists nothing for still records that we asked.
--
-- The position is stored rather than re-derived because the running order is a real
-- computation: getStoryArc sorts on store or cover dates, which are NOT in this table's
-- sort reach. Storing the resolved order is what keeps the arc page and the issue page
-- telling the same story.
CREATE TABLE IF NOT EXISTS arc_cache (
  arc_id     INTEGER PRIMARY KEY,
  name       TEXT,
  deck       TEXT,
  publisher  TEXT,
  image_url  TEXT,
  site_url   TEXT,
  fetched_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS arc_issue (
  arc_id      INTEGER NOT NULL,
  cv_issue_id INTEGER NOT NULL,
  position    INTEGER NOT NULL,
  number      TEXT,
  name        TEXT,
  volume_name TEXT,
  volume_id   INTEGER,
  cover_date  TEXT,
  store_date  TEXT,
  site_url    TEXT,
  PRIMARY KEY (arc_id, cv_issue_id)
);

-- The volumes Comic Vine offers for a series name, so opening the same search heading
-- twice costs one request rather than two. Comic Vine allows 200 requests an hour and a
-- single search can list two dozen series, which is what makes this a cache rather than a
-- convenience. Split in two for the same reason as volume_cache above: a series Comic Vine
-- knows nothing about still has to record that we asked, or it would be asked forever.
-- The order YOU put an arc's issues in, which outranks the one computed from dates.
-- Deliberately its own table rather than a column on arc_issue: a refresh wipes and
-- rewrites that table, and it would take your arrangement with it. Holds a whole-order
-- snapshot - every issue the arc had when you arranged it - so there is no sparse-pin
-- arithmetic to get wrong; lib/arcOrder decides where anything added since belongs.
CREATE TABLE IF NOT EXISTS arc_order (
  arc_id      INTEGER NOT NULL,
  cv_issue_id INTEGER NOT NULL,
  position    INTEGER NOT NULL,
  PRIMARY KEY (arc_id, cv_issue_id)
);

-- A paperback that collects comics, from Penguin Random House or - for one it no longer
-- lists - Comic Vine's record of it, kept so the weekly re-check of a run reads only the
-- books it has not seen lately. The key says which: 'prh:<work id>' or 'cv:<issue id>'. The
-- blurb is kept whole, collecting line and all: which issues a book holds is worked out
-- from it on every page view, against the run as it is that day, so a preorder claiming
-- issues not yet out joins its run when they come out.
CREATE TABLE IF NOT EXISTS paperback (
  key        TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  on_sale    TEXT,
  format     TEXT,
  about      TEXT NOT NULL,
  isbn       TEXT,
  url        TEXT NOT NULL,
  cover_url  TEXT,
  fetched_at TEXT NOT NULL
);
-- The books a lookup for a run found, by the run's Comic Vine volume - candidates, not
-- answers: lib/storyGroups decides what each one holds. Rewritten whole by each lookup,
-- and stamped in run_paperback_check, which is what says a run has been looked up at all.
-- A book from the run's own list on Comic Vine carries its rank there - 0 its Epic
-- Collection, 1 a book named for a story - and the issues the list says it holds.
CREATE TABLE IF NOT EXISTS run_paperback (
  volume_id     INTEGER NOT NULL,
  paperback_key TEXT NOT NULL,
  list_rank     INTEGER,
  list_range    TEXT,
  PRIMARY KEY (volume_id, paperback_key)
);
CREATE TABLE IF NOT EXISTS run_paperback_check (
  volume_id  INTEGER PRIMARY KEY,
  checked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cv_volume_search (
  query      TEXT PRIMARY KEY,
  fetched_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cv_volume_match (
  query        TEXT NOT NULL,
  cv_volume_id INTEGER NOT NULL,
  rank         INTEGER NOT NULL,
  name         TEXT,
  start_year   INTEGER,
  publisher    TEXT,
  issue_count  INTEGER,
  deck         TEXT,
  thumb_url    TEXT,
  site_url     TEXT,
  reprint      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (query, cv_volume_id)
);

-- Full-text index over titles. External-content table: the fts rows mirror comic_index
-- and are kept in sync by the triggers below, so any writer (server or the python
-- scraper) gets a correct index without having to remember to rebuild it.
CREATE VIRTUAL TABLE IF NOT EXISTS comic_index_fts
  USING fts5(title, content='comic_index', content_rowid='id');
CREATE TRIGGER IF NOT EXISTS comic_index_ai AFTER INSERT ON comic_index BEGIN
  INSERT INTO comic_index_fts(rowid, title) VALUES (new.id, new.title);
END;
CREATE TRIGGER IF NOT EXISTS comic_index_ad AFTER DELETE ON comic_index BEGIN
  INSERT INTO comic_index_fts(comic_index_fts, rowid, title) VALUES('delete', old.id, old.title);
END;
CREATE TRIGGER IF NOT EXISTS comic_index_au AFTER UPDATE ON comic_index BEGIN
  INSERT INTO comic_index_fts(comic_index_fts, rowid, title) VALUES('delete', old.id, old.title);
  INSERT INTO comic_index_fts(rowid, title) VALUES (new.id, new.title);
END;

-- The release days we have asked Comic Vine about. Separate from the issues for the
-- reason volume_cache is separate: a Wednesday we hold no issues for still has to record
-- that we asked, or "no rows" and "never asked" are the same thing and it refetches
-- forever. Filtering to two publishers makes an empty day a normal outcome rather than a
-- rare one, so this matters more here, not less.
CREATE TABLE IF NOT EXISTS release_day (
  day        TEXT PRIMARY KEY,
  fetched_at TEXT NOT NULL
);

-- Marvel and DC issues only. The publisher is carried on the row rather than joined from
-- the volume, so reading a day is one query: there is no separate publisher table,
-- because with a day cached forever it would save about one request a week.
CREATE TABLE IF NOT EXISTS release_issue (
  day         TEXT NOT NULL,
  cv_issue_id INTEGER NOT NULL,
  publisher   TEXT NOT NULL,
  volume_id   INTEGER NOT NULL,
  volume_name TEXT,
  number      TEXT,
  name        TEXT,
  cover_date  TEXT,
  cover_url   TEXT,
  site_url    TEXT,
  PRIMARY KEY (day, cv_issue_id)
);

-- The upcoming weeks we have asked Marvel about. Separate from the issues for the same
-- reason release_day is separate from release_issue: a week Marvel has announced nothing
-- for still has to record that we asked, or "no rows" and "never asked" are the same
-- thing and it refetches forever.
--
-- Keyed by publisher as well as week, not by week alone: each publisher is fetched on its
-- own, so one stamp per week would let a Marvel fetch mark DC fresh.
CREATE TABLE IF NOT EXISTS upcoming_week (
  week       TEXT NOT NULL,
  publisher  TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  PRIMARY KEY (week, publisher)
);

-- Solicited issues, which is to say promises rather than facts: dates slip and issues are
-- cancelled, so nothing here is ever read as permanent the way a past release_day is.
-- \`release_date\` is kept beside \`week\` rather than assumed equal to it - every issue
-- measured fell on its Wednesday, but grouping by what Marvel actually said costs one
-- column and cannot be wrong.
CREATE TABLE IF NOT EXISTS upcoming_issue (
  week         TEXT NOT NULL,
  publisher    TEXT NOT NULL,
  source_id    TEXT NOT NULL,
  headline     TEXT NOT NULL,
  series_name  TEXT NOT NULL,
  number       TEXT,
  release_date TEXT NOT NULL,
  cover_url    TEXT,
  site_url     TEXT NOT NULL,
  creators     TEXT,
  PRIMARY KEY (week, publisher, source_id)
);

-- Every download, alive or finished. \`position\` orders the live ones; the finished ones
-- are history until cleared. Live byte counts are deliberately NOT here - \`received\`
-- changes on every chunk and would be thousands of writes per download.
CREATE TABLE IF NOT EXISTS download_queue (
  id          INTEGER PRIMARY KEY,
  position    INTEGER NOT NULL,
  state       TEXT NOT NULL,
  url         TEXT NOT NULL,
  edition     TEXT,
  cv_issue_id INTEGER,
  label       TEXT,
  attempts    INTEGER NOT NULL DEFAULT 0,
  -- Set only when a retry is deferred, so a lone failing item cannot be taken again the
  -- instant it fails.
  not_before  TEXT,
  file_name   TEXT,
  book_id     INTEGER,
  error       TEXT,
  queued_at   TEXT NOT NULL,
  started_at  TEXT,
  finished_at TEXT,
  manual      INTEGER NOT NULL DEFAULT 0,
  -- The post the download link was parsed out of, kept rather than discarded after the
  -- parse: when the file host answers with a bot check instead of the comic, this is the
  -- page a browser can open, and without it a blocked row knows only an opaque /dls/ token.
  post_url    TEXT,
  -- Set when the download turned out to be a zip of several comics. The row is done; the
  -- comics wait in that collection for review. Not a foreign key: a collection is gone
  -- once filed or discarded, and the history row outlives it.
  collection_id INTEGER
);

-- The duplicate guard. Partial, so it covers live rows only: a comic that finished or
-- failed can be queued again, and two simultaneous presses are separated by the database
-- rather than by a check that could interleave.
CREATE UNIQUE INDEX IF NOT EXISTS idx_download_queue_live_issue
  ON download_queue(cv_issue_id)
  WHERE cv_issue_id IS NOT NULL AND state IN ('queued', 'running');

CREATE INDEX IF NOT EXISTS idx_download_queue_state_position
  ON download_queue(state, position);

-- Settings changed from the app rather than from the environment. One row per
-- setting; config.ts still owns everything read at boot. Generic on purpose: a
-- key/value table costs no more than a purpose-built one, and the next setting
-- then needs no migration.
CREATE TABLE IF NOT EXISTS setting (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- The runs, arcs and reading lists you are keeping up with. \`ref_id\` is edition.id for a
-- volume, Comic Vine's own arc id for an arc, and the id a list file declares for a reading
-- list: a download has to land in an edition's folder, so the edition is the thing a volume
-- follow must name, and neither an arc nor a list has a local row to name instead.
-- Polymorphic, so it carries no foreign key - the edition delete route drops a volume
-- follow with its edition, and the follow list prunes anything else that stops resolving.
CREATE TABLE IF NOT EXISTS follow (
  kind       TEXT NOT NULL,
  ref_id     INTEGER NOT NULL,
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (kind, ref_id)
);

-- Comics bound to a Comic Vine issue by typing its id, kept as a reminder list: a record
-- for a brand-new issue is often empty for days, so the bind works while no metadata
-- arrives yet. Nothing about a comic's behaviour depends on a row here.
-- book_id is the primary key so entering an id twice for one comic (correcting a typo)
-- updates the row instead of leaving a stale one beside it. cv_missing is a JSON array of
-- what the Comic Vine *response* lacked at the last read - not what the book lacks, which
-- cannot answer it, since a thin record no longer overwrites a book's own metadata.
-- checked_at is null until Comic Vine has been successfully read for this entry, which
-- is different from "read, and had everything" (checked_at set, cv_missing '[]').
CREATE TABLE IF NOT EXISTS cv_manual_entry (
  book_id     INTEGER PRIMARY KEY REFERENCES book(id) ON DELETE CASCADE,
  cv_issue_id INTEGER NOT NULL,
  created_at  TEXT NOT NULL,
  checked_at  TEXT,
  cv_missing  TEXT
);

-- Comics you have told the metadata follow-up list to stop showing. The list itself is
-- DERIVED from the books - a comic is on it while it has no cover date, no summary or no
-- credits, however it came to be matched - so there is no row anywhere to delete when you
-- are done with one, and without this table a dismissal would last until the next render.
--
-- Separate from cv_manual_entry on purpose, although it has the same shape. That table
-- answers "how was this comic matched?" and is written by applyIssueToBook; this one
-- answers "do you still want to be reminded?" and is written only by you. Merging them
-- would mean dismissing a note deleted the provenance with it, and a hand-typed id that
-- had been dismissed would be indistinguishable from one found through search.
--
-- The cascade is what keeps a deleted comic from leaving a dismissal behind: nothing else
-- prunes this table, and a later book reusing the id would silently inherit the verdict.
CREATE TABLE IF NOT EXISTS metadata_followup_dismissed (
  book_id      INTEGER PRIMARY KEY REFERENCES book(id) ON DELETE CASCADE,
  dismissed_at TEXT NOT NULL
);

-- What Comic Vine last said about a character, for the character's own page. Whole, as
-- JSON: the page shows every field and nothing queries inside it.
CREATE TABLE IF NOT EXISTS character_cache (
  cv_id      INTEGER PRIMARY KEY,
  data       TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);

-- When the background catch-up last read Comic Vine for a comic on the follow-up list.
-- What keeps a record Comic Vine has not filled in yet from being read every twenty
-- seconds: it waits its turn again after a few days. Nothing else reads it.
CREATE TABLE IF NOT EXISTS metadata_catchup (
  book_id  INTEGER PRIMARY KEY REFERENCES book(id) ON DELETE CASCADE,
  tried_at TEXT NOT NULL
);

-- The volume RECORD, as distinct from volume_issue's list of its issues. Every comic in a
-- bulk upload belongs to the same volume, and applying an issue fetches that volume for
-- its publisher - so adding forty comics asked Comic Vine the same question forty times,
-- against a budget of 200 an hour.
--
-- Unlike volume_cache there is no separate stamp table: a volume Comic Vine has no record
-- of raises rather than returning an empty one, so "asked and got nothing" is not a state
-- this cache has to tell apart from "never asked".
CREATE TABLE IF NOT EXISTS cv_volume (
  volume_id        INTEGER PRIMARY KEY,
  name             TEXT,
  publisher        TEXT,
  summary          TEXT,
  description_html TEXT,
  start_year       INTEGER,
  site_url         TEXT,
  fetched_at       TEXT NOT NULL
);

-- The last scrape of the release index, so "did Wednesday's check run, and what did it
-- find?" survives the container restarting. One row, replaced by each run: the question is
-- only ever about the latest, and the index itself is the history.
CREATE TABLE IF NOT EXISTS last_scrape (
  id           INTEGER PRIMARY KEY CHECK (id = 1),
  mode         TEXT NOT NULL,
  scheduled    INTEGER NOT NULL,
  total_pages  INTEGER NOT NULL,
  inserted     INTEGER NOT NULL,
  updated      INTEGER NOT NULL,
  unchanged    INTEGER NOT NULL,
  failed_pages INTEGER NOT NULL,
  error        TEXT,
  started_at   TEXT NOT NULL,
  finished_at  TEXT NOT NULL
);

-- Whether a followed reading list is followed in Core or Full. In the database rather than
-- the browser because Follow runs here: the next issue it queues has to come from the same
-- length the page counts in. Lists live in code (server/readingLists), so list_id is the id
-- a list file declares and there is nothing to reference. No row, or no follow, reads as
-- Core.
CREATE TABLE IF NOT EXISTS reading_list_length (
  list_id INTEGER PRIMARY KEY,
  length  TEXT NOT NULL CHECK (length IN ('core', 'full'))
);

-- Comics that arrived together - a zip of a run, or every part of a post that splits one
-- run across several zips - waiting for someone to check the matches before anything is
-- filed. The files themselves are the truth about what is left: \`dir\` names a folder
-- under stagingDir, filing a comic moves it out, and \`file_count\` is only that folder's
-- size remembered, so a glance at the queue does not list a directory twice a second.
-- \`parts\` is how many downloads were queued into it; which of them are still coming is
-- read off download_queue.collection_id rather than counted here twice.
CREATE TABLE IF NOT EXISTS collection (
  id         INTEGER PRIMARY KEY,
  label      TEXT NOT NULL,
  dir        TEXT NOT NULL UNIQUE,
  file_count INTEGER NOT NULL,
  parts      INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
`

function columnsOf(db: Db, table: string): string[] {
  return (db.pragma(`table_info(${table})`) as Array<{ name: string }>).map((r) => r.name)
}

/**
 * A folder of issues used to be called a "series" and the franchise above it a "group".
 * Both names sat one rung too low: the franchise is the series, and a folder holds one
 * edition of it. Renames the old tables in place so an existing library keeps its rows.
 *
 * Must run before SCHEMA - CREATE TABLE IF NOT EXISTS would otherwise leave an empty
 * `edition` table beside the populated `series` one, and the rename would never happen.
 */
function renameSeriesToEdition(db: Db): void {
  const tables = new Set(
    (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>)
      .map((r) => r.name),
  )
  if (!tables.has('series') || tables.has('edition')) return

  // RENAME TO rewrites book's foreign key to point at `edition` on its own.
  db.exec('ALTER TABLE series RENAME TO edition')
  if (columnsOf(db, 'edition').includes('group_name')) {
    db.exec('ALTER TABLE edition RENAME COLUMN group_name TO series_name')
  }
  if (tables.has('book') && columnsOf(db, 'book').includes('series_id')) {
    db.exec('ALTER TABLE book RENAME COLUMN series_id TO edition_id')
  }
}

/**
 * The first shape of the paperback tables held Penguin Random House books alone, by work id.
 * They are a cache, so the old ones are dropped rather than converted, and every run's look
 * forgotten with them: the next view of a run looks it up again, under the new keys.
 *
 * Must run before MIGRATION, whose CREATE TABLE IF NOT EXISTS would otherwise keep the old
 * run_paperback beside nothing that reads it.
 */
function dropFirstPaperbackTables(db: Db): void {
  const tables = new Set(
    (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>)
      .map((r) => r.name),
  )
  if (!tables.has('prh_book')) return
  db.exec('DROP TABLE prh_book')
  if (tables.has('run_paperback')) db.exec('DROP TABLE run_paperback')
  if (tables.has('run_paperback_check')) db.exec('DELETE FROM run_paperback_check')
}

export function openDb(dbPath: string): Db {
  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.function('universe_of', universeOf)

  renameSeriesToEdition(db)
  dropFirstPaperbackTables(db)
  db.exec(SCHEMA)

  // Additive migration: add new columns to book if missing
  const bookCols = columnsOf(db, 'book')
  if (!bookCols.includes('year')) db.exec('ALTER TABLE book ADD COLUMN year INTEGER')
  if (!bookCols.includes('cover_url')) db.exec('ALTER TABLE book ADD COLUMN cover_url TEXT')
  if (!bookCols.includes('cv_site_url')) db.exec('ALTER TABLE book ADD COLUMN cv_site_url TEXT')
  if (!bookCols.includes('publisher')) db.exec('ALTER TABLE book ADD COLUMN publisher TEXT')

  db.exec(MIGRATION)

  // When a comic was finished, kept apart from updated_at: the reader saves your place the
  // moment a comic opens, so updated_at says "last touched", and a run you only opened
  // jumped to the top of Last read. A comic finished before this column existed is dated
  // by its last touch, which is the nearest thing on record.
  if (!columnsOf(db, 'read_progress').includes('completed_at')) {
    db.transaction(() => {
      db.exec('ALTER TABLE read_progress ADD COLUMN completed_at TEXT')
      db.exec('UPDATE read_progress SET completed_at = updated_at WHERE completed = 1')
    })()
  }

  // Additive for the same reason as the book columns: a live database already has queue
  // rows, and rebuilding the table would risk them. DEFAULT 0 is what makes every row
  // queued before this column existed read as "chosen from search", which is what it was.
  // The CREATE TABLE in MIGRATION carries the column too, for fresh databases; this is the
  // line an existing one needs. It has to sit after db.exec(MIGRATION), which is where the
  // table is created.
  if (!columnsOf(db, 'download_queue').includes('manual')) {
    db.exec('ALTER TABLE download_queue ADD COLUMN manual INTEGER NOT NULL DEFAULT 0')
  }

  // Additive for the same reason: the post a link came from, so a row blocked by a bot
  // check can offer the page instead of the token. Rows queued before this column existed
  // read back without one and fall back to showing the url they have.
  if (!columnsOf(db, 'download_queue').includes('post_url')) {
    db.exec('ALTER TABLE download_queue ADD COLUMN post_url TEXT')
  }

  // Additive for the same reason: which collection a download unpacked into. Rows from
  // before it read back with none, which is true - none of them were collections.
  if (!columnsOf(db, 'download_queue').includes('collection_id')) {
    db.exec('ALTER TABLE download_queue ADD COLUMN collection_id INTEGER')
  }

  // Runs looked up before the run's own list on Comic Vine was read. Each run's look is
  // forgotten once, so its next view looks again and finds its list.
  if (!columnsOf(db, 'run_paperback').includes('list_rank')) {
    db.exec('ALTER TABLE run_paperback ADD COLUMN list_rank INTEGER')
    db.exec('ALTER TABLE run_paperback ADD COLUMN list_range TEXT')
    db.exec('DELETE FROM run_paperback_check')
  }

  // A collection table made before it counted parts. Every collection then was one zip,
  // which is what the default says.
  if (!columnsOf(db, 'collection').includes('parts')) {
    db.exec('ALTER TABLE collection ADD COLUMN parts INTEGER NOT NULL DEFAULT 1')
  }

  // Additive migration: character tags gained the Comic Vine id that says WHICH character
  // they are. Four different people have gone by "Hobgoblin"; the name alone can't pick one.
  if (!columnsOf(db, 'book_tag').includes('ext_id')) {
    db.exec('ALTER TABLE book_tag ADD COLUMN ext_id INTEGER')
  }

  // Editions that predate the grouping feature have no series of their own yet.
  if (!columnsOf(db, 'edition').includes('series_name')) {
    db.exec('ALTER TABLE edition ADD COLUMN series_name TEXT')
  }

  // The Comic Vine volume an edition belongs to: its canonical name and the year the
  // run started. Together they are the name this edition should carry.
  const editionCols = columnsOf(db, 'edition')
  if (!editionCols.includes('cv_name')) db.exec('ALTER TABLE edition ADD COLUMN cv_name TEXT')
  if (!editionCols.includes('cv_start_year')) db.exec('ALTER TABLE edition ADD COLUMN cv_start_year INTEGER')
  if (!editionCols.includes('cv_site_url')) db.exec('ALTER TABLE edition ADD COLUMN cv_site_url TEXT')

  // The Comic Vine volume this edition REPRINTS, which is a different question from the
  // one `comicvine_id` answers. Comic Vine gives each collected-edition line a volume of
  // its own, so one run of trades arrives as several editions whose own ids are all
  // correct and all different - and whose answer to "what does this collect?" is the
  // same. That shared answer is what gathers them onto one shelf.
  //
  // The name and year are denormalised here for the reason cv_name and cv_start_year are:
  // a shelf heading should not need a Comic Vine request, nor vanish when a cache is cold.
  //
  // `collects_checked_at` is what separates "nobody has looked" from "looked, and the
  // answer was no" - the same distinction volume_cache and release_day exist to keep.
  // Without it a decline is re-proposed on every page view.
  if (!editionCols.includes('collects_volume_id')) db.exec('ALTER TABLE edition ADD COLUMN collects_volume_id INTEGER')
  if (!editionCols.includes('collects_cv_name')) db.exec('ALTER TABLE edition ADD COLUMN collects_cv_name TEXT')
  if (!editionCols.includes('collects_cv_start_year')) db.exec('ALTER TABLE edition ADD COLUMN collects_cv_start_year INTEGER')
  if (!editionCols.includes('collects_cv_site_url')) db.exec('ALTER TABLE edition ADD COLUMN collects_cv_site_url TEXT')
  if (!editionCols.includes('collects_checked_at')) db.exec('ALTER TABLE edition ADD COLUMN collects_checked_at TEXT')
  // What Comic Vine suggested, held apart from what you confirmed.
  //
  // It cannot share the four columns above: those decide which shelf an edition is on,
  // and a suggestion nobody has agreed to must move nothing. Held at all because the
  // banner asks you to click through to Comic Vine and check it - which blurs the tab,
  // which refetches, which would otherwise run detection again or, worse, serve nothing
  // and make the banner vanish mid-decision. JSON because it is one opaque answer that
  // is written and read whole, never queried.
  if (!editionCols.includes('collects_proposal')) db.exec('ALTER TABLE edition ADD COLUMN collects_proposal TEXT')

  // Whether this is a limited series rather than a run of the series it is filed under.
  // Derived when the edition is created - having to strip a subtitle to find the
  // franchise is exactly what makes it a mini of one - and correctable by hand, the
  // same bargain series_name makes.
  if (!editionCols.includes('limited')) db.exec('ALTER TABLE edition ADD COLUMN limited INTEGER NOT NULL DEFAULT 0')

  // The universe this run is shelved in, picked by hand. Null - the usual case - means
  // the rule in lib/universe.ts decides, at read time, so a run that is re-matched or
  // renamed moves shelf with it. Only a run that rule gets wrong carries a value here.
  if (!editionCols.includes('universe_pick')) db.exec('ALTER TABLE edition ADD COLUMN universe_pick TEXT')

  // The other Comic Vine volumes this run's issues are filed under. Thor (2025) is
  // #1-6 and #800 up on its own volume, and #7-13 on a second one called Mortal Thor,
  // because the indicia changed for seven issues. One run, two volumes.
  //
  // On the edition rather than in a table of their own because a rename recreates the
  // edition row and carries its columns across - a separate table would be left
  // pointing at a row that no longer exists. JSON because each is a short list that is
  // written and read whole. The same confirmed-and-declined split as collects: a
  // suggestion moves nothing, and a No is not asked again.
  if (!editionCols.includes('cv_parts')) db.exec('ALTER TABLE edition ADD COLUMN cv_parts TEXT')
  if (!editionCols.includes('cv_parts_declined')) db.exec('ALTER TABLE edition ADD COLUMN cv_parts_declined TEXT')
  if (!editionCols.includes('cv_parts_checked_at')) db.exec('ALTER TABLE edition ADD COLUMN cv_parts_checked_at TEXT')
  if (!editionCols.includes('cv_parts_proposal')) db.exec('ALTER TABLE edition ADD COLUMN cv_parts_proposal TEXT')

  // The run's annual volumes - Batman Annual (2012) for Batman (2011) - found by name and
  // date and kept beside the parts rather than among them: an annual is read into the run,
  // but it is filed in an edition of its own, and a part is filed in the run.
  if (!editionCols.includes('cv_annuals')) db.exec('ALTER TABLE edition ADD COLUMN cv_annuals TEXT')
  if (!editionCols.includes('cv_annuals_checked_at')) db.exec('ALTER TABLE edition ADD COLUMN cv_annuals_checked_at TEXT')

  // An arc issue gained the id of the volume it belongs to, which is what decides where
  // a download of it lands. Arcs cached before this read back without one until their
  // next refresh; the download falls back to the volume's name meanwhile.
  if (!columnsOf(db, 'arc_issue').includes('volume_id')) {
    db.exec('ALTER TABLE arc_issue ADD COLUMN volume_id INTEGER')
  }

  // A volume search learned which of its answers are paperbacks and reprints. A search
  // cached before then would read back as all runs, so the cache is emptied rather than
  // left to age out: each series is asked again the next time it is looked at.
  if (!columnsOf(db, 'cv_volume_match').includes('reprint')) {
    db.transaction(() => {
      db.exec('ALTER TABLE cv_volume_match ADD COLUMN reprint INTEGER NOT NULL DEFAULT 0')
      db.exec('DELETE FROM cv_volume_match')
      db.exec('DELETE FROM cv_volume_search')
    })()
  }

  // Additive migration: comic_index gained year/number after first release
  const indexCols = columnsOf(db, 'comic_index')
  if (!indexCols.includes('year')) db.exec('ALTER TABLE comic_index ADD COLUMN year INTEGER')
  if (!indexCols.includes('number')) db.exec('ALTER TABLE comic_index ADD COLUMN number TEXT')

  // The Star Wars list from Settings → Home, so the rule is the edited one from the start.
  applyStarWarsTitles(getStarWarsTitles(db))

  return db
}
