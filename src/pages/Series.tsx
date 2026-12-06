import { useState } from 'react'
import { useParams, useSearchParams, useNavigate, Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../api'
import { statusFrom, withStatus } from '../lib/readStatus'
import CoverTile from '../components/CoverTile'
import ConfirmDeleteDialog from '../components/ConfirmDeleteDialog'
import { splitAnnuals } from '../lib/annuals'
import { useBackOrigin } from '../lib/backOrigin'
import OtherVolumes from '../components/OtherVolumes'
import BestOf from '../components/BestOf'
import { useDocumentTitle } from '../lib/useDocumentTitle'

type SeriesTab = 'issues' | 'best-of'

const TABS: ReadonlyArray<{ id: SeriesTab; label: string }> = [
  { id: 'issues', label: 'Issues' },
  { id: 'best-of', label: 'Best of' },
]

export default function Series() {
  const { name } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const seriesName = decodeURIComponent(name ?? '')
  useDocumentTitle(seriesName)
  const status = statusFrom(searchParams)
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [confirmRemove, setConfirmRemove] = useState(false)
  const back = useBackOrigin()

  const { data, isLoading, error } = useQuery({
    queryKey: ['series', seriesName, status],
    queryFn: () => api.getSeriesByName(seriesName, status ?? undefined),
  })

  // Same reason as the edition page: a ?status= filter narrows the editions listed, so
  // the confirm counts the whole series instead of the visible slice. The shelf of other
  // volumes needs it for the same reason - what is hidden by a filter is still owned -
  // and that is wanted on sight rather than on a click, so the filter alone asks for it.
  const { data: unfiltered } = useQuery({
    queryKey: ['series', seriesName, null],
    queryFn: () => api.getSeriesByName(seriesName),
    enabled: status !== null,
  })

  // A series' best stories, written down in code. Most series have none, and with none
  // there is no tab to choose and the page is the shelf it has always been. Keyed under
  // 'series' so a download that lands redraws its tile, as it does the shelf's.
  const { data: bestOf } = useQuery({
    queryKey: ['series', seriesName, 'best-of'],
    queryFn: () => api.getBestOf(seriesName),
  })
  const hasBestOf = Array.isArray(bestOf?.stories) && bestOf.stories.length > 0
  // The tab lives in the url, so a back press from a story's issue lands on the story.
  const tab: SeriesTab = hasBestOf && searchParams.get('tab') === 'best-of' ? 'best-of' : 'issues'
  const chooseTab = (id: SeriesTab) => setSearchParams((prev) => {
    const next = new URLSearchParams(prev)
    if (id === 'issues') next.delete('tab')
    else next.set('tab', id)
    return next
  }, { replace: true })

  const remove = useMutation({
    mutationFn: () => api.deleteSeries(seriesName),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['series'] })
      qc.invalidateQueries({ queryKey: ['editions'] })
      setConfirmRemove(false)
      navigate('/', { replace: true })
    },
  })

  if (isLoading) return <p>Loading…</p>
  if (error || !data) return <p>That series was not found.</p>

  const { series } = data
  const editions = series.editions.length

  // Comic Vine gives each year's annual its own volume, so a run followed for a while
  // brings one single-issue edition per year. Collapsed, they are one tile.
  //
  // Only from two upwards: a tile that opens onto a single tile is a click that buys
  // nothing, which is the rule the shelf already applies to a series holding one volume.
  //
  // Split over shelves rather than editions: by the time the page draws, three trade
  // lines of one run are already one thing, and an annual is a shelf of its own.
  const { runs, annuals } = splitAnnuals(series.shelves)
  const grouped = annuals.length > 1
  const shown = grouped ? runs : series.shelves
  // A limited series is a volume of its own but not a run of this one, and on a
  // franchise shelf there will eventually be more minis than runs. Split, the runs stay
  // where they have always been and the rest stops crowding them. The heading only
  // appears when something is under it: most series have no minis at all, and a
  // standing empty section on every one of those pages would be noise.
  const mainShelves = shown.filter((s) => !s.limited)
  const limitedShelves = shown.filter((s) => s.limited)
  // A shelf the server did not count contributes nothing rather than an NaN subtitle.
  const annualIssues = annuals.reduce((n, s) => n + (s.bookCount ?? 0), 0)

  // Under a ?status= filter the listed editions are only a slice, so the confirm waits
  // for the unfiltered series rather than understating what it is about to delete.
  const scope = status ? unfiltered?.series : series
  // What is already shelved, and so is not news. Comic Vine ids only - an edition that
  // was never matched cannot be recognised in a Comic Vine answer either way.
  //
  // Both ids, because both are ways of owning a volume: the run you hold as issues, and
  // the run you hold as trades of it. Without the second, the page offers "The Amazing
  // Spider-Man (2022) · Find" directly under a shelf of that name. The cost, taken
  // knowingly: the offer to go and find that run as single issues goes with it. And a
  // run's other volumes, which are drawn inside it - Mortal Thor is in Thor (2025).
  const ownedVolumeIds = (scope?.editions ?? [])
    .flatMap((e) => [e.comicvineId, e.collectsVolumeId, ...(e.cvParts ?? []).map((p) => p.volumeId)])
    .filter((id): id is number => id != null)
  // Who publishes this series: whatever its editions say, which in a library organised
  // by series is one answer. The first is as good as any; a series split across two
  // publishers is a mis-grouping rather than a case to design for.
  const seriesPublisher = (scope?.editions ?? []).find((e) => e.publisher)?.publisher ?? null
  const editionCount = scope?.editions.length ?? null
  const issueCount = scope?.bookCount ?? null

  return (
    <div>
      <Link to="/library" className="back-link">← Library</Link>
      <div className="series-header__title-row">
        <h1 className="page-title">{series.name}</h1>
        <button className="btn-danger" onClick={() => setConfirmRemove(true)}>Remove series</button>
      </div>
      <p className="page-subtitle">
        {editions} edition{editions === 1 ? '' : 's'} · {series.bookCount} issue
        {series.bookCount === 1 ? '' : 's'}
      </p>
      {confirmRemove && (
        <ConfirmDeleteDialog
          what={`series "${series.name}"`}
          detail={
            scope
              ? `${editionCount} edition${editionCount === 1 ? '' : 's'} · ${issueCount} issue${issueCount === 1 ? '' : 's'}`
              : undefined
          }
          fileCount={issueCount}
          deleting={remove.isPending}
          error={remove.isError ? `Remove failed: ${remove.error?.message}` : null}
          onConfirm={() => remove.mutate()}
          onClose={() => setConfirmRemove(false)}
        />
      )}

      {hasBestOf && (
        <div className="tabs" role="tablist" aria-label="Series view">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={tab === t.id ? 'tab tab--on' : 'tab'}
              onClick={() => chooseTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {tab === 'best-of' && bestOf && <BestOf bestOf={bestOf} />}

      {tab === 'issues' && (
        <>
          <div className="tile-grid">
            {mainShelves.map((shelf) => (
              <CoverTile
                key={shelf.key}
                /* A shelf of several editions is a thing of its own and has a page of its
                   own; a shelf of one is that edition, and goes on linking where it always
                   did. volumeId carries exactly that distinction. */
                to={withStatus(
                  shelf.volumeId == null ? `/edition/${shelf.editions[0].id}` : `/volume/${shelf.volumeId}`,
                  status,
                )}
                state={back}
                /* The shelf has no art of its own, so it borrows the first edition's, the
                   way the annuals tile borrows the first annual's. */
                img={`/api/editions/${shelf.editions[0].id}/thumbnail`}
                title={shelf.name}
                subtitle={`${shelf.bookCount} issue${shelf.bookCount === 1 ? '' : 's'}`}
              />
            ))}
            {grouped && (
              <CoverTile
                to={withStatus(`/series/${encodeURIComponent(seriesName)}/annuals`, status)}
                /* The first annual's cover, because the group has no art of its own and a
                   blank box beside the run would read as a thumbnail that failed to load. */
                img={`/api/editions/${annuals[0].editions[0].id}/thumbnail`}
                title="Annuals"
                subtitle={`${annualIssues} issue${annualIssues === 1 ? '' : 's'}`}
              />
            )}
          </div>

          {limitedShelves.length > 0 && (
            <section className="series-limited">
              <h2 className="shelf-heading">Limited series</h2>
              <div className="tile-grid">
                {limitedShelves.map((shelf) => (
                  <CoverTile
                    key={shelf.key}
                    to={withStatus(
                      shelf.volumeId == null ? `/edition/${shelf.editions[0].id}` : `/volume/${shelf.volumeId}`,
                      status,
                    )}
                    state={back}
                    img={`/api/editions/${shelf.editions[0].id}/thumbnail`}
                    title={shelf.name}
                    subtitle={`${shelf.bookCount} issue${shelf.bookCount === 1 ? '' : 's'}`}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Held back until the whole series is in hand: offering a volume as new because a
              filter is hiding the copy you own is worse than offering it a moment later. */}
          {scope && (
            <OtherVolumes
              series={series.name}
              ownedVolumeIds={ownedVolumeIds}
              publisher={seriesPublisher}
            />
          )}
        </>
      )}
    </div>
  )
}
