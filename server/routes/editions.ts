import { createReadStream, existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  listEditions, getEdition, listUniverses, listReadStates, updateEdition,
} from '../models/editions.js'
import type { EditionUpdate } from '../models/editions.js'
import { listBooksByEdition, findBookByIssue } from '../models/books.js'
import { deriveReadState, getProgress, setProgress } from '../models/progress.js'
import { attemptFollowsForBook } from '../services/following.js'
import { renameEdition, removeEdition, reorganizeLibrary } from '../services/library.js'
import { createComicVine } from '../lib/comicvine.js'
import type { CvVolumeIssue } from '../lib/comicvine.js'
import { mergeRun, sharesNumbers } from '../lib/runParts.js'
import { heldRun, readVolumeIssues, detectRunPart as detectRunPartReal, spanOf } from '../services/runParts.js'
import type { RunPartSpan } from '../services/runParts.js'
import { readRunAnnuals, heldAnnuals } from '../services/runAnnuals.js'
import { interleaveAnnuals } from '../lib/runAnnuals.js'
import { getVolumeCached } from '../models/volumeRecord.js'
import { findMatchForIssue } from '../services/issueMatching.js'
import { startIssueDownload, issueLabel, pickedRow } from '../services/issueDownload.js'
import type { PickedRowBody } from '../services/issueDownload.js'
import { queueMissingIssues, missingMatchedIssues } from '../services/bulkIssueDownload.js'
import { fetchSourcePage } from '../lib/comicIndexSource.js'
import { detectCollects as detectCollectsReal } from '../services/detectCollects.js'
import type { CollectsProposal } from '../services/detectCollects.js'
import { editionFilterOf, readStateOf } from './filters.js'
import type { LibraryQuery } from './filters.js'
import { getComicVineKey } from '../models/settings.js'
import type { App, Ctx, Edition } from '../types.js'

interface IdParams { id: string }
interface EditEditionBody { name?: string; seriesName?: string; limited?: boolean; universe?: string | null }

/** The stored suggestion. Unparseable means nobody suggested anything worth keeping. */
function readProposal(stored: string | null): CollectsProposal | null {
  if (!stored) return null
  try {
    const parsed = JSON.parse(stored) as CollectsProposal
    return Number.isFinite(parsed?.volumeId) ? parsed : null
  } catch {
    return null
  }
}

interface CollectsBody {
  volumeId: number
  name?: string | null
  startYear?: number | null
  siteUrl?: string | null
}

export interface EditionRouteOpts {
  /** Injected so tests never touch the network. */
  fetchPage?: (url: string) => Promise<string>
  /** Injected for the same reason: detection reads Comic Vine's prose. */
  detect?: typeof detectCollectsReal
  /** Names a volume set by hand. Injected so tests never touch the network. */
  lookupVolume?: (id: number) => Promise<{ name?: string; startYear?: number; siteUrl?: string }>
  /** Puts the files where the answer says they belong. Injected: it moves real files. */
  refile?: (ctx: Ctx) => Promise<unknown>
  /** The pause between issues of a "Get all" walk. Injected as 0 by tests. */
  bulkDelayMs?: number
  /** Injected so tests decide what Comic Vine's prose suggests. */
  detectRunPart?: typeof detectRunPartReal
}

/**
 * How long a look for the run's other volumes stands. A rename lands mid-run - Mortal
 * Thor was announced while Thor (2025) was already on the shelf - so unlike collects the
 * question is put again, weekly, until it has an answer.
 */
const RUN_PARTS_RECHECK_MS = 7 * 24 * 60 * 60 * 1000

/** The stored suggestion, unless it has since been answered either way. */
function readPartProposal(edition: Edition): RunPartSpan | null {
  if (!edition.cvPartsProposal) return null
  try {
    const parsed = JSON.parse(edition.cvPartsProposal) as RunPartSpan
    if (!Number.isFinite(parsed?.volumeId)) return null
    const answered = edition.cvParts.some((p) => p.volumeId === parsed.volumeId)
      || edition.cvPartsDeclined.includes(parsed.volumeId)
    return answered ? null : parsed
  } catch {
    return null
  }
}

interface RunPartBody {
  volumeId: number
  name?: string | null
  startYear?: number | null
  siteUrl?: string | null
}

export default async function editionRoutes(app: App, opts: EditionRouteOpts = {}) {
  const {
    fetchPage = fetchSourcePage,
    bulkDelayMs,
    detect = detectCollectsReal,
    detectRunPart = detectRunPartReal,
    lookupVolume = (volumeId: number) =>
      createComicVine({ apiKey: () => getComicVineKey(app.db) }).getVolume(volumeId),
    refile = reorganizeLibrary,
  } = opts

  /**
   * Re-file after the link changed. A failure here is not a failure of the answer: the
   * column is written, the app already draws the new shelf, and the next scan moves
   * whatever this could not. Losing the answer over a file that would not budge would
   * be the worse trade.
   */
  async function refileQuietly() {
    try {
      await refile({ db: app.db, config: app.config })
    } catch (err) {
      app.log.warn({ err }, 'could not re-file after a collects change')
    }
  }

  app.get<{ Querystring: LibraryQuery }>('/api/editions', async (req) => {
    return { editions: listEditions(app.db, editionFilterOf(req.query)) }
  })

  app.get('/api/universes', async () => ({ universes: listUniverses(app.db) }))

  app.get('/api/read-states', async () => ({ readStates: listReadStates(app.db) }))

  app.get<{ Params: IdParams; Querystring: LibraryQuery }>('/api/editions/:id', async (req, reply) => {
    const edition = getEdition(app.db, Number(req.params.id))
    if (!edition) return reply.code(404).send({ error: 'edition not found' })
    const books = listBooksByEdition(app.db, edition.id, readStateOf(req.query.readState))
      .map((b) => deriveReadState(app.db, b))
    return { edition, books }
  })

  app.get<{ Params: IdParams }>('/api/editions/:id/thumbnail', async (req, reply) => {
    const books = listBooksByEdition(app.db, Number(req.params.id))
    if (!books.length) return reply.code(404).send({ error: 'no books' })
    const p = join(app.config.thumbsDir, `${books[0].id}.webp`)
    if (!existsSync(p)) return reply.code(404).send({ error: 'no thumbnail' })
    reply.type('image/webp')
    return createReadStream(p)
  })

  app.patch<{ Params: IdParams; Body: EditEditionBody }>('/api/editions/:id', async (req, reply) => {
    const wantsRename = req.body?.name !== undefined
    const wantsReseries = req.body?.seriesName !== undefined
    const wantsLimited = typeof req.body?.limited === 'boolean'
    // A string picks a universe; null or an empty one hands the run back to the rule.
    const wantsUniverse = req.body?.universe === null || typeof req.body?.universe === 'string'
    if (!wantsRename && !wantsReseries && !wantsLimited && !wantsUniverse) {
      return reply.code(400).send({ error: 'name, seriesName, limited or universe is required' })
    }

    const name = (req.body?.name ?? '').trim()
    if (wantsRename && !name) return reply.code(400).send({ error: 'name is required' })

    const existing = getEdition(app.db, Number(req.params.id))
    if (!existing) return reply.code(404).send({ error: 'edition not found' })

    // A series change touches one column; a rename also moves files on disk.
    if (wantsReseries) {
      updateEdition(app.db, existing.id, { seriesName: req.body!.seriesName!.trim() || null })
    }
    // Which section of the series page this belongs under. Moves nothing: a limited
    // series is filed under its franchise either way.
    if (wantsLimited) updateEdition(app.db, existing.id, { limited: req.body!.limited! })
    // Which shelf of the rail it sits on. Like `limited`, a heading and not a place:
    // the files stay where they are.
    if (wantsUniverse) updateEdition(app.db, existing.id, { universePick: req.body!.universe?.trim() || null })

    if (!wantsRename) {
      // A series change moves an edition into a different folder, so the files follow -
      // the same bargain a collects change makes. Not for `limited`, which decides
      // which heading it is drawn under and nothing about where it lives; and not when
      // renaming, because renameEdition moves the files itself just below.
      if (wantsReseries) await refileQuietly()
      return { edition: getEdition(app.db, existing.id) }
    }

    const result = await renameEdition({ db: app.db, config: app.config }, existing.id, name)
    return { edition: result.edition }
  })

  // An edition whose books were matched before the volume was recorded has no
  // suggestion to show. Walk to the first matched book and resolve its volume once.
  /**
   * What this edition reprints: the stored answer when there is one, otherwise a
   * proposal worked out from Comic Vine.
   *
   * Comic Vine is asked exactly once per edition, ever. `collects_checked_at` is what
   * records that the question was put, so a decline - or a look that found nothing -
   * is not re-proposed on every page view. Nothing here writes the link itself.
   */
  app.get<{ Params: IdParams; Querystring: { recheck?: string } }>(
    '/api/editions/:id/collects',
    async (req, reply) => {
      const edition = getEdition(app.db, Number(req.params.id))
      if (!edition) return reply.code(404).send({ error: 'edition not found' })

      // Confirmed: the stored link is the answer, and Comic Vine is not consulted again.
      if (edition.collectsVolumeId != null) {
        return {
          proposal: {
            volumeId: edition.collectsVolumeId,
            name: edition.collectsCvName,
            startYear: edition.collectsCvStartYear,
            siteUrl: edition.collectsCvSiteUrl,
          },
          confirmed: true,
          checkedAt: edition.collectsCheckedAt,
        }
      }

      // Already asked. Serve what Comic Vine said last time rather than asking again -
      // and rather than serving nothing, which would make the banner disappear the
      // moment you tabbed away to check the link it is asking you to check.
      if (edition.collectsCheckedAt && req.query.recheck !== '1') {
        return {
          proposal: readProposal(edition.collectsProposal),
          confirmed: false,
          checkedAt: edition.collectsCheckedAt,
        }
      }

      // Nothing to go on yet: this edition has no volume of its own, so detection would
      // return null for a reason that says nothing about what it collects. Asking is
      // deferred rather than answered, or pressing "Check Comic Vine" and coming back
      // would find the question already closed.
      if (!edition.comicvineId) return { proposal: null, confirmed: false, checkedAt: null }

      const cv = createComicVine({ apiKey: () => getComicVineKey(app.db) })
      let proposal: CollectsProposal | null
      try {
        proposal = await detect({ db: app.db, cv }, edition.id)
      } catch {
        // A missing key, a rate limit, a network blip. None of those are an answer, and
        // recording them as one would close the question for good.
        return { proposal: null, confirmed: false, checkedAt: null }
      }

      // Comic Vine answered - even if the answer was "nothing". That is worth recording:
      // it is what stops the question being put again on every page view.
      const checkedAt = new Date().toISOString()
      updateEdition(app.db, edition.id, {
        collectsCheckedAt: checkedAt,
        collectsProposal: proposal ? JSON.stringify(proposal) : null,
      })
      return { proposal, confirmed: false, checkedAt }
    },
  )

  /** Yes: this edition reprints that volume. The one thing that writes the link. */
  app.put<{ Params: IdParams; Body: CollectsBody }>('/api/editions/:id/collects', async (req, reply) => {
    const edition = getEdition(app.db, Number(req.params.id))
    if (!edition) return reply.code(404).send({ error: 'edition not found' })
    const volumeId = Number(req.body?.volumeId)
    if (!Number.isFinite(volumeId)) return reply.code(400).send({ error: 'volumeId required' })

    // Set by hand, a volume id is all you have to type. The name is what the shelf is
    // headed with, so it is looked up rather than left blank - and a Comic Vine that
    // will not answer is no reason to refuse a link the user is sure of.
    const named = req.body.name != null ? req.body : {
      ...req.body,
      ...(await lookupVolume(volumeId).catch(() => ({})) as Partial<CollectsBody>),
    }

    updateEdition(app.db, edition.id, {
      collectsVolumeId: volumeId,
      collectsCvName: named.name ?? null,
      collectsCvStartYear: named.startYear ?? null,
      collectsCvSiteUrl: named.siteUrl ?? null,
      collectsCheckedAt: new Date().toISOString(),
      // The suggestion has served its purpose; the answer is the link now.
      collectsProposal: null,
    })
    // A comic moved into a volume moves on disk with it. The next scan would heal it
    // anyway, but until then the folders would disagree with the app.
    await refileQuietly()
    return { edition: getEdition(app.db, edition.id) }
  })

  /**
   * No. Both "this collects nothing" and taking back a confirmation that was wrong -
   * which is the failure the confirmation step exists to guard, so it has to be
   * reversible. The stamp stays, so the question is not asked again.
   */
  app.delete<{ Params: IdParams }>('/api/editions/:id/collects', async (req, reply) => {
    const edition = getEdition(app.db, Number(req.params.id))
    if (!edition) return reply.code(404).send({ error: 'edition not found' })

    updateEdition(app.db, edition.id, {
      collectsVolumeId: null,
      collectsCvName: null,
      collectsCvStartYear: null,
      collectsCvSiteUrl: null,
      collectsCheckedAt: edition.collectsCheckedAt ?? new Date().toISOString(),
      // Declined, so the suggestion goes too. ?recheck=1 is how you ask again.
      collectsProposal: null,
    })
    await refileQuietly()
    return { edition: getEdition(app.db, edition.id) }
  })

  /**
   * The run's other Comic Vine volumes: the ones you said belong to it, and the one Comic
   * Vine's own note suggests, if any.
   *
   * Looked for again a week after the last look, because a rename happens to a run you
   * already have. A volume you answered - Yes or No - is never suggested again.
   */
  app.get<{ Params: IdParams; Querystring: { recheck?: string } }>(
    '/api/editions/:id/parts',
    async (req, reply) => {
      const edition = getEdition(app.db, Number(req.params.id))
      if (!edition) return reply.code(404).send({ error: 'edition not found' })

      const parts = edition.cvParts.map((part) => spanOf(app.db, part))
      const checked = edition.cvPartsCheckedAt
        && Date.now() - new Date(edition.cvPartsCheckedAt).getTime() < RUN_PARTS_RECHECK_MS
      // Served from what was found last time - the suggestion links to Comic Vine for
      // checking, and coming back from that tab must not find the question gone.
      if (checked && req.query.recheck !== '1') {
        return { parts, proposal: readPartProposal(edition), checkedAt: edition.cvPartsCheckedAt }
      }
      if (edition.comicvineId == null || !getComicVineKey(app.db)) {
        return { parts, proposal: null, checkedAt: null }
      }

      let proposal: RunPartSpan | null
      try {
        const cv = createComicVine({ apiKey: () => getComicVineKey(app.db) })
        proposal = await detectRunPart({ db: app.db, cv }, edition)
      } catch {
        // Not an answer: a look that failed must not stand for a week as one that found
        // nothing.
        return { parts, proposal: null, checkedAt: edition.cvPartsCheckedAt }
      }

      const checkedAt = new Date().toISOString()
      updateEdition(app.db, edition.id, {
        cvPartsCheckedAt: checkedAt,
        cvPartsProposal: proposal ? JSON.stringify(proposal) : null,
      })
      return { parts, proposal, checkedAt }
    },
  )

  /**
   * Yes: that volume's issues are part of this run. Confirming a suggestion and pasting a
   * link by hand both land here.
   *
   * A volume sharing an issue number with the run is refused, from either. Two different
   * #7s side by side is not one run, and it is the mistake a pasted link is most likely
   * to be - the previous volume of the same title.
   */
  app.put<{ Params: IdParams; Body: RunPartBody }>('/api/editions/:id/parts', async (req, reply) => {
    const edition = getEdition(app.db, Number(req.params.id))
    if (!edition) return reply.code(404).send({ error: 'edition not found' })
    if (edition.comicvineId == null) return reply.code(409).send({ reason: 'no-volume', error: 'match this edition to Comic Vine first' })
    const volumeId = Number(req.body?.volumeId)
    if (!Number.isSafeInteger(volumeId) || volumeId <= 0) return reply.code(400).send({ error: 'volumeId required' })
    if (volumeId === edition.comicvineId) {
      return reply.code(409).send({ reason: 'own-volume', error: "that is this run's own volume" })
    }
    if (edition.cvParts.some((p) => p.volumeId === volumeId)) return { edition }

    const cv = createComicVine({ apiKey: () => getComicVineKey(app.db) })
    const own = await readVolumeIssues(app.db, cv, edition.comicvineId)
    const theirs = await readVolumeIssues(app.db, cv, volumeId)
    // Without both lists there is nothing to check the volume against, and nothing of it
    // to draw either.
    if (!own || !theirs) {
      return reply.code(502).send({ reason: 'unreadable', error: 'could not read that volume from Comic Vine' })
    }
    if (sharesNumbers(own.issues, theirs.issues)) {
      return reply.code(409).send({ reason: 'overlap', error: "that volume shares issue numbers with this run" })
    }

    // Typed by hand, a volume id is all there is; the name is what its issues are matched
    // and filed under, so it is looked up rather than left blank.
    const named = req.body.name != null ? req.body : {
      ...req.body,
      ...(await getVolumeCached(app.db, cv, volumeId) ?? {}),
    }
    const part = {
      volumeId,
      name: named.name ?? null,
      startYear: named.startYear ?? null,
      siteUrl: named.siteUrl ?? null,
    }
    updateEdition(app.db, edition.id, {
      cvParts: [...edition.cvParts, part],
      cvPartsDeclined: edition.cvPartsDeclined.filter((id) => id !== volumeId),
      cvPartsProposal: readPartProposal(edition)?.volumeId === volumeId ? null : edition.cvPartsProposal,
    })
    return { edition: getEdition(app.db, edition.id) }
  })

  /**
   * No: that volume is not part of this run. Declining a suggestion and taking back a
   * Yes that was wrong are the same answer, and both are remembered so it is not
   * suggested again.
   */
  app.delete<{ Params: IdParams & { volumeId: string } }>(
    '/api/editions/:id/parts/:volumeId',
    async (req, reply) => {
      const edition = getEdition(app.db, Number(req.params.id))
      if (!edition) return reply.code(404).send({ error: 'edition not found' })
      const volumeId = Number(req.params.volumeId)
      if (!Number.isSafeInteger(volumeId)) return reply.code(400).send({ error: 'volumeId required' })

      updateEdition(app.db, edition.id, {
        cvParts: edition.cvParts.filter((p) => p.volumeId !== volumeId),
        cvPartsDeclined: edition.cvPartsDeclined.includes(volumeId)
          ? edition.cvPartsDeclined
          : [...edition.cvPartsDeclined, volumeId],
        cvPartsProposal: readPartProposal(edition)?.volumeId === volumeId ? null : edition.cvPartsProposal,
      })
      return { edition: getEdition(app.db, edition.id) }
    },
  )

  app.post<{ Params: IdParams }>('/api/editions/:id/comicvine-volume', async (req, reply) => {
    const edition = getEdition(app.db, Number(req.params.id))
    if (!edition) return reply.code(404).send({ error: 'edition not found' })

    const matched = listBooksByEdition(app.db, edition.id).find((b) => b.comicvineId)
    if (!matched) return { matched: false }

    const cv = createComicVine({ apiKey: () => getComicVineKey(app.db) })
    const issue = await cv.getIssue(matched.comicvineId as number)
    if (!issue.volumeId) return { matched: false }
    const volume = await cv.getVolume(issue.volumeId)

    const patch: EditionUpdate = {
      cvName: volume.name ?? null,
      cvStartYear: volume.startYear ?? null,
      cvSiteUrl: volume.siteUrl ?? null,
    }
    if (volume.publisher && !edition.publisher) patch.publisher = volume.publisher
    if (!edition.comicvineId) patch.comicvineId = Number(issue.volumeId)
    updateEdition(app.db, edition.id, patch)

    return { matched: true, edition: getEdition(app.db, edition.id) }
  })

  /**
   * The volume's full issue list, each marked owned or missing, so a gap in a run is
   * visible rather than something to work out by hand.
   *
   * Owned is decided by Comic Vine issue id on both sides - never by issue number, which
   * repeats across volumes. Anything of yours the list does not account for comes back as
   * an `extra`: a comic you own must not vanish because Comic Vine has not heard of it.
   * An edition with no volume, or a Comic Vine that will not answer, still reports your
   * books - a missing-issues feature must never stop you reading what you have.
   */
  app.get<{ Params: IdParams; Querystring: { refresh?: string } }>('/api/editions/:id/issues', async (req, reply) => {
    const edition = getEdition(app.db, Number(req.params.id))
    if (!edition) return reply.code(404).send({ error: 'edition not found' })

    const books = listBooksByEdition(app.db, edition.id)
    const extraOf = (b: (typeof books)[number]) => ({ bookId: b.id, number: b.number, title: b.title })

    if (!edition.comicvineId || !getComicVineKey(app.db)) {
      return {
        volumeId: edition.comicvineId ?? null, issues: [], extras: books.map(extraOf),
        owned: 0, total: 0, siteUrl: edition.cvSiteUrl ?? null,
      }
    }

    // Comic Vine's own page for this volume, carried on this response because the line
    // that renders it is drawn from this response. An edition matched before the link was
    // recorded resolves it once, here, and is served from its own row forever after: the
    // canonical url carries a slug that cannot be derived from the volume id.
    let siteUrl = edition.cvSiteUrl ?? null
    if (!siteUrl) {
      try {
        const cv = createComicVine({ apiKey: () => getComicVineKey(app.db) })
        siteUrl = (await cv.getVolume(edition.comicvineId)).siteUrl ?? null
        if (siteUrl) updateEdition(app.db, edition.id, { cvSiteUrl: siteUrl })
      } catch {
        // A link is the smallest thing on this page. Losing it must not cost the run.
        siteUrl = null
      }
    }

    // Serve what we hold unless it has aged out or a refresh was asked for. A running
    // volume gains an issue a month, so a day-old list is close enough to live, and it
    // spares a paged read of a 651-issue volume on every single page view.
    const refresh = req.query?.refresh === '1'
    const cv = createComicVine({ apiKey: () => getComicVineKey(app.db) })
    const own = await readVolumeIssues(app.db, cv, edition.comicvineId, { refresh })
    if (!own) {
      return {
        volumeId: edition.comicvineId, issues: [], extras: books.map(extraOf),
        owned: 0, total: 0, unavailable: true, siteUrl,
      }
    }

    // The run's other volumes, read the same way. One at a time: Comic Vine counts every
    // request against the hour, and there are rarely more than one.
    const parts: Array<{ name: string | null; issues: CvVolumeIssue[] }> = []
    let stale = own.stale
    for (const part of edition.cvParts) {
      const held = await readVolumeIssues(app.db, cv, part.volumeId, { refresh })
      if (held) parts.push({ name: part.name, issues: held.issues })
      if (!held || held.stale) stale = true
    }
    const merged = mergeRun(own.issues, parts)
    const fetchedAt = own.fetchedAt

    // The run's annuals, each where it came out. A copy of one lives in its own annual
    // edition rather than this one, so it is looked for across the library.
    const annuals = await readRunAnnuals(app.db, cv, edition, merged, { refresh })
    if (annuals.stale) stale = true
    const volumeIssues = interleaveAnnuals(merged, annuals.issues)
    const annualBooks = annuals.issues.flatMap((issue) => {
      const book = findBookByIssue(app.db, issue.id)
      if (!book || book.editionId === edition.id) return []
      // Named, because the page names the edition a comic is in and knows only its own.
      return [{ ...deriveReadState(app.db, book), editionName: getEdition(app.db, book.editionId)?.name ?? null }]
    })

    const byCvId = new Map([...annualBooks, ...books].filter((b) => b.comicvineId).map((b) => [b.comicvineId as number, b]))
    const issues = volumeIssues.map((issue) => {
      const book = byCvId.get(issue.id)
      if (book) return { ...issue, owned: true, bookId: book.id }
      // Only what you are missing is worth matching; a match for a comic you already
      // have would be computed and thrown away.
      // Matched under the name of the volume it is filed in: Mortal Thor's #9 is posted
      // as Mortal Thor, whatever the run around it is called.
      return { ...issue, owned: false, match: findMatchForIssue(app.db, issue.volumeName ?? edition.cvName, issue) }
    })

    const accounted = new Set(issues.filter((i) => i.owned).map((i) => (i as { bookId: number }).bookId))
    return {
      volumeId: edition.comicvineId,
      issues,
      extras: books.filter((b) => !accounted.has(b.id)).map(extraOf),
      owned: accounted.size,
      total: issues.length,
      // The annuals you have, which live in editions of their own: the page holds only
      // this edition's books, and a tile needs its comic to draw a cover and a read state.
      ...(annualBooks.length ? { annualBooks } : {}),
      fetchedAt,
      siteUrl,
      ...(stale ? { stale: true } : {}),
    }
  })

  /**
   * Download the one scraped release that is this missing issue, into this edition.
   *
   * The match is decided again here rather than taken from the page. A tile rendered
   * before a scrape could otherwise act on a row that has since moved, so the rule that
   * showed the button is the rule that acts - and a match that has become ambiguous in
   * the interval refuses instead of proceeding.
   *
   * The issue id is carried into the download, which is what makes this the one import
   * path where Comic Vine's identity for a comic is known rather than inferred from a
   * filename. Nothing here may fall back to searching Comic Vine by name: that search
   * cannot tell a dozen relaunches of "Captain America" apart, and a fallback would
   * quietly reintroduce exactly that failure.
   */
  app.post<{ Params: { id: string; cvIssueId: string }; Body: PickedRowBody }>(
    '/api/editions/:id/issues/:cvIssueId/download',
    async (req, reply) => {
      const edition = getEdition(app.db, Number(req.params.id))
      if (!edition) return reply.code(404).send({ error: 'edition not found' })
      if (!edition.comicvineId) return reply.code(404).send({ error: 'edition has no volume' })

      // Any age: a press only follows a page view that filled this cache, and a
      // published issue's number and cover date do not change.
      const held = heldRun(app.db, edition)
      // An annual of the run is one of its gaps too, filed in its own annual edition.
      const issue = held && [...held.issues, ...heldAnnuals(app.db, edition, held.issues)]
        .find((i) => i.id === Number(req.params.cvIssueId))
      if (!issue) return reply.code(404).send({ error: 'issue not in this volume' })

      const volumeName = issue.volumeName ?? edition.cvName
      const result = await startIssueDownload(app, {
        volumeName,
        editionName: issue.editionName ?? edition.name,
        issue,
        label: issueLabel(volumeName, issue.number),
        indexId: pickedRow(req.body),
        fetchPage,
      })
      // `reason` is the machine-readable half of the refusal: a client cannot tell a
      // no-match 409 from a duplicate one by string-matching the message.
      if (!result.ok) {
        return reply.code(result.code).send({ reason: result.reason, error: result.error, entry: result.entry })
      }
      return reply.code(202).send({ queued: true, entry: result.entry })
    },
  )

  /**
   * Fill every gap in this volume that the index can fill, in one press.
   *
   * Which gaps those are is decided here and not by the page: the same rule that drew
   * each tile's Get button, applied again at press time, so a run rescraped between the
   * render and the press cannot turn a button into a download of something else.
   *
   * The answer comes back before the work does. Walking thirty issues means fetching
   * thirty posts from someone else's site, which takes about as long as it sounds; the
   * count is what the button needs to hear, and the rows arriving in the download queue
   * are what shows the rest.
   *
   * `issueIds` narrows the press to some of the run - one story's issues, from its
   * paperback in the covers grid. The rule is the same; it is only asked of fewer gaps.
   */
  app.post<{ Params: IdParams; Body: { issueIds?: unknown } | undefined }>('/api/editions/:id/issues/download-all', async (req, reply) => {
    const edition = getEdition(app.db, Number(req.params.id))
    if (!edition) return reply.code(404).send({ error: 'edition not found' })
    if (!edition.comicvineId) return reply.code(404).send({ error: 'edition has no volume' })

    // Any age, for the same reason the single-issue route takes any age: a press only
    // follows a page view that filled this cache.
    const held = heldRun(app.db, edition)
    if (!held) return reply.code(404).send({ error: 'no run held for this volume' })

    const owned = new Set(
      listBooksByEdition(app.db, edition.id)
        .map((b) => b.comicvineId)
        .filter((id): id is number => id != null),
    )
    // An annual you have sits in its own edition, so it is looked for across the library -
    // or every Get all would fetch it again.
    const annuals = heldAnnuals(app.db, edition, held.issues)
    for (const annual of annuals) if (findBookByIssue(app.db, annual.id)) owned.add(annual.id)
    const asked = req.body?.issueIds
    if (asked !== undefined && !(Array.isArray(asked) && asked.every((id) => Number.isInteger(id)))) {
      return reply.code(400).send({ error: 'issueIds must be a list of Comic Vine issue ids' })
    }
    const only = asked ? new Set(asked as number[]) : null
    const run = [...held.issues, ...annuals].filter((issue) => !only || only.has(issue.id))
    const issues = missingMatchedIssues(app, { edition, issues: run, owned })

    const result = queueMissingIssues(app, { edition, issues, fetchPage, delayMs: bulkDelayMs })
    if ('already' in result) {
      return reply.code(409).send({ error: 'this volume is already being queued' })
    }
    return reply.code(202).send(result)
  })

  /**
   * Mark every comic in this edition read, or unread - a run read as collections and then
   * replaced by its single issues is read already, and marking it a comic at a time is a
   * chore.
   *
   * This edition's own comics only. An annual is drawn inside its run but filed in an
   * edition of its own, and having read a run says nothing about having read its annuals.
   *
   * Read is the last page, as finishing a comic in the reader leaves it; unread is the
   * start, so a comic opened afterwards begins at its cover. Finishing a run counts as
   * finishing its last comic for the follows, once - not once per comic marked.
   */
  app.put<{ Params: IdParams; Body: { completed?: unknown } }>('/api/editions/:id/progress', async (req, reply) => {
    const edition = getEdition(app.db, Number(req.params.id))
    if (!edition) return reply.code(404).send({ error: 'edition not found' })
    const completed = req.body?.completed
    // Strictly a boolean: anything looser would reset the place you were at in every comic.
    if (typeof completed !== 'boolean') return reply.code(400).send({ error: 'completed must be true or false' })

    const books = listBooksByEdition(app.db, edition.id)
    const newlyRead = books.filter((b) => completed && !getProgress(app.db, b.id).completed)
    app.db.transaction(() => {
      for (const book of books) {
        setProgress(app.db, book.id, { lastPage: completed ? Math.max(book.pageCount - 1, 0) : 0, completed })
      }
    })()

    const last = newlyRead.at(-1)
    if (last) {
      void attemptFollowsForBook(app, last).catch((err) => {
        app.log.warn({ err, editionId: edition.id }, 'follow attempt after marking a run read failed')
      })
    }
    return { marked: books.length }
  })

  app.delete<{ Params: IdParams }>('/api/editions/:id', async (req, reply) => {
    const edition = getEdition(app.db, Number(req.params.id))
    if (!edition) return reply.code(404).send({ error: 'edition not found' })
    const { books } = await removeEdition({ db: app.db, config: app.config }, edition.id)
    return { deleted: true, books }
  })
}
