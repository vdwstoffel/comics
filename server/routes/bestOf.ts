import { storiesFor, findBestOfIssue } from '../models/bestOf.js'
import { getSeries } from '../models/series.js'
import { ownedIssueIds } from '../models/arcs.js'
import type { PickedRowBody } from '../services/issueDownload.js'
import { storyIssueView, downloadStoryIssue } from '../services/storyIssue.js'
import { fetchSourcePage } from '../lib/comicIndexSource.js'
import type { App } from '../types.js'

export interface BestOfRouteOpts {
  /** Injected so tests never touch the network. */
  fetchPage?: (url: string) => Promise<string>
}

export default async function bestOfRoutes(app: App, opts: BestOfRouteOpts = {}) {
  const { fetchPage = fetchSourcePage } = opts

  /**
   * The best stories that ran in a series - see storiesFor for which those are - each
   * issue drawn as the arc page draws one. A series with none answers with no stories
   * rather than a 404: most have none, and the page asks every time to learn whether it
   * has a tab to draw.
   */
  app.get<{ Params: { name: string } }>('/api/series/:name/best-of', async (req) => {
    const { stories, sources } = storiesFor(req.params.name, getSeries(app.db, req.params.name))
    if (stories.length === 0) return { sources: [], stories: [] }
    const owned = ownedIssueIds(app.db)
    return {
      sources,
      stories: stories.map((story) => ({
        name: story.name,
        description: story.description ?? null,
        cover: story.cover ?? null,
        issues: story.issues.map((entry) => storyIssueView(app.db, owned, entry)),
      })),
    }
  })

  /** Download the one scraped release that is this missing story issue - see downloadStoryIssue. */
  app.post<{ Params: { cvIssueId: string }; Body: PickedRowBody }>(
    '/api/best-of/issues/:cvIssueId/download',
    async (req, reply) => {
      const entry = findBestOfIssue(Number(req.params.cvIssueId))
      if (!entry) return reply.code(404).send({ error: 'issue not in any best-of' })
      return downloadStoryIssue(app, reply, entry, req.body, fetchPage)
    },
  )
}
