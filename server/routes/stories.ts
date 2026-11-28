import { createComicVine } from '../lib/comicvine.js'
import { getEdition } from '../models/editions.js'
import { getRunPaperbackCheck } from '../models/paperbacks.js'
import { getComicVineKey } from '../models/settings.js'
import { createPaperbackLookups, RECHECK_AFTER_MS } from '../services/paperbackLookup.js'
import type { LookupOptions } from '../services/paperbackLookup.js'
import { runStories } from '../services/runStories.js'
import { nextStory, storyLineAt } from '../services/storyLine.js'
import type { NextStory, StoryLine } from '../services/storyLine.js'
import type { App, Edition } from '../types.js'

interface IdParams { id: string }

// More tiles than any shelf draws; a longer ask is a mistake, not a bigger shelf.
const MAX_ANCHORS = 500

/**
 * A run's stories: the paperbacks that collect it, as Penguin Random House lists them - or
 * Comic Vine, for a book PRH no longer lists. A way of laying out the covers grid, and of
 * saying on a shelf which story a comic is in, and nothing more - none of it is written
 * onto a comic, and an issue no paperback holds is simply in none.
 */
export default async function storyRoutes(app: App, opts: LookupOptions = {}) {
  const lookups = createPaperbackLookups(app.db, opts)
  const cv = createComicVine({ apiKey: () => getComicVineKey(app.db) })

  app.get<{ Params: IdParams; Querystring: { refresh?: string } }>('/api/editions/:id/stories', async (req, reply) => {
    const edition = getEdition(app.db, Number(req.params.id))
    if (!edition) return reply.code(404).send({ error: 'edition not found' })
    const volumeId = edition.comicvineId
    if (volumeId == null) return { checking: false, checkedAt: null, groups: [] }

    // Looked up behind the page, never in front of it: what was found last time is
    // answered now, and the page asks again while `checking` says a look is under way.
    const checkedAt = getRunPaperbackCheck(app.db, volumeId)
    const refresh = req.query?.refresh === '1'
    const due = checkedAt == null || Date.now() - new Date(checkedAt).getTime() > RECHECK_AFTER_MS
    if (refresh || due) lookups.start(edition.id, volumeId, refresh)

    const groups = await runStories(app.db, getComicVineKey(app.db) ? cv : null, edition)
    return { checking: lookups.isLookingUp(volumeId), checkedAt, groups }
  })

  /**
   * The story each shelf tile is in, in one request for the whole shelf. `at` is a list of
   * `<edition id>:<Comic Vine issue id>` - the comic a tile opens, in its run - or a bare
   * edition id for where you are in that run. Answered under the same strings; null where
   * there is no story to tell.
   *
   * A bare edition is also told the next story, announced but not out - under `next`, for
   * a run you have caught up on.
   */
  app.get<{ Querystring: { at?: string } }>('/api/story-lines', async (req, reply) => {
    const anchors = [...new Set((req.query?.at ?? '').split(',').map((a) => a.trim()).filter(Boolean))]
    if (anchors.length > MAX_ANCHORS) return reply.code(400).send({ error: `at most ${MAX_ANCHORS} at a time` })

    const editions = new Map<number, Edition | undefined>()
    const lines: Record<string, StoryLine | null> = {}
    const next: Record<string, NextStory | null> = {}
    for (const anchor of anchors) {
      const m = /^(\d+)(?::(\d+))?$/.exec(anchor)
      if (!m) return reply.code(400).send({ error: `not an edition or an edition:issue: ${anchor}` })
      const editionId = Number(m[1])
      if (!editions.has(editionId)) editions.set(editionId, getEdition(app.db, editionId))
      const edition = editions.get(editionId)
      lines[anchor] = edition ? await storyLineAt(app.db, edition, m[2] ? Number(m[2]) : undefined) : null
      if (!m[2]) next[anchor] = edition ? nextStory(app.db, edition) : null
    }
    return { lines, next }
  })
}
