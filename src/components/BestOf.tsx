import { Fragment } from 'react'
import { api } from '../api'
import type { ApiBestOfSource, ApiListPhase } from '../api'
import { phaseIssues } from '../lib/readingList'
import StoryGroup from './StoryGroup'
import type { StoryGroupHeading } from './StoryGroup'
import StoryIssueTile from './StoryIssueTile'
import FollowButton from './FollowButton'

/**
 * A story as the run page draws a paperback: its first issue's cover beside its name, when
 * it came out, how much of it you have read and its teaser - and its issues behind More.
 * It came out when its first issue did, by the date printed on that cover.
 */
function headingOf(story: ApiListPhase, here: boolean): StoryGroupHeading {
  const issues = phaseIssues(story)
  return {
    kind: 'best-of',
    title: story.name,
    onSale: issues[0]?.coverDate ?? null,
    blurb: story.teaser,
    href: null,
    coverUrl: story.cover,
    read: issues.filter((i) => i.readState === 'read').length,
    total: issues.length,
    here,
  }
}

/** "IGN, CBR and Polygon", each a link to its ranking. */
function credits(sources: ApiBestOfSource[]) {
  return sources.map((source, i) => (
    <Fragment key={source.url}>
      {i === 0 ? '' : i === sources.length - 1 ? ' and ' : ', '}
      <a href={source.url} target="_blank" rel="noreferrer">{source.name}</a>
    </Fragment>
  ))
}

interface BestOfProps {
  sources: ApiBestOfSource[]
  /** One phase per story, in the order they came out - as the list's page is handed them. */
  stories: ApiListPhase[]
  /** The next issue, inside the story you are part-way through; null between stories. */
  nextId: number | null
}

/**
 * A character's best stories, in the order they came out. Each is told in full: a story
 * that ran through other series - Kraven's Last Hunt through Web of and Spectacular - has
 * those parts in their place, at full size, since they are chapters of it and not tie-ins.
 *
 * Each story has a Follow of its own beside More: you pick the story you want to read, and
 * Follow fetches it and keeps it on Following until its end. The best-of as a whole is
 * never followed.
 */
export default function BestOf({ sources, stories, nextId }: BestOfProps) {
  return (
    <div className="best-of">
      {sources.length > 0 && (
        <p className="best-of__credits">
          Picked from the rankings of {credits(sources)}, in the order they came out.
        </p>
      )}
      <div className="story-groups">
        {stories.map((story) => (
          <StoryGroup
            key={story.name}
            section={headingOf(story, phaseIssues(story).some((i) => i.id === nextId))}
            action={story.storyId != null && (
              <FollowButton target={{ kind: 'story', storyId: story.storyId }} refId={story.storyId} />
            )}
          >
            {phaseIssues(story).map((issue) => (
              <div key={issue.id} className="story-issue">
                <StoryIssueTile
                  issue={issue}
                  get={() => api.downloadListIssue(issue.id)}
                  download={(indexId) => api.downloadListIssue(issue.id, indexId)}
                />
              </div>
            ))}
          </StoryGroup>
        ))}
      </div>
    </div>
  )
}
