import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../api'
import type { FilterState } from '../api'
import { statusFrom } from '../lib/readStatus'
import CoverTile from '../components/CoverTile'
import LibraryRail from '../components/LibraryRail'
import { tileLabel } from '../lib/tileLabel'
import { groupByVolume, groupByArc } from '../lib/volumeGroups'
import { useDocumentTitle } from '../lib/useDocumentTitle'
import { useHomeUniverse } from '../lib/useHomeUniverse'
import { tileAnchor, useStoryLines } from '../lib/useStoryLines'
import VolumeGroupTile from '../components/VolumeGroupTile'
import ArcGroupTile from '../components/ArcGroupTile'

/** What an empty result should say, so a blank grid never reads like a failure. */
const NOTHING: Record<FilterState, string> = {
  unread: 'Nothing unread.',
  read: 'Nothing read yet.',
}

export default function Library() {
  // The shelf is where the app starts, so it is the app's own name and nothing else.
  useDocumentTitle()
  // The status lives in the url so it survives a refresh and can be carried into
  // every link, which is what keeps the filter applied as you drill down.
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedStatus = statusFrom(searchParams)
  // So does the universe, so Back from a run lands on the universe you left. Without one
  // in the url the shelf opens on the home universe: it always shows one, never all.
  const home = useHomeUniverse()
  const selectedUniverse = searchParams.get('universe') ?? home.universe
  const ready = searchParams.has('universe') || home.ready
  // For the same reason: a shelf you gathered into arcs should still be gathered into arcs
  // after a refresh, and should be what a link to it shows.
  const byArc = searchParams.get('group') === 'arcs'

  // A status filter asks a question about comics — "what do I read next" — so it is
  // answered with comics. Without one the shelf is the series level, as it has always
  // been. The two queries are exclusive; only the one being shown runs.
  const showingBooks = selectedStatus !== null

  const series = useQuery({
    queryKey: ['series', selectedUniverse, selectedStatus],
    queryFn: () => api.getSeries({ universe: selectedUniverse ?? undefined }),
    enabled: ready && !showingBooks,
  })
  const books = useQuery({
    queryKey: ['library-books', selectedUniverse, selectedStatus],
    queryFn: () => api.getLibraryBooks({ readState: selectedStatus!, universe: selectedUniverse }),
    enabled: ready && showingBooks,
  })

  const { isLoading, error } = showingBooks ? books : series

  const unread = selectedStatus === 'unread' && books.data ? books.data.books : []
  // A shelf with no arcs on it is not offered the toggle: it would be a switch with no
  // effect on anything in front of you.
  const hasArcs = unread.some((b) => b.arcs.length > 0)
  const { arcs, rest } = byArc ? groupByArc(unread) : { arcs: [], rest: unread }
  const volumes = groupByVolume(rest)
  const stories = useStoryLines(volumes.map(tileAnchor))

  // The two rails are layers: Unread narrows the universe you are in, and changing either
  // leaves the other where it was. Each writes through the functional form so the other
  // rail's param survives.
  const chooseUniverse = (key: string | null) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      if (key) next.set('universe', key)
      else next.delete('universe')
      return next
    })
  }
  const chooseStatus = (key: string | null) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      // Grouping is a way of reading the unread shelf, so it leaves with it.
      next.delete('group')
      if (key) next.set('status', key)
      else next.delete('status')
      return next
    })
  }
  const chooseGrouping = (grouped: boolean) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.set('status', 'unread')
      if (grouped) next.set('group', 'arcs')
      else next.delete('group')
      return next
    })
  }

  return (
    <>
      <LibraryRail
        activeUniverse={selectedUniverse}
        activeStatus={selectedStatus}
        universeRequired
        onUniverse={chooseUniverse}
        onStatus={chooseStatus}
      />
      <main className="library-content">

        <h1 className="page-title">Library</h1>
        {isLoading && <p>Loading…</p>}
        {error && <p>Failed to load library.</p>}
        {showingBooks && books.data && (
          books.data.books.length === 0
            ? <p>{NOTHING[selectedStatus]}</p>
            : selectedStatus === 'unread'
              ? (
                <>
                  {/* Unread is the shelf that accumulates - a run you are behind on puts
                      every one of its issues here at once, and the one you are partway
                      through sits among them until you finish it - so it collapses to a
                      tile per volume. No further: a tile per series hid every run and mini
                      series behind one cover, and a volume you cannot see is one you
                      forget you have unread issues in. */}
                  {hasArcs && (
                    <label className="shelf-toggle">
                      <input
                        type="checkbox"
                        checked={byArc}
                        onChange={(e) => chooseGrouping(e.target.checked)}
                      />
                      Group story arcs
                    </label>
                  )}
                  {arcs.length > 0 && (
                    <>
                      {/* Named only when both halves are on the shelf: a single unlabelled
                          grid is what every other view here is. */}
                      {volumes.length > 0 && <h2 className="shelf-heading">Story Arcs</h2>}
                      <div className="tile-grid">
                        {arcs.map((arc) => <ArcGroupTile key={arc.name} group={arc} />)}
                      </div>
                      {volumes.length > 0 && <h2 className="shelf-heading">Volumes</h2>}
                    </>
                  )}
                  {volumes.length > 0 && (
                    <div className="tile-grid">
                      {volumes.map((group) => (
                        <VolumeGroupTile key={group.shelfKey} group={group} story={stories.lines[tileAnchor(group) ?? '']} />
                      ))}
                    </div>
                  )}
                </>
              )
              : (
                <div className="tile-grid">
                  {books.data.books.map((b) => (
                    <CoverTile
                      key={b.id}
                      // Straight into the comic, closing into its run - see VolumeGroupTile.
                      to={`/read/${b.id}`}
                      state={{ back: 'run' }}
                      img={`/api/books/${b.id}/thumbnail`}
                      title={tileLabel(b)}
                      subtitle={b.number ? `#${b.number}` : ''}
                      readState={b.readState}
                      percent={b.percent}
                    />
                  ))}
                </div>
              )
        )}
        {!showingBooks && series.data && (
          <div className="tile-grid">
            {(series.data.series ?? []).map((series) => {
              // The home screen is the series level throughout - even a series holding a
              // single edition is opened through its own page, so the hierarchy reads the
              // same way everywhere. The cover still comes from the first edition.
              const cover = series.editions[0]
              const editions = series.editions.length
              return (
                <CoverTile
                  key={series.name}
                  to={`/series/${encodeURIComponent(series.name)}`}
                  img={`/api/editions/${cover.id}/thumbnail`}
                  title={series.name}
                  subtitle={`${editions} edition${editions === 1 ? '' : 's'} · ${series.bookCount} issue${series.bookCount === 1 ? '' : 's'}`}
                />
              )
            })}
          </div>
        )}
      </main>

    </>
  )
}
