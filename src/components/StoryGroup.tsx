import { useState } from 'react'
import type { ReactNode } from 'react'
import type { StorySection } from '../lib/storySections'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Mar 2026" for a book that is out, "Out Feb 2027" for one still to come. */
export function saleLabel(onSale: string, today = new Date().toISOString().slice(0, 10)): string {
  const [year, month] = onSale.split('-')
  const when = `${MONTHS[Number(month) - 1] ?? ''} ${year}`.trim()
  return onSale > today ? `Out ${when}` : when
}

// Past this a blurb is clamped to three lines and opened on request: the covers are what
// the page is for, and a paperback's blurb can run to a paragraph or three.
const LONG_BLURB = 240

interface StoryGroupProps {
  section: StorySection
  children: ReactNode
}

/**
 * One story of a run: the paperback that collects it, and its covers. The name links out
 * to the book's page; the book's own cover sits beside it, as it would on a shelf.
 *
 * The book itself - its cover, name, progress and blurb - is always shown. A book you have
 * read all of keeps its issue covers out of the way, so the story you are in sits near the
 * top of a long run; "More" opens them with the rest of its blurb, in one press.
 */
export default function StoryGroup({ section, children }: StoryGroupProps) {
  const [more, setMore] = useState(false)
  const long = (section.blurb?.length ?? 0) > LONG_BLURB
  const done = section.total > 0 && section.read === section.total
  const folded = done && !more
  const title = section.href == null
    ? section.title
    : <a href={section.href} target="_blank" rel="noreferrer">{section.title}</a>

  return (
    <section className={`story-group story-group--${section.kind}${folded ? ' story-group--folded' : ''}`} aria-label={section.title}>
      <div className="story-group__top">
        {section.coverUrl && (
          <img className="story-group__cover" src={section.coverUrl} alt="" loading="lazy" />
        )}
        <div className="story-group__info">
          <header className="story-group__head">
            <h2 className="story-group__title">{title}</h2>
            {section.onSale && <span className="story-group__date">{saleLabel(section.onSale)}</span>}
            {section.here && <span className="list-phase__here">You&apos;re here</span>}
          </header>
          {section.total > 0 && (
            <div className="story-group__progress">
              <span className="list-phase__progress" aria-hidden="true">
                <span className="list-phase__progress-fill" style={{ width: `${(section.read / section.total) * 100}%` }} />
              </span>
              <span className="story-group__read">
                {done ? 'All read' : `${section.read} of ${section.total} read`}
              </span>
            </div>
          )}
          {section.blurb && (
            <p className={`story-group__blurb${long && !more ? ' story-group__blurb--clamped' : ''}`}>{section.blurb}</p>
          )}
          {(long || done) && (
            <button type="button" className="btn-ghost story-group__more" aria-expanded={more} onClick={() => setMore(!more)}>
              {more ? 'Less' : 'More'}
            </button>
          )}
        </div>
      </div>
      {!folded && <div className="tile-grid story-group__grid">{children}</div>}
    </section>
  )
}
