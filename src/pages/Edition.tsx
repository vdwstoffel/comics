import { useRef, useState } from 'react'
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../api'
import type { ApiBook, ApiCollectsProposal, ApiRunPart, ApiVolumeIssue } from '../api'
import { useDownload } from '../lib/useDownload'
import { useBackLink } from '../lib/backOrigin'
import { statusFrom, STATUS_LABELS } from '../lib/readStatus'
import CoverTile from '../components/CoverTile'
import { tileLabel } from '../lib/tileLabel'
import { useUpcoming } from '../lib/useUpcoming'
import { upcomingForEdition, highestPlainNumber } from '../lib/upcomingForEdition'
import { volumeEntries, annualEditionsOf } from '../lib/volumeEntries'
import { seriesOfVolume } from '../lib/annuals'
import { invalidateReadState } from '../lib/readStateQueries'
import EditionEditDialog from '../components/EditionEditDialog'
import CollectsBanner, { volumeHref, volumeLabel } from '../components/CollectsBanner'
import RunPartsBanner, { partSpan } from '../components/RunPartsBanner'
import EditionLinks from '../components/EditionLinks'
import ConfirmDeleteDialog from '../components/ConfirmDeleteDialog'
import FollowButton from '../components/FollowButton'
import EditionRun from '../components/EditionRun'
import VolumeIssueTile from '../components/VolumeIssueTile'
import StoryGroup from '../components/StoryGroup'
import StoryLine from '../components/StoryLine'
import StoryIssueTile from '../components/StoryIssueTile'
import { booksOfIssues, storySections, storyYouAreIn } from '../lib/storySections'
import type { StoryEntry, StorySection } from '../lib/storySections'
import { useDocumentTitle } from '../lib/useDocumentTitle'

export default function Edition() {
  const { id } = useParams()
  const { liveByIssue } = useDownload()
  const [searchParams, setSearchParams] = useSearchParams()
  const status = statusFrom(searchParams)
  const navigate = useNavigate()
  // A run is reached from the library, a series, the follows shelf or an issue's details;
  // the link out names whichever of those it was.
  const back = useBackLink('/', 'Library')
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  // A volume is the run. The wall of covers is a way of finding one comic in it, asked
  // for and then left, so it lives in the url of this volume and nowhere else - choosing
  // it here says nothing about how you want to open the next volume.
  //
  // In the url rather than in state because a cover in that wall has to say two things at
  // once - show the run, and show it on this comic - and only a url carries both in one
  // navigation. Held as state, the switch re-rendered the page before the navigation
  // landed, and the run wrote its own opening choice over the comic on its way in.
  const showingCovers = searchParams.get('view') === 'grid'
  const showCovers = (on: boolean) => {
    const params = new URLSearchParams(searchParams)
    if (on) params.set('view', 'grid')
    else params.delete('view')
    setSearchParams(params, { replace: true })
  }

  const { data, isLoading } = useQuery({
    queryKey: ['edition', id, status],
    queryFn: () => api.getEditionDetail(id!, status ?? undefined),
  })

  useDocumentTitle(data?.edition.name)

  // Removing takes the whole edition, so the confirm must count every issue - the list
  // above it may be showing only the ?status= slice. Fetched only when the dialog opens.
  const { data: unfiltered } = useQuery({
    queryKey: ['edition', id, null],
    queryFn: () => api.getEditionDetail(id!),
    enabled: confirmRemove && status !== null,
  })

  const remove = useMutation({
    mutationFn: () => api.deleteEdition(id!),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['editions'] })
      qc.invalidateQueries({ queryKey: ['series'] })
      setConfirmRemove(false)
      navigate('/', { replace: true })
    },
  })

  const rename = useMutation({
    mutationFn: (name: string) => api.renameEdition(id!, name),
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ['edition'] })
      qc.invalidateQueries({ queryKey: ['series'] })
      setEditing(false)
      navigate(`/edition/${result.edition.id}`)
    },
  })

  // Every other edition, so a Comic Vine rename that lands on a name already in use
  // can be worded as a merge instead. Same list EditionCombobox draws its options from.
  const { data: editionsData } = useQuery({
    queryKey: ['editions', null],
    queryFn: () => api.getEditions(),
  })
  // Pending, errored, or any future paused state all share the same property: we
  // cannot yet tell a rename from a merge. Gate on whether the answer is known at
  // all, not on whether a fetch happens to be in flight right now.
  // The whole run, so a gap in it is visible rather than something to work out by hand.
  // Skipped while a read filter is on: a placeholder has no read state, so it cannot
  // honestly survive a filter that asks about one.
  // Set just before a refetch and consumed by it, so pressing Refresh bypasses the
  // server's day-long cache while an ordinary render does not. It stays out of the query
  // key deliberately: a forced read and a normal one are the same data, not two caches.
  const forceRefresh = useRef(false)
  const { data: volume, isFetching: volumeFetching, refetch: refetchVolume } = useQuery({
    queryKey: ['edition-issues', id],
    queryFn: () => {
      const force = forceRefresh.current
      forceRefresh.current = false
      return api.getEditionIssues(id!, force)
    },
    enabled: status === null,
    // Deliberately no staleTime. This response carries Comic Vine's issue list, which is
    // worth caching, AND which of your books are in it, which is not: holding it for five
    // minutes meant a comic you had just uploaded was absent from `extras` and so was not
    // drawn at all. Re-reading costs nothing — the server serves the issue list from
    // SQLite for a day, so a refetch never reaches Comic Vine.
  })
  // The paperbacks that collect the run, which lay the covers grid out as its stories. The
  // server looks them up behind the page, so while `checking` says it is still looking
  // this asks again. Refresh looks them up again too, with the run.
  const forceStories = useRef(false)
  const { data: stories, refetch: refetchStories } = useQuery({
    queryKey: ['edition-stories', id],
    queryFn: () => {
      const force = forceStories.current
      forceStories.current = false
      return api.getEditionStories(id!, force)
    },
    enabled: status === null,
    refetchInterval: (q) => (q.state.data?.checking ? 3000 : false),
  })

  const refreshRun = () => {
    forceRefresh.current = true
    void refetchVolume()
    forceStories.current = true
    void refetchStories()
  }

  // Marvel's calendar, shared with the Upcoming tab under one query key. Nothing is done
  // with a failure: a volume page is not the place to report that Marvel is unreachable,
  // and the section simply does not appear.
  const { data: upcoming } = useUpcoming()

  const editionsKnown = editionsData !== undefined

  // Comic Vine's name for the volume, plus the year its run started, is what this
  // edition should be called. Offered, never applied on its own.
  const suggested = data?.edition.cvName && data.edition.cvStartYear
    ? `${data.edition.cvName} (${data.edition.cvStartYear})`
    : null
  const needsRename = suggested !== null && suggested !== data?.edition.name
  // Renaming onto an existing name merges into it; the button has to say so.
  const collides = needsRename
    && (editionsData?.editions ?? []).some((e) => e.name === suggested && e.id !== data?.edition.id)

  // What this edition reprints. Asked for once per edition, ever: the server stamps the
  // question as put, so a decline is not re-proposed on every visit.
  // Set when the user asks Comic Vine again after a decline or a miss, and consumed by
  // the refetch - the same shape the run's Refresh uses, and out of the query key for
  // the same reason: a forced read and a normal one are the same data, not two caches.
  const recheckCollects = useRef(false)
  const { data: collects, refetch: refetchCollects } = useQuery({
    queryKey: ['edition-collects', id],
    queryFn: () => {
      const force = recheckCollects.current
      recheckCollects.current = false
      return api.getCollects(id!, force)
    },
  })

  const invalidateShelves = () => {
    qc.invalidateQueries({ queryKey: ['edition-collects', id] })
    qc.invalidateQueries({ queryKey: ['series'] })
    qc.invalidateQueries({ queryKey: ['volume'] })
    // The home shelf groups on the answer too.
    qc.invalidateQueries({ queryKey: ['books'] })
  }

  const confirmCollects = useMutation({
    mutationFn: (proposal: ApiCollectsProposal) => api.confirmCollects(id!, proposal),
    onSuccess: invalidateShelves,
  })

  const declineCollects = useMutation({
    mutationFn: () => api.declineCollects(id!),
    onSuccess: invalidateShelves,
  })

  // The run's other volumes - Mortal Thor's #7-13 inside Thor (2025). An answer changes
  // which issues the run holds, so the run is read again with it.
  const { data: runParts } = useQuery({
    queryKey: ['edition-parts', id],
    queryFn: () => api.getRunParts(id!),
    enabled: data?.edition.comicvineId != null,
  })

  const invalidateRun = () => {
    qc.invalidateQueries({ queryKey: ['edition-parts', id] })
    qc.invalidateQueries({ queryKey: ['edition-issues', id] })
    qc.invalidateQueries({ queryKey: ['edition', id] })
    // The series page leaves out the volumes it already holds, and this one now does.
    qc.invalidateQueries({ queryKey: ['series'] })
  }

  // The volume this edition is confirmed to reprint - said on the count line, and
  // changed in the edit dialog.
  const shelvedUnder = collects?.confirmed ? collects.proposal : null

  const addPart = useMutation({
    mutationFn: (part: Pick<ApiRunPart, 'volumeId'> & Partial<ApiRunPart>) => api.addRunPart(id!, part),
    onSuccess: invalidateRun,
  })

  const removePart = useMutation({
    mutationFn: (volumeId: number) => api.removeRunPart(id!, volumeId),
    onSuccess: invalidateRun,
  })

  const applyName = useMutation({
    mutationFn: () => api.renameEdition(id!, suggested!, seriesOfVolume(data!.edition.cvName!)),
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ['edition'] })
      qc.invalidateQueries({ queryKey: ['editions'] })
      qc.invalidateQueries({ queryKey: ['series'] })
      navigate(`/edition/${result.edition.id}`, { replace: true })
    },
  })

  const getAll = useMutation({
    mutationFn: () => api.downloadAllMissing(id!),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['download'] }),
  })
  // Get all, asked of one story's gaps: pressed on its paperback in the covers grid.
  const getStory = useMutation({
    mutationFn: ({ issueIds }: { key: string; issueIds: number[] }) => api.downloadAllMissing(id!, issueIds),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['download'] }),
  })

  const markAll = useMutation({
    mutationFn: (completed: boolean) => api.putEditionProgress(id!, completed),
    onSuccess: () => invalidateReadState(qc),
  })

  const lookup = useMutation({
    mutationFn: () => api.checkComicVineVolume(id!),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['edition'] }),
  })

  const setSeries = useMutation({
    mutationFn: (seriesName: string) => api.setEditionSeries(id!, seriesName),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edition', id] })
      qc.invalidateQueries({ queryKey: ['series'] })
    },
  })

  const setLimited = useMutation({
    mutationFn: (limited: boolean) => api.setEditionLimited(id!, limited),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edition'] })
      qc.invalidateQueries({ queryKey: ['series'] })
    },
  })

  const setUniverse = useMutation({
    mutationFn: (universe: string | null) => api.setEditionUniverse(id!, universe),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edition'] })
      qc.invalidateQueries({ queryKey: ['editions'] })
      qc.invalidateQueries({ queryKey: ['universes'] })
      qc.invalidateQueries({ queryKey: ['series'] })
    },
  })

  // What the dialog offers: every universe the rail lists.
  const { data: universesData } = useQuery({
    queryKey: ['universes'], queryFn: api.getUniverses, enabled: editing,
  })

  const handleSave = async ({ name, seriesName, limited, universe }: {
    name: string; seriesName: string; limited: boolean; universe: string | null
  }) => {
    // Only send what actually changed: a rename also moves files on disk.
    if (seriesName !== (data?.edition.seriesName ?? '')) await setSeries.mutateAsync(seriesName)
    if (limited !== (data?.edition.limited ?? false)) await setLimited.mutateAsync(limited)
    if (universe !== (data?.edition.universePick ?? null)) await setUniverse.mutateAsync(universe)
    if (name !== data?.edition.name) {
      rename.mutate(name)
      return
    }
    setEditing(false)
  }

  if (isLoading) return <p>Loading…</p>
  if (!data) return null

  // Every publisher's weeks together: DC's list is empty until it has a source at all,
  // and which publisher a solicitation came from is not something this section says.
  const soon = upcomingForEdition(
    (upcoming?.publishers ?? []).flatMap((p) => p.weeks),
    {
      name: data.edition.name,
      seriesName: data.edition.seriesName,
      cvName: data.edition.cvName,
      cvStartYear: data.edition.cvStartYear,
      lastHeldNumber: highestPlainNumber(data.books.map((b) => b.number)),
    },
  )

  const bookCount = data.books.length
  const bookLabel = `${bookCount} book${bookCount === 1 ? '' : 's'}`

  // Search the index for the series this edition belongs to, from its first issue
  // onwards. An edition whose series was cleared by hand searches for its own name.
  const findParams = new URLSearchParams({
    q: data.edition.seriesName?.trim() || data.edition.name,
  })
  const years = data.books.map((b) => b.year).filter((y): y is number => typeof y === 'number')
  if (years.length) findParams.set('yearFrom', String(Math.min(...years)))
  const searchHref = `/search?${findParams}`

  // Render the run itself only when Comic Vine actually gave us one; otherwise the page
  // falls back to the books, which is also what a volumeless edition and an unreachable
  // Comic Vine get.
  // The annuals you have live in editions of their own, so they come with the run.
  const runBooks = [...data.books, ...(volume?.annualBooks ?? [])]
  const bookById = new Map(runBooks.map((b) => [b.id, b]))
  // Defensive against a response that is not the shape we expect: a run we cannot read is
  // no reason to take the page down with it.
  // A run that has been read at all is one there is a point in reading again.
  const canRefresh = !!volume?.fetchedAt
  const runIssues = volume?.issues ?? []
  const runExtras = volume?.extras ?? []
  const showRun = runIssues.length > 0 || runExtras.length > 0
  const cvUrl = volume?.siteUrl ?? null
  // What one press would take: the gaps exactly one scraped release can fill, minus the
  // ones already in the queue - pressing Get on two of three should leave the button
  // offering the one that is left. The server decides all of this again for itself; this
  // is what the label has to say honestly before you commit to it.
  const gettable = runIssues.filter((i) => !i.owned && i.match != null && !liveByIssue.has(i.id))
  // The meta line carries two independent things - when the run was read, and where the
  // volume lives on Comic Vine. Either alone is reason enough to draw it: an edition whose
  // run Comic Vine would not give us is when you most want to go and look it up.
  const showRunMeta = (showRun && canRefresh) || !!cvUrl

  // One flat list of the run, however much of it Comic Vine knew about.
  const entries = volumeEntries({
    issues: runIssues,
    extras: runExtras,
    books: runBooks,
    editions: annualEditionsOf(volume?.annualBooks),
  })
  // A filtered page has no run at all - the run query is not even enabled under one,
  // because a placeholder has no read state to filter by - so there is nothing to walk
  // and the grid of what survived the filter is the only honest view.
  const canCarousel = status === null && entries.length > 0
  const editionBooks = (status ? unfiltered?.books : data.books) ?? []
  // The covers grid as the run's stories, when there are any to lay it out by. Defensive
  // for the same reason as the run: a response of the wrong shape is no stories at all.
  const isRead = (issue: ApiVolumeIssue) => issue.bookId != null && bookById.get(issue.bookId)?.readState === 'read'
  const sections = showRun && Array.isArray(stories?.groups) ? storySections(runIssues, stories.groups, isRead) : []
  const seriesName = data.edition.seriesName?.trim() || data.edition.cvName || data.edition.name
  const storyLine = storyYouAreIn(sections, runIssues)
  const gettableIds = new Set(gettable.map((i) => i.id))

  // A story's own Get: the gaps of it that Get all would take, and nothing it would not.
  // Another series' issue in a crossover's book has its own Get on its tile.
  const storyAction = (section: StorySection) => {
    const missing = section.entries.flatMap((e) => (e.kind === 'issue' && gettableIds.has(e.issue.id) ? [e.issue.id] : []))
    const asked = getStory.variables?.key === section.key
    if (missing.length === 0) return asked && getStory.isError ? <span className="story-group__error">{getStory.error.message}</span> : null
    return (
      <>
        <button
          type="button"
          className="btn-ghost story-group__get"
          disabled={getStory.isPending || getAll.isPending}
          onClick={() => getStory.mutate({ key: section.key, issueIds: missing })}
        >
          {asked && getStory.isPending ? 'Queueing…' : `↓ Get ${missing.length} missing`}
        </button>
        {asked && getStory.isError && <span className="story-group__error">{getStory.error.message}</span>}
      </>
    )
  }

  const extraTiles = runExtras.map((extra) => {
    const b = bookById.get(extra.bookId)
    return (
      <CoverTile
        key={extra.bookId}
        to={`/edition/${id}?view=carousel&issue=book-${extra.bookId}`}
        img={`/api/books/${extra.bookId}/thumbnail`}
        title={tileLabel(b, extra.number, extra.title)}
        subtitle={extra.number ? `#${extra.number}` : ''}
        readState={b?.readState}
        percent={b?.percent}
      />
    )
  })

  const storyEntry = (section: StorySection, entry: StoryEntry) => {
    // Another series' issue a crossover's own book prints with the run's - full size, as
    // the book has it, getting it as the arc page does.
    if (entry.kind === 'other') {
      return (
        <StoryIssueTile
          key={`${section.key}-${entry.issue.id}`}
          issue={entry.issue}
          get={() => api.downloadArcIssue(entry.issue.id)}
          download={(indexId) => api.downloadArcIssue(entry.issue.id, indexId)}
        />
      )
    }
    const { issue, part } = entry
    return (
      <div key={issue.id} className="story-issue">
        <VolumeIssueTile
          issue={issue}
          book={bookById.get(issue.bookId ?? -1)}
          editionId={id!}
          editionName={data.edition.name}
          seriesName={seriesName}
        />
        {part && <p className="story-issue__notes">{part === 'material' ? 'In part' : part}</p>}
      </div>
    )
  }
  const allRead = editionBooks.length > 0 && editionBooks.every((b) => b.readState === 'read')
  const showCarousel = canCarousel && !showingCovers

  return (
    <div>
      <Link to={back.to} onClick={back.onClick} className="back-link">← {back.label}</Link>
      <div className="edition-header">
        <div className="edition-header__title-row">
          <h1 className="page-title">{data.edition.name}</h1>
          <button className="btn-icon" onClick={() => setEditing(true)}
            title="Edit edition" aria-label="Edit edition">
            ✏
          </button>
          <Link to={searchHref} className="edition-header__find">Find more</Link>
          {/* Beside Find more: both are about what comes next for this run. A volume Comic
              Vine has not matched has nothing to watch, so it says so rather than accepting
              a follow that could never do anything. */}
          <FollowButton
            target={{ kind: 'volume', editionId: data.edition.id }}
            refId={data.edition.id}
            unavailable={data.edition.comicvineId == null ? 'Match this volume to Comic Vine to follow it' : undefined}
          />
          {/* Only when there is something to take: a complete volume, and one whose every
              gap the rule refused to close, both have nothing to offer in bulk. In the
              carousel the sidebar carries this, beside the gaps it would fill. */}
          {gettable.length > 0 && !showCarousel && (
            <button
              type="button"
              className="btn btn-ghost edition-header__get-all"
              disabled={getAll.isPending}
              onClick={() => getAll.mutate()}
            >
              {getAll.isPending ? 'Queueing…' : `↓ Get all ${gettable.length}`}
            </button>
          )}
          {/* One control, not a pair: there is no choice to make between two equals, only
              a wall of covers to ask for and then leave. Without a run - a filtered page,
              an edition with no volume - the covers are all there is and nothing switches. */}
          {canCarousel && (
            <button
              type="button"
              className="btn btn-ghost edition-header__covers"
              aria-pressed={showingCovers}
              onClick={() => showCovers(!showingCovers)}
            >
              {showingCovers ? 'Hide covers' : 'Show covers'}
            </button>
          )}
          {/* For a run read somewhere else - as collections, say, since replaced by its single
              issues. Its own comics only: an annual drawn in the run is another edition's.
              Decided on the whole edition, not on what a read filter is showing. */}
          {editionBooks.length > 0 && (
            <button
              type="button"
              className="btn btn-ghost edition-header__covers"
              disabled={markAll.isPending}
              onClick={() => markAll.mutate(!allRead)}
            >
              {allRead ? 'Mark all unread' : 'Mark all read'}
            </button>
          )}
          <button className="btn-danger" onClick={() => setConfirmRemove(true)}>Remove edition</button>
        </div>
        <p className="edition-header__count">
          {volume?.total ? `${volume.owned} of ${volume.total} issues` : bookLabel}
          {/* What has been answered about this edition's other volumes, said in passing.
              Changing it is the edit dialog's business; only a question gets a row. */}
          {shelvedUnder && (
            <>
              {' · shelved under '}
              <a href={volumeHref(shelvedUnder)} target="_blank" rel="noreferrer">{volumeLabel(shelvedUnder)}</a>
            </>
          )}
          {(runParts?.parts ?? []).map((part) => (
            <span key={part.volumeId}>
              {' · includes '}
              <a href={volumeHref(part)} target="_blank" rel="noreferrer">{volumeLabel(part)}</a>
              {partSpan(part)}
            </span>
          ))}
        </p>
        {/* The grid's own copy of where the run came from. In the carousel the sidebar
            carries this, beside the run rather than over it. Neither says when Comic Vine
            was last read: that is bookkeeping nobody acts on, and it was spending a line
            of the header - and three, wrapped, on a phone. A run we could not re-read
            still says so, because that is news. */}
        {!showCarousel && showRunMeta && (
          <p className="edition-header__run-meta">
            {showRun && canRefresh && (
              <>
                {volume?.stale && <span>Could not reach Comic Vine</span>}
                <button
                  type="button"
                  className="btn btn-ghost edition-header__refresh"
                  disabled={volumeFetching}
                  onClick={refreshRun}
                >
                  {volumeFetching ? 'Refreshing…' : 'Refresh'}
                </button>
              </>
            )}
            {showRun && canRefresh && cvUrl && (
              <span className="edition-header__run-sep" aria-hidden="true">·</span>
            )}
            {cvUrl && (
              <a
                className="edition-header__cv-link"
                href={cvUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                See this volume on Comic Vine ↗
              </a>
            )}
          </p>
        )}
        {status && (
          <p className="edition-header__filter">
            Showing {STATUS_LABELS[status].toLowerCase()} issues
            {' · '}
            <Link to={`/edition/${id}`}>Show all</Link>
          </p>
        )}
        {data.edition.summary && <p className="edition-header__summary">{data.edition.summary}</p>}
      </div>

      {editing && (
        <EditionEditDialog
          name={data.edition.name}
          seriesName={data.edition.seriesName ?? null}
          limited={data.edition.limited ?? false}
          universe={data.edition.universe ?? null}
          universeAuto={data.edition.universeAuto ?? null}
          universes={(universesData?.universes ?? []).map((u) => u.name)}
          saving={rename.isPending || setSeries.isPending || setLimited.isPending || setUniverse.isPending}
          error={
            rename.isError ? `Rename failed: ${rename.error?.message}`
              : setSeries.isError ? `Could not change series: ${setSeries.error?.message}`
                : setUniverse.isError ? `Could not change universe: ${setUniverse.error?.message}`
                  : null
          }
          onSave={handleSave}
          onClose={() => setEditing(false)}
        >
          <EditionLinks
            collects={shelvedUnder}
            onSetCollects={(volumeId) => confirmCollects.mutateAsync({
              volumeId, name: null, startYear: null, siteUrl: null,
            })}
            onClearCollects={() => declineCollects.mutate()}
            onRecheckCollects={() => {
              // Whatever Comic Vine says is a question, and questions are asked on the
              // page - so the dialog gets out of the way of it.
              setEditing(false)
              recheckCollects.current = true
              void refetchCollects()
            }}
            parts={data.edition.comicvineId != null ? runParts?.parts ?? [] : null}
            onAddPart={(volumeId) => addPart.mutateAsync({ volumeId })}
            onRemovePart={(volumeId) => removePart.mutate(volumeId)}
            saving={confirmCollects.isPending || declineCollects.isPending || addPart.isPending || removePart.isPending}
            error={
              addPart.isError ? addPart.error?.message
                : removePart.isError ? removePart.error?.message
                  : confirmCollects.isError ? confirmCollects.error?.message
                    : null
            }
          />
        </EditionEditDialog>
      )}
      {confirmRemove && (
        <ConfirmDeleteDialog
          what={`edition "${data.edition.name}"`}
          fileCount={status ? (unfiltered?.books.length ?? null) : bookCount}
          deleting={remove.isPending}
          error={remove.isError ? `Remove failed: ${remove.error?.message}` : null}
          onConfirm={() => remove.mutate()}
          onClose={() => setConfirmRemove(false)}
        />
      )}

      {needsRename && (
        <div className="edition__cv-suggestion">
          <span>Comic Vine calls this <strong>{suggested}</strong></span>
          <button
            type="button"
            className="btn"
            // Withhold the click until we actually know whether this is a rename or a
            // merge - a stale "Rename to ..." label must never be clickable while that
            // answer is unknown, whether because the editions list is still loading or
            // because fetching it failed, since a merge moves files on disk.
            disabled={applyName.isPending || !editionsKnown}
            onClick={() => applyName.mutate()}
          >
            {collides ? `Merge into ${suggested}` : `Rename to ${suggested}`}
          </button>
        </div>
      )}
      {/* Questions about this edition's other volumes, asked only while there is one to
          answer: what it reprints, which is a different question from what it is, and
          where the rest of its run is filed. */}
      <CollectsBanner
        proposal={collects?.proposal ?? null}
        confirmed={collects?.confirmed ?? false}
        saving={confirmCollects.isPending || declineCollects.isPending}
        onConfirm={(proposal) => confirmCollects.mutate(proposal)}
        onDecline={() => declineCollects.mutate()}
      />
      <RunPartsBanner
        proposal={runParts?.proposal ?? null}
        saving={addPart.isPending || removePart.isPending}
        onConfirm={(part) => addPart.mutate(part)}
        onDecline={(volumeId) => removePart.mutate(volumeId)}
      />

      {!suggested && (
        <button type="button" className="btn btn-ghost" disabled={lookup.isPending} onClick={() => lookup.mutate()}>
          {lookup.isPending ? 'Checking…' : 'Check Comic Vine'}
        </button>
      )}

      {showCarousel && storyLine && <StoryLine line={storyLine} run />}
      {showCarousel ? (
        <EditionRun
          editionId={id!}
          editionName={data.edition.name}
          entries={entries}
          collectedIn={booksOfIssues(sections)}
          seriesName={data.edition.seriesName?.trim() || data.edition.cvName || data.edition.name}
          soon={soon}
          gettable={gettable.length}
          onGetAll={() => getAll.mutate()}
          getAllPending={getAll.isPending}
          onRefresh={showRun && canRefresh ? refreshRun : undefined}
          refreshing={volumeFetching}
          stale={volume?.stale}
          cvUrl={cvUrl}
        />
      ) : sections.length > 0 ? (
        <div className="story-groups">
          {sections.map((section) => (
            <StoryGroup key={section.key} section={section} action={section.kind === 'paperback' ? storyAction(section) : undefined}>
              {section.entries.map((entry) => storyEntry(section, entry))}
            </StoryGroup>
          ))}
          {/* Your comics Comic Vine does not list are in no story, and in no "not yet" either. */}
          {extraTiles.length > 0 && <div className="tile-grid">{extraTiles}</div>}
        </div>
      ) : (
      <>
      {/* The first look at a run's paperbacks takes a minute, and until it answers the grid
          is plain - which, unexplained, reads as "there are none". */}
      {stories?.checking && showRun && (
        <p className="story-groups__checking">Looking up the paperbacks that collect this run…</p>
      )}
      <div className="tile-grid">
        {showRun
          ? (
            <>
              {runIssues.map((issue) => (
                <VolumeIssueTile
                  key={issue.id}
                  issue={issue}
                  book={bookById.get(issue.bookId ?? -1)}
                  editionId={id!}
                  editionName={data.edition.name}
                  seriesName={seriesName}
                />
              ))}
              {extraTiles}
            </>
          )
          : data.books.map((b) => (
            <CoverTile
              key={b.id}
              to={`/edition/${id}?view=carousel&issue=book-${b.id}`}
              img={`/api/books/${b.id}/thumbnail`}
              title={tileLabel(b)}
              subtitle={b.number ? `#${b.number}` : ''}
              readState={b.readState}
              percent={b.percent}
            />
          ))}
      </div>
      </>
      )}

    </div>
  )
}
