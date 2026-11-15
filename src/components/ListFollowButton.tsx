import { useEffect, useId, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../api'
import type { ListLength } from '../api'

interface ListFollowButtonProps {
  listId: number
  /** The length the list is followed in, which the page was sent. Core when it is not. */
  length: ListLength
  /** How many issues each length holds, so a choice says what it signs you up for. */
  counts: Record<ListLength, number>
}

const NAMES: Record<ListLength, string> = { core: 'Core', full: 'Full' }
const issues = (n: number) => `${n} issue${n === 1 ? '' : 's'}`

/**
 * Follow a reading list, in a length. The page draws every issue whatever you follow, so
 * the length lives here, with what it changes: what is queued next, where you are, and
 * every count. Not following, you have chosen neither; following, the button says which,
 * and the menu offers the other one and the way out.
 *
 * It reads the follow list as FollowButton does, so this and the Following shelf are one
 * source of truth.
 */
export default function ListFollowButton({ listId, length, counts }: ListFollowButtonProps) {
  const qc = useQueryClient()
  const menuId = useId()
  const root = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const { data, isSuccess } = useQuery({ queryKey: ['follows'], queryFn: api.getFollows })
  const followed = (data?.follows ?? []).some((f) => f.kind === 'list' && f.refId === listId)

  // The length moves the next issue and every count - on this page, on the shelf, and the
  // "47 of 92" on an issue's page - so all of them are read again, on failure too.
  const refresh = () => Promise.all([
    qc.invalidateQueries({ queryKey: ['follows'] }),
    qc.invalidateQueries({ queryKey: ['reading-list'] }),
    qc.invalidateQueries({ queryKey: ['reading-lists'] }),
    qc.invalidateQueries({ queryKey: ['book'] }),
  ])
  const start = useMutation({ mutationFn: (l: ListLength) => api.followList(listId, l), onSettled: refresh })
  const stop = useMutation({ mutationFn: () => api.unfollow('list', listId), onSettled: refresh })
  const busy = start.isPending || stop.isPending

  // The menu closes on a click anywhere else, and on Escape.
  useEffect(() => {
    if (!open) return undefined
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  const choose = (action: () => void) => () => { setOpen(false); action() }
  const other: ListLength = length === 'core' ? 'full' : 'core'

  return (
    <div className="follow-menu" ref={root}>
      <button
        type="button"
        className={`follow-button${followed ? ' follow-button--on' : ''}`}
        aria-expanded={open}
        aria-controls={menuId}
        disabled={busy || !isSuccess}
        onClick={() => setOpen((o) => !o)}
      >
        {/* Until the list has loaded the state is unknown, so claim neither. */}
        {!isSuccess ? '…' : followed ? `Following ${length}` : 'Follow'}
        <span className="follow-menu__caret" aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="follow-menu__list" id={menuId}>
          {followed
            ? (
              <>
                <button type="button" className="follow-menu__item" onClick={choose(() => start.mutate(other))} autoFocus>
                  Switch to {other} <span className="follow-menu__count">{issues(counts[other])}</span>
                </button>
                <button type="button" className="follow-menu__item" onClick={choose(() => stop.mutate())}>
                  Unfollow
                </button>
              </>
            )
            : (['core', 'full'] as const).map((l, i) => (
              <button
                key={l}
                type="button"
                className="follow-menu__item"
                onClick={choose(() => start.mutate(l))}
                autoFocus={i === 0}
              >
                {NAMES[l]} <span className="follow-menu__count">{issues(counts[l])}</span>
              </button>
            ))}
        </div>
      )}
    </div>
  )
}
