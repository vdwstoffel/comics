import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import type { ApiListIssue } from '../api'
import { seriesStatus } from '../lib/readingList'
import type { SeriesStatus } from '../lib/readingList'

interface ReadingStatusDialogProps {
  listName: string
  /** Every issue in the list, in reading order. */
  issues: ApiListIssue[]
  onClose: () => void
}

function Rows({ heading, rows }: { heading: string; rows: SeriesStatus[] }) {
  if (rows.length === 0) return null
  return (
    <section className="series-status__group">
      <h4 className="series-status__heading">{heading}</h4>
      <ul className="series-status__rows">
        {rows.map((row) => (
          <li key={row.key} className="series-status__row">
            <span className="series-status__name" title={row.name}>{row.name}</span>
            <span className="series-status__count">{row.read} of {row.total} read</span>
            <span className="list-phase__progress" aria-hidden="true">
              <span className="list-phase__progress-fill" style={{ width: `${(row.read / row.total) * 100}%` }} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * How much of each series in a reading list you have read - the story's runs first, then
 * the tie-ins', each as the list first reaches it. A modal rather than a menu, because a
 * list can draw on dozens of series: Hickman's Avengers spans 88.
 *
 * Portalled to the body, as the Find dialog is, so no transform on the page above it can
 * pin its fixed backdrop to anything but the viewport.
 */
export default function ReadingStatusDialog({ listName, issues, onClose }: ReadingStatusDialogProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const { story, tieIns } = seriesStatus(issues, listName)
  const count = story.length + tieIns.length

  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      {/* Clicks inside the panel must not reach the backdrop's close handler. */}
      <div className="modal-panel series-status" role="dialog" aria-label="Reading status" onClick={(e) => e.stopPropagation()}>
        <div className="series-status__head">
          <h3>Reading status</h3>
          <button type="button" className="series-status__close" aria-label="Close" onClick={onClose} autoFocus>✕</button>
        </div>
        <p className="modal-detail">{listName} · {count} series</p>
        <Rows heading="The story" rows={story} />
        <Rows heading="Tie-ins" rows={tieIns} />
      </div>
    </div>,
    document.body,
  )
}
