import { Fragment } from 'react'
import { api } from '../api'
import type { ApiBestOfStory, BestOfResponse } from '../api'
import StoryGroup from './StoryGroup'
import type { StoryGroupHeading } from './StoryGroup'
import StoryIssueTile from './StoryIssueTile'

/**
 * A story as the run page draws a paperback: its first issue's cover beside its name, when
 * it came out, how much of it you have read and its teaser - and its issues behind More.
 * It came out when its first issue did, by the date printed on that cover.
 */
function headingOf(story: ApiBestOfStory): StoryGroupHeading {
  return {
    kind: 'best-of',
    title: story.name,
    onSale: story.issues[0]?.coverDate ?? null,
    blurb: story.description,
    href: null,
    coverUrl: story.cover,
    read: story.issues.filter((i) => i.readState === 'read').length,
    total: story.issues.length,
    // Each story stands alone, so no one of them is where you are.
    here: false,
  }
}

/** "IGN, CBR and Polygon", each a link to its ranking. */
function credits(sources: BestOfResponse['sources']) {
  return sources.map((source, i) => (
    <Fragment key={source.url}>
      {i === 0 ? '' : i === sources.length - 1 ? ' and ' : ', '}
      <a href={source.url} target="_blank" rel="noreferrer">{source.name}</a>
    </Fragment>
  ))
}

/**
 * A series' best stories, in the order they came out. Each is told in full: a story that
 * ran through other series - Kraven's Last Hunt through Web of and Spectacular - has those
 * parts in their place, at full size, since they are chapters of it and not tie-ins.
 */
export default function BestOf({ bestOf }: { bestOf: BestOfResponse }) {
  return (
    <div className="best-of">
      {bestOf.sources.length > 0 && (
        <p className="best-of__credits">
          Picked from the rankings of {credits(bestOf.sources)}, in the order they came out.
        </p>
      )}
      <div className="story-groups">
        {bestOf.stories.map((story) => (
          <StoryGroup key={story.name} section={headingOf(story)}>
            {story.issues.map((issue) => (
              <div key={issue.id} className="story-issue">
                <StoryIssueTile
                  issue={issue}
                  get={() => api.downloadBestOfIssue(issue.id)}
                  download={(indexId) => api.downloadBestOfIssue(issue.id, indexId)}
                />
              </div>
            ))}
          </StoryGroup>
        ))}
      </div>
    </div>
  )
}
