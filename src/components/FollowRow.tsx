import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useBackOrigin } from '../lib/backOrigin'

interface FollowRowProps {
  /** The shelf's own tile. The row hides its name and caption - they are said beside it,
   *  with room to say them in full - and keeps the cover, and any control on a blank. */
  cover: ReactNode
  name: string
  /** Where the name leads. Absent for a follow with no page to open. */
  to?: string
  /** One line under the name: which issue, and which story it is in. */
  meta?: string | null
  /** The story of the comic on the cover, as Comic Vine tells it. */
  summary?: string | null
  /** Hung under the text - the Unfollow button. */
  children?: ReactNode
}

/**
 * One follow on a line of its own: the cover on the left, and what is in that comic
 * taking up the rest of the line.
 *
 * The cover is the tile the grid draws, untouched, so what pressing it does cannot drift
 * between the two layouts: a run's still opens the comic's page, an arc's still opens the arc,
 * and a blank still carries its Find.
 */
export default function FollowRow({ cover, name, to, meta, summary, children }: FollowRowProps) {
  const back = useBackOrigin()
  return (
    <div className="follow-row">
      <div className="follow-row__cover">{cover}</div>
      <div className="follow-row__body">
        <h3 className="follow-row__name">
          {to ? <Link to={to} state={back}>{name}</Link> : name}
        </h3>
        {meta && <p className="follow-row__meta">{meta}</p>}
        {summary && <p className="follow-row__summary">{summary}</p>}
        {children}
      </div>
    </div>
  )
}
