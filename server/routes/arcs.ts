import { createComicVine } from '../lib/comicvine.js'
import { listStoryArcs } from '../models/arcs.js'
import { findArcIssue } from '../models/arcCache.js'
import { saveArcOrder, clearArcOrder } from '../models/arcOrder.js'
import { resolveArcId } from '../services/arcIdentity.js'
import { loadArc, withLibraryState } from '../services/arcView.js'
import { startIssueDownload, issueLabel, pickedRow } from '../services/issueDownload.js'
import type { PickedRowBody } from '../services/issueDownload.js'
import { fetchSourcePage } from '../lib/comicIndexSource.js'
import { getEditionByComicvineId } from '../models/editions.js'
import { getBookTags } from '../models/metadata.js'
import { getBook } from '../models/books.js'
import { getComicVineKey } from '../models/settings.js'
import type { App } from '../types.js'

interface NameParams { name: string }
interface IdParams { id: string }
interface RefreshQuery { refresh?: string }

export interface ArcRouteOpts {
  /** Injected so tests never touch the network. */
  fetchPage?: (url: string) => Promise<string>
}

export default async function arcRoutes(app: App, opts: ArcRouteOpts = {}) {
  const { fetchPage = fetchSourcePage } = opts
  const cv = createComicVine({ apiKey: () => getComicVineKey(app.db) })

  // Which arcs the library knows about is a question about the library, so it never
  // touches Comic Vine.
  app.get('/api/arcs', async () => ({ arcs: listStoryArcs(app.db) }))

  app.get<{ Params: NameParams; Querystring: RefreshQuery }>('/api/arcs/:name', async (req, reply) => {
    if (!getComicVineKey(app.db)) return reply.code(400).send({ error: 'Comic Vine API key not configured' })
    const name = decodeURIComponent(req.params.name)

    const resolved = await resolveArcId(app.db, cv, name)
    if ('code' in resolved) return reply.code(resolved.code).send({ error: resolved.error })
    const extId = resolved.id

    const loaded = await loadArc(app.db, cv, extId, req.query?.refresh === '1')
    if (!loaded) return reply.code(502).send({ error: 'Comic Vine would not answer for this arc' })

    return {
      // The arc's own Comic Vine id, which the page needs to unfollow it. Computed here
      // already; it was simply never sent.
      arcId: extId,
      stale: loaded.stale,
      fetchedAt: loaded.fetchedAt,
      ordered: loaded.ordered,
      arc: { ...loaded.arc, issues: withLibraryState(app.db, loaded.arc.issues) },
    }
  })

  /**
   * Put this arc in the order you say it reads in.
   *
   * The body is the WHOLE run, not a move: the page sends back every issue it drew, in the
   * order it now shows them. That is what makes the result independent of what Comic Vine
   * does next - an issue added to the arc afterwards is placed against these by date rather
   * than needing the arrangement to be expressed as offsets from a list that has shifted.
   */
  app.put<{ Params: NameParams; Body: { issueIds?: unknown } }>(
    '/api/arcs/:name/order',
    async (req, reply) => {
      const name = decodeURIComponent(req.params.name)
      const ids = req.body?.issueIds
      // A malformed body would otherwise save an empty order, which reads as "never
      // arranged" and silently throws away the arrangement the page meant to send.
      if (!Array.isArray(ids) || !ids.every((id) => Number.isInteger(id))) {
        return reply.code(400).send({ error: 'issueIds must be a list of Comic Vine issue ids' })
      }

      const resolved = await resolveArcId(app.db, cv, name)
      if ('code' in resolved) return reply.code(resolved.code).send({ error: resolved.error })

      saveArcOrder(app.db, resolved.id, ids as number[])
      return { ordered: true }
    },
  )

  /** Forget your arrangement and go back to the order dates compute. */
  app.delete<{ Params: NameParams }>('/api/arcs/:name/order', async (req, reply) => {
    const name = decodeURIComponent(req.params.name)
    const resolved = await resolveArcId(app.db, cv, name)
    if ('code' in resolved) return reply.code(resolved.code).send({ error: resolved.error })

    clearArcOrder(app.db, resolved.id)
    return { ordered: false }
  })

  /**
   * Where this issue sits in each arc it carries - the "Part 2 of 6" under the Read button.
   *
   * Its own endpoint rather than part of the book payload, so opening an issue never waits
   * on Comic Vine: the page renders and this fills in behind it. Everything here degrades
   * to naming the arc without placing it, because a detail page that cannot reach Comic
   * Vine should still say the issue belongs to a story.
   */
  app.get<{ Params: IdParams; Querystring: RefreshQuery }>('/api/books/:id/arcs', async (req, reply) => {
    const book = getBook(app.db, Number(req.params.id))
    if (!book) return reply.code(404).send({ error: 'book not found' })

    const tags = getBookTags(app.db, book.id).filter((t) => t.kind === 'story_arc')
    const refresh = req.query?.refresh === '1'

    const arcs = []
    for (const tag of tags) {
      // With no arc id there is nothing to look up, and with no Comic Vine id for the book
      // there is nothing to find it by - either way, name the arc and spend no request.
      if (tag.extId == null || book.comicvineId == null) {
        arcs.push({ name: tag.value, arcId: tag.extId })
        continue
      }
      const loaded = await loadArc(app.db, cv, tag.extId, refresh)
      if (!loaded) {
        arcs.push({ name: tag.value, arcId: tag.extId })
        continue
      }
      // A tie-in can carry an arc tag that the arc itself does not list back. Reporting
      // "Part 0 of 9" would be a lie, so it keeps the name and loses the position.
      const at = loaded.arc.issues.findIndex((i) => i.id === book.comicvineId)
      arcs.push({
        name: tag.value,
        arcId: tag.extId,
        ...(at === -1 ? {} : { position: at + 1 }),
        total: loaded.arc.issues.length,
        ...(loaded.arc.siteUrl ? { siteUrl: loaded.arc.siteUrl } : {}),
      })
    }

    return { arcs }
  })

  /**
   * Download the one scraped release that is this missing arc issue.
   *
   * An arc is not a shelf: its issues come from the series it is named for and from every
   * volume that tied in, so where the file lands is decided per issue, by the same rule
   * the Latest tab applies. An edition that already claims the Comic Vine volume takes it
   * - filing by the bare volume name would miss the run you have and split it across two
   * folders - and otherwise the volume's own name creates the edition, which is what makes
   * filling a tie-in you own nothing of predictable.
   *
   * The match is re-derived here rather than taken from the page, for the reason the
   * edition route gives: a rescrape between the render and the press must not be able to
   * turn a button into a download of something else.
   *
   * Arcs cached before the volume id was stored carry only the name; those fall back to
   * it rather than leaving the button dead until the arc happens to be refreshed.
   */
  app.post<{ Params: { cvIssueId: string }; Body: PickedRowBody }>(
    '/api/arcs/issues/:cvIssueId/download',
    async (req, reply) => {
      // Any age: a press only follows a page view that filled this cache, and a published
      // issue's number and cover date do not change.
      const issue = findArcIssue(app.db, Number(req.params.cvIssueId))
      if (!issue) return reply.code(404).send({ error: 'issue not in any cached arc' })

      const volumeName = issue.volumeName ?? null
      const existing = issue.volumeId != null ? getEditionByComicvineId(app.db, issue.volumeId) : undefined
      const result = await startIssueDownload(app, {
        volumeName,
        editionName: existing?.name ?? volumeName ?? 'Unsorted',
        issue: { id: issue.id, number: issue.number, coverDate: issue.coverDate },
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
}
