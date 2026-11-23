import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../api'
import type { FilterState } from '../api'
import { STATUS_LABELS } from '../lib/readStatus'
import FilterSidebar from './FilterSidebar'

interface LibraryRailProps {
  activeUniverse?: string | null
  activeStatus?: FilterState | null
  /** Omitted on pages that are not the library — the rail navigates home instead. */
  onUniverse?: (key: string | null) => void
  /** One universe is always chosen: clicking the chosen one keeps it rather than clearing. */
  universeRequired?: boolean
  onStatus?: (key: string | null) => void
  /** Offer Read beside Unread. Off everywhere but search: the shelf is about what is left
   *  to read, while a search is unfiltered and so returns finished comics as well. */
  includeRead?: boolean
}

/**
 * The three rails beside the library. Lives outside the library page so the arc views can
 * render it too, which is what keeps the sidebar in place while you browse an arc.
 *
 * Universes and Status filter in place when the library owns them; from an arc page they
 * navigate home instead, carrying the one you clicked in the url.
 */
export default function LibraryRail({
  activeUniverse = null, activeStatus = null, onUniverse, onStatus, includeRead = false, universeRequired = false,
}: LibraryRailProps) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const onArcs = pathname.startsWith('/arcs')
  const onFollowing = pathname.startsWith('/following')
  const onLists = pathname.startsWith('/lists')
  const { data: universesData } = useQuery({ queryKey: ['universes'], queryFn: api.getUniverses })
  const { data: allEditionsData } = useQuery({ queryKey: ['editions', null], queryFn: () => api.getEditions() })
  const { data: readStateData } = useQuery({ queryKey: ['read-states'], queryFn: api.getReadStates })
  const { data: arcsData } = useQuery({ queryKey: ['arcs'], queryFn: api.getArcs })
  const { data: followsData } = useQuery({ queryKey: ['follows'], queryFn: api.getFollows })
  const { data: listsData } = useQuery({ queryKey: ['reading-lists'], queryFn: api.getReadingLists })

  const universes = universesData?.universes ?? []
  const items: { key: string; label: string }[] = universes.map((p) => ({ key: p.name, label: p.name }))

  // Runs with no universe of their own still need a way to be found.
  const unknownCount = (allEditionsData?.editions.length ?? 0) - universes.reduce((sum, p) => sum + p.count, 0)
  if (unknownCount > 0) items.push({ key: '__unknown__', label: 'Unknown' })

  const arcs = arcsData?.arcs ?? []
  const following = followsData?.follows ?? []
  const lists = listsData?.lists ?? []

  return (
    <nav className="library-rail">
      <FilterSidebar
        title="Universes"
        items={items}
        active={activeUniverse}
        required={universeRequired}
        onSelect={onUniverse ?? ((key) => navigate(key ? `/?universe=${encodeURIComponent(key)}` : '/'))}
      />
      <FilterSidebar
        title="Status"
        // Which leaves one entry, Unread, and that is the whole question the rail asks:
        // what is left to read. Read is dropped because browsing what you have finished is
        // what the unfiltered shelf is for. The state itself still exists — progress and
        // counts both use it; this is one entry in a rail, not a change to what is tracked.
        items={(readStateData?.readStates ?? [])
          .filter((s) => includeRead || s.name !== 'read')
          .map((s) => ({ key: s.name, label: STATUS_LABELS[s.name] }))}
        active={activeStatus}
        onSelect={onStatus ?? ((key) => navigate(key ? `/?status=${key}` : '/'))}
      />
      {/* Doors, not filters: Universes and Status narrow the shelf you are looking at,
          while these two lead to shelves of their own. They share a heading because the
          rail has exactly one visual language - a titled group of tight rows - and two
          lone untitled links floating under Status read as neither a group nor a filter.
          Each keeps its own labelled region so it is still announced as its own thing. */}
      {(arcs.length > 0 || lists.length > 0 || following.length > 0) && (
        <div className="filter-sidebar">
          <div className="filter-sidebar__title">Shelves</div>
          {arcs.length > 0 && (
            <aside aria-label="Story Arcs">
              {/* One door, not a list: arc names are long and there is no ceiling on how
                  many a library accumulates, so the rail would truncate and then overflow. */}
              <ul className="filter-sidebar__list">
                <li>
                  <Link to="/arcs" className={`filter-sidebar__item${onArcs ? ' filter-sidebar__item--active' : ''}`}>
                    <span className="filter-sidebar__label">Story Arcs</span>
                  </Link>
                </li>
              </ul>
            </aside>
          )}
          {lists.length > 0 && (
            <aside aria-label="Reading Lists">
              <ul className="filter-sidebar__list">
                <li>
                  <Link to="/lists" className={`filter-sidebar__item${onLists ? ' filter-sidebar__item--active' : ''}`}>
                    <span className="filter-sidebar__label">Reading Lists</span>
                  </Link>
                </li>
              </ul>
            </aside>
          )}
          {following.length > 0 && (
            <aside aria-label="Following">
              <ul className="filter-sidebar__list">
                <li>
                  <Link to="/following" className={`filter-sidebar__item${onFollowing ? ' filter-sidebar__item--active' : ''}`}>
                    <span className="filter-sidebar__label">Following</span>
                  </Link>
                </li>
              </ul>
            </aside>
          )}
        </div>
      )}
    </nav>
  )
}
