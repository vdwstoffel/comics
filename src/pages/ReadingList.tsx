import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../api'
import type { ApiListIssue, ApiListPhase, ListLength } from '../api'
import LibraryRail from '../components/LibraryRail'
import StoryIssueTile from '../components/StoryIssueTile'
import FollowButton from '../components/FollowButton'
import ListFollowButton from '../components/ListFollowButton'
import ReadingStatusDialog from '../components/ReadingStatusDialog'
import BestOf from '../components/BestOf'
import { arcIssueLabel } from '../lib/arcIssueLabel'
import { useBackLink } from '../lib/backOrigin'
import { useDocumentTitle } from '../lib/useDocumentTitle'
import { inLength, phaseIssues, runOf, seriesIn, tally } from '../lib/readingList'

interface Folds {
  isOpen: (key: number, holdsNext: boolean) => boolean
  toggle: (key: number, open: boolean) => void
}

interface PhaseProps {
  phase: ApiListPhase
  open: boolean
  here: boolean
  /** The length you follow in, which is the one the bar counts. */
  length: ListLength
  nextId: number | null
  listName: string
  folds: Folds
  onToggle: () => void
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** One issue, a cover or a gap, at whichever size its place in the run gives it. */
function IssueTile({ issue }: { issue: ApiListIssue }) {
  return (
    <div className="list-issue">
      <StoryIssueTile
        issue={issue}
        get={() => api.downloadListIssue(issue.id)}
        download={(indexId) => api.downloadListIssue(issue.id, indexId)}
      />
    </div>
  )
}

interface FoldProps {
  issues: ApiListIssue[]
  open: boolean
  listName: string
  onToggle: () => void
}

/**
 * The tie-ins between two core issues. Folded, it is one small tile - a stack of its first
 * covers, how many it holds and the series in it - so the story reads as a short row and a
 * tie-in is something you open because its series caught your eye. Open, it is those
 * tie-ins at a smaller size, each with its own read badge and its own Get, in a panel that
 * floats over the run rather than taking room in it: opening a fold moves nothing.
 *
 * The stack shows a cover only for a comic you own, as every tile does: a cover is a
 * spoiler for one you have not read. And it is never dashed, because dashed means a gap.
 */
function Fold({ issues, open, listName, onToggle }: FoldProps) {
  const tile = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const panelId = useId()
  // Set by a press or a key anywhere in the fold in React's tree - which takes in the Find
  // dialog of a tile in the panel. That dialog is portalled to the body, so by the DOM it
  // is outside, and a press in it must not close the panel and the dialog with it.
  const inside = useRef(false)

  const { total, read } = tally(issues)
  const summary = [count(total, 'tie-in'), read === 0 ? null : read === total ? 'all read' : `${read} read`]
    .filter(Boolean).join(' · ')

  // Laid over the fold's own place, and slid left only as far as it must to stay inside
  // the run - a fold at the end of a row opens leftwards over the covers before it. It
  // reaches the foot of every row it lies across, or the titles under the bigger covers
  // show beneath it.
  useLayoutEffect(() => {
    if (!open) return undefined
    const place = () => {
      const t = tile.current
      const p = panel.current
      const run = p?.offsetParent as HTMLElement | null
      if (!t || !p || !run) return
      const top = t.offsetTop
      p.style.top = `${top}px`
      p.style.left = `${Math.max(0, Math.min(t.offsetLeft, run.clientWidth - p.offsetWidth))}px`
      p.style.minHeight = ''
      const bottom = top + p.offsetHeight
      const under = [...run.children].filter((c): c is HTMLElement =>
        c !== p && c instanceof HTMLElement && c.offsetTop >= top && c.offsetTop < bottom)
      p.style.minHeight = `${Math.max(bottom, ...under.map((c) => c.offsetTop + c.offsetHeight)) - top}px`
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [open])

  // It floats, so it closes as a floating thing does: on a press anywhere else, or Escape.
  useEffect(() => {
    if (!open) return undefined
    const away = () => {
      if (!inside.current) onToggle()
      inside.current = false
    }
    const escape = (e: KeyboardEvent) => {
      // A key pressed in the Find dialog is the dialog's business, not the panel's.
      const inDialog = inside.current && !panel.current?.contains(e.target as Node)
      inside.current = false
      if (e.key !== 'Escape' || inDialog) return
      onToggle()
      tile.current?.focus()
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', escape)
    }
  }, [open, onToggle])

  const within = () => { inside.current = true }

  // Drawn back to front, so the first issue lies on top of the pile.
  const pile = issues.slice(0, 3).map((issue, depth) => ({ issue, depth })).reverse()
  const series = seriesIn(issues, listName).join(', ')
  return (
    <>
      <button
        ref={tile}
        type="button"
        className="list-fold"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={`${summary}: ${series}`}
        onPointerDown={within}
        onClick={onToggle}
      >
        <span className="list-fold__stack" aria-hidden="true">
          {pile.map(({ issue, depth }) => (
            <span key={issue.id} className={`list-fold__card list-fold__card--${depth}`}>
              {issue.owned && issue.bookId != null && (
                <img src={`/api/books/${issue.bookId}/thumbnail`} alt="" loading="lazy" />
              )}
            </span>
          ))}
        </span>
        <span className="list-fold__title">{summary}</span>
        <span className="list-fold__series">{series}</span>
      </button>
      {open && (
        <div ref={panel} id={panelId} className="list-fold__panel" onPointerDown={within} onKeyDown={within}>
          <button type="button" className="list-fold__close" aria-expanded onClick={onToggle}>
            <span className="list-phase__chevron" aria-hidden="true">▾</span>
            {summary}
          </button>
          {issues.map((issue) => <IssueTile key={issue.id} issue={issue} />)}
        </div>
      )}
    </>
  )
}

/** A run of issues: the core ones as covers, each stretch of tie-ins between them as a fold. */
function Run({ issues, nextId, listName, folds }: {
  issues: ApiListIssue[]
  nextId: number | null
  listName: string
  folds: Folds
}) {
  return (
    <div className="list-run">
      {runOf(issues).map((part) => {
        if (part.kind === 'issue') return <IssueTile key={part.issue.id} issue={part.issue} />
        const open = folds.isOpen(part.key, part.issues.some((i) => i.id === nextId))
        return (
          <Fold
            key={part.key}
            issues={part.issues}
            open={open}
            listName={listName}
            onToggle={() => folds.toggle(part.key, !open)}
          />
        )
      })}
    </div>
  )
}

/**
 * One phase as a bar that folds. Folded, it is a line of progress - which is all a phase
 * you have finished or not reached yet needs to say - and open, it is its run of covers.
 * The bar is the button rather than a chevron beside it, so the whole line is the target.
 *
 * The bar counts in the length you follow, so its progress is the story's, or the story's
 * and its tie-ins'. A phase with nothing in that length - all tie-ins, in Core - counts
 * the tie-ins instead, rather than drawing a bar that can never fill.
 */
function Phase({ phase, open, here, length, nextId, listName, folds, onToggle }: PhaseProps) {
  const issues = phaseIssues(phase)
  const counted = issues.filter((i) => inLength(i, length))
  const { total, read } = tally(counted.length > 0 ? counted : issues)
  const core = issues.filter((i) => !i.extra).length
  const size = [core > 0 ? count(core, 'issue') : null, core < issues.length ? count(issues.length - core, 'tie-in') : null]
    .filter(Boolean).join(' · ')
  const bodyId = `phase-${phase.name.replace(/\W+/g, '-').toLowerCase()}`

  return (
    <section className={`list-phase${open ? ' list-phase--open' : ''}`}>
      <button
        type="button"
        className="list-phase__bar"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={onToggle}
      >
        <span className="list-phase__chevron" aria-hidden="true">{open ? '▾' : '▸'}</span>
        <span className="list-phase__name">{phase.name}</span>
        {here && <span className="list-phase__here">You're here</span>}
        <span className="list-phase__count">{size}</span>
        <span className="list-phase__progress" aria-hidden="true">
          <span className="list-phase__progress-fill" style={{ width: `${(read / total) * 100}%` }} />
        </span>
        <span className="list-phase__read">{read === total ? 'all read' : `${read} read`}</span>
      </button>
      {open && (
        <div className="list-phase__body" id={bodyId}>
          {phase.note && <p className="list-phase__note">{phase.note}</p>}
          {phase.sections.map((section) => (
            <div key={section.name ?? ''} className="list-section">
              {section.name && <h3 className="list-section__name">{section.name}</h3>}
              {section.note && <p className="list-phase__note">{section.note}</p>}
              <Run issues={section.issues} nextId={nextId} listName={listName} folds={folds} />
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

/**
 * A reading list: a story across series, in a guide's order. The list is a file in the
 * code - see server/readingLists - so this page only reads it.
 *
 * A character's best stories are on this page too, as "Best of Spider-Man": the same head
 * and Continue, but each phase is a story that stands alone, so they are drawn as
 * paperbacks - see BestOf - each with a Follow of its own in place of the page's, and
 * Continue stays inside the story you are reading.
 *
 * Every issue is drawn, the story's at full size and the tie-ins folded between them, so
 * which tie-ins you read is decided by opening them rather than by a setting. The length
 * you follow in - Core, or Full with every tie-in - decides only what is counted, what
 * Follow queues and where you are.
 *
 * The phases fold, because a list can run to hundreds of issues. The one holding the next
 * issue opens on its own and says so - and when the next issue is a tie-in, so does its
 * fold. The rest wait to be clicked, and which ones you opened is forgotten when you leave.
 */
export default function ReadingList() {
  const { slug = '' } = useParams()
  const { data, isLoading, isError } = useQuery({
    queryKey: ['reading-list', slug],
    queryFn: () => api.getReadingList(slug),
    retry: false,
  })
  useDocumentTitle(data?.list.name ?? 'Reading list')
  const back = useBackLink('/lists', 'All reading lists')

  // Phases you opened or closed by hand. Everything else follows "You're here", so what is
  // open moves with you as you read - and with the length you follow in, which can put the
  // next issue somewhere else.
  const [phasesToggled, setPhasesToggled] = useState<Map<string, boolean>>(new Map())
  // The fold you opened, or null once you closed it - one at a time, since an open fold
  // floats over the run and a second would lie on top of the first. Until you touch one,
  // the fold holding the next issue is the open one.
  const [openFold, setOpenFold] = useState<number | null | undefined>(undefined)
  const [statusOpen, setStatusOpen] = useState(false)
  const folds: Folds = {
    isOpen: (key, holdsNext) => (openFold === undefined ? holdsNext : openFold === key),
    toggle: (key, open) => setOpenFold(open ? key : null),
  }

  if (isLoading) return <Shell back={back}><p>Loading…</p></Shell>
  if (isError || !data) return <Shell back={back}><p>{"Couldn't load this reading list."}</p></Shell>

  const { list, length, phases } = data
  const all = phases.flatMap(phaseIssues)
  const run = all.filter((i) => inLength(i, length))
  const { owned, read } = tally(run)
  const nextId = data.next[length]
  const next = run.find((i) => i.id === nextId)
  const herePhase = phases.findIndex((p) => phaseIssues(p).some((i) => i.id === nextId))
  const counts = { core: all.filter((i) => !i.extra).length, full: all.length }

  return (
    <Shell back={back}>
      <h1 className="page-title">{list.name}</h1>
      <p className="arc-detail__meta">
        {[list.universe, list.years, `${owned} of ${run.length} in your library`, `${read} read`]
          .filter(Boolean).join(' · ')}
      </p>
      {list.description && <p className="arc-detail__deck">{list.description}</p>}
      <div className="arc-detail__actions list-detail__actions">
        {/* Only when the next issue is one you have: a gap has nothing to open, and the
            open phase already shows it with the way to fill it. */}
        {next?.owned && next.bookId != null && (
          <Link className="btn" to={`/read/${next.bookId}`}>Continue · {arcIssueLabel(next)}</Link>
        )}
        {/* A list with no tie-ins has one length, so there is nothing to choose. A best-of
            is followed a story at a time, beside each story, so it has no Follow here. */}
        {!list.bestOf && (data.hasExtras
          ? <ListFollowButton listId={list.id} length={length} counts={counts} />
          : <FollowButton target={{ kind: 'list', listId: list.id }} refId={list.id} />)}
        <button type="button" className="btn-ghost" onClick={() => setStatusOpen(true)}>Reading status</button>
      </div>
      {statusOpen && <ReadingStatusDialog listName={list.name} issues={all} onClose={() => setStatusOpen(false)} />}
      {list.bestOf && <BestOf sources={list.bestOf.sources} stories={phases} nextId={nextId} />}
      {!list.bestOf && phases.map((phase, i) => {
        const open = phasesToggled.get(phase.name) ?? i === herePhase
        return (
          <Phase
            key={phase.name}
            phase={phase}
            open={open}
            here={i === herePhase}
            length={length}
            nextId={nextId}
            listName={list.name}
            folds={folds}
            onToggle={() => setPhasesToggled((m) => new Map(m).set(phase.name, !open))}
          />
        )
      })}
    </Shell>
  )
}

function Shell({ back, children }: { back: ReturnType<typeof useBackLink>; children: ReactNode }) {
  return (
    <>
      <LibraryRail />
      <main className="library-content">
        <Link to={back.to} onClick={back.onClick} className="back-link">← {back.label}</Link>
        {children}
      </main>
    </>
  )
}
