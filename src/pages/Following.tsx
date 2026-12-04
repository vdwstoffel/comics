import type { ReactNode } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api'
import type { ApiFollow, ApiLibraryBook, ApiNextStory, ApiStoryLine, ApiUpcoming, FollowKind } from '../api'
import { groupByVolume, groupByArc, shelfHref } from '../lib/volumeGroups'
import type { VolumeGroup } from '../lib/volumeGroups'
import { followStatus } from '../lib/followStatus'
import type { FollowSoon } from '../lib/followStatus'
import { storyLineText } from '../lib/storyLine'
import { useUpcoming } from '../lib/useUpcoming'
import { sortFollows, bandOf, tabOf, comingSectionOf, monthOf, oldestMonth } from '../lib/followOrder'
import type { FollowSort, FollowTab } from '../lib/followOrder'
import { useFollowSort } from '../lib/useFollowSort'
import { useDocumentTitle } from '../lib/useDocumentTitle'
import { upcomingForEdition } from '../lib/upcomingForEdition'
import { writeOutShortDay } from '../lib/releaseWeek'
import { tileAnchor, useStoryLines } from '../lib/useStoryLines'
import LibraryRail from '../components/LibraryRail'
import VolumeGroupTile from '../components/VolumeGroupTile'
import ArcGroupTile from '../components/ArcGroupTile'
import FollowWaitingTile from '../components/FollowWaitingTile'
import FollowUpcomingTile from '../components/FollowUpcomingTile'
import FollowGapTile from '../components/FollowGapTile'
import StoryLine from '../components/StoryLine'
import FollowRow from '../components/FollowRow'

/**
 * The shelf's two tabs: what you can open or go and find now, and what you are waiting on.
 */
const TABS: ReadonlyArray<{ id: FollowTab; label: string }> = [
  { id: 'available', label: 'Available' },
  { id: 'coming', label: 'Coming soon' },
]

/**
 * The Coming soon tab's two headings. An empty one is left out entirely rather than
 * printed over nothing - "Next" above a blank strip reads as a page that failed.
 */
const COMING_SECTIONS = [
  { id: 'next-week', title: 'Next' },
  { id: 'later', title: 'Later' },
] as const

/**
 * The next release Wednesday: the first week the calendar holds.
 *
 * The server keeps the head of its window even when that week is empty and trims only the
 * tail, so the earliest week it serves is always the Wednesday after the one Latest
 * releases is showing. Read off the calendar rather than the browser's clock, so the
 * heading can never claim a week the tiles under it do not print.
 */
function nextReleaseWeek(upcoming: ApiUpcoming | undefined): string | undefined {
  const weeks = upcoming?.publishers.flatMap((p) => p.weeks.map((w) => w.week)) ?? []
  return weeks.length > 0 ? weeks.reduce((a, b) => (b < a ? b : a)) : undefined
}

/**
 * What the solicitation calendar knows about the issue after this follow's last.
 *
 * Only a run can be answered: the calendar is a list of volumes and issue numbers, and an
 * arc is neither - its next part could be solicited under any title in the line. Saying
 * "no further details" for one is not a shrug, it is the whole truth available.
 *
 * Every publisher's weeks together, as the volume page reads them: which publisher
 * solicited an issue is not something this line says, and DC's list is empty anyway.
 */
function soonFor(follow: ApiFollow, upcoming: ApiUpcoming | undefined): FollowSoon {
  // No data covers both "still loading" and "Marvel could not be read". Neither is being
  // told that nothing is coming, and only that may be repeated to a reader.
  if (!upcoming) return { state: 'pending' }
  if (!follow.edition) return { state: 'none' }

  // Sorted by week already, so the first row is the soonest - which is the only one a
  // single line has room for, and the only one "next" can mean.
  const weeks = upcoming.publishers.flatMap((p) => p.weeks)
  const [next] = upcomingForEdition(weeks, follow.edition)
  if (!next) return { state: 'none' }

  // The solicitation's own row, read back by the id it was matched on. upcomingForEdition
  // answers the matching rule and hands back only what that rule reads, because the
  // volume page shares it and wants no art there; the art is this page's business alone.
  const row = weeks.flatMap((w) => w.issues).find((i) => i.sourceId === next.sourceId)
  return {
    state: 'next',
    week: next.week,
    cover: row?.coverUrl ? { url: row.coverUrl, siteUrl: row.siteUrl } : undefined,
  }
}

/**
 * The unread comics this follow holds: its edition's, its arc's, or its reading list's.
 * A run's are those the shelf gives its edition, which takes in the annuals it has
 * claimed - they live in editions of their own, and the Unread shelf draws them with it.
 */
function booksFor(follow: ApiFollow, books: ApiLibraryBook[]): ApiLibraryBook[] {
  if (follow.kind === 'volume') return books.filter((b) => b.shelfEditionId === follow.refId)
  if (follow.kind === 'arc') return books.filter((b) => b.arcs.includes(follow.name))
  // In the order the list reads rather than the shelf's, so the cover is the next one up.
  const order = new Map((follow.list?.issueIds ?? []).map((id, i) => [id, i]))
  return books
    .filter((b) => b.comicvineId != null && order.has(b.comicvineId))
    .sort((a, b) => order.get(a.comicvineId!)! - order.get(b.comicvineId!)!)
}

/**
 * What a follow's row says beside its cover: the name, where it leads, one line of which
 * issue and which story, and the story of the comic on the cover.
 *
 * The issue is named by its number, as the tile names it: the summary under it is the
 * one thing the row adds, and it is there because it was asked for.
 *
 * A follow with no comic to show - an issue that is out and unposted - has no summary to
 * give. Its line is the sentence its blank carries in the grid; the row moves the words
 * beside the blank and leaves the blank holding only its Find.
 */
function rowFor(
  follow: ApiFollow,
  { volumeGroup, lead, story, next, soon }: {
    volumeGroup?: VolumeGroup
    lead?: ApiLibraryBook
    story?: ApiStoryLine | null
    next?: ApiNextStory | null
    soon: FollowSoon
  },
): { name: string; to?: string; meta: string | null; summary: string | null } {
  const to = volumeGroup ? shelfHref(volumeGroup)
    : follow.kind === 'arc' ? `/arcs/${encodeURIComponent(follow.name)}`
      : follow.kind === 'list' && follow.list ? `/lists/${encodeURIComponent(follow.list.slug)}`
        : follow.kind === 'volume' ? `/edition/${follow.refId}`
          : undefined
  if (!lead) {
    const meta = [followStatus(follow, soon), storyLineText(story, next)].filter(Boolean).join(' · ')
    return { name: follow.name, to, meta: meta || null, summary: null }
  }
  // A run's comic is that run's, so its number says enough. An arc or a list crosses
  // series, and the number alone would not say which one the next comic is in.
  const issue = volumeGroup
    ? (lead.number ? `#${lead.number}` : null)
    : `${lead.editionName}${lead.number ? ` #${lead.number}` : ''}`
  const meta = [issue, storyLineText(story)].filter(Boolean).join(' · ') || null
  return { name: volumeGroup?.shelfName ?? follow.name, to, meta, summary: lead.summary ?? null }
}

/** How the unfollow button names what it unfollows. */
const KIND_NAMES: Record<FollowKind, string> = { volume: 'run', arc: 'story arc', list: 'reading list' }

export default function Following() {
  useDocumentTitle('Following')
  const queryClient = useQueryClient()
  const follows = useQuery({ queryKey: ['follows'], queryFn: api.getFollows })
  // Every unread comic, whatever its universe: a followed run is drawn here wherever it
  // is shelved.
  const books = useQuery({
    queryKey: ['library-books', null, 'unread'],
    queryFn: () => api.getLibraryBooks({ readState: 'unread', universe: null }),
  })

  // Shares a query key with the Upcoming tab and with every volume's Coming soon list, so
  // a shelf full of follows reads the calendar once - and names the same dates it does.
  const upcoming = useUpcoming()
  const [sort, chooseSort] = useFollowSort()
  // Covers until the settings answer: the grid is what the page has always drawn, and a
  // flash of it is a smaller surprise than a flash of rows for somebody who never asked.
  const settings = useQuery({ queryKey: ['settings'], queryFn: api.getSettings })
  const rows = settings.data?.followingLayout === 'rows'

  const unfollow = useMutation({
    mutationFn: ({ kind, refId }: { kind: FollowKind; refId: number }) => api.unfollow(kind, refId),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ['follows'] }) },
  })

  const all = follows.data?.follows ?? []
  const unread = books.data?.books ?? []

  // The story a followed run is in: the comic its tile opens, or - with nothing of it on
  // the shelf - where you are in the run, which is where "3 not out yet" is the thing
  // worth knowing, or once that story is out and read, the next one announced. An arc or
  // a list is a story already.
  const storyAnchor = (follow: ApiFollow, group: VolumeGroup | undefined) => {
    if (follow.kind !== 'volume') return null
    return group ? tileAnchor(group) : String(follow.refId)
  }
  const runGroup = (follow: ApiFollow, held: ApiLibraryBook[]) =>
    follow.kind === 'volume' ? groupByVolume(held)[0] : undefined
  // Not until the unread comics are in: before then every run would ask as a bare edition.
  const stories = useStoryLines(books.data
    ? all.map((follow) => storyAnchor(follow, runGroup(follow, booksFor(follow, unread))))
    : [])

  // What the shelf has worked out about each follow: the tile to draw, and the two facts
  // the running order is decided on. Both are browser-side - the server lists follows
  // alphabetically and knows neither your unread shelf nor Marvel's calendar - so the
  // order is settled here, with that alphabetical list left to break ties inside each band.
  const shelf = sortFollows(all.map((follow) => {
    const held = booksFor(follow, unread)
    // The shelf draws the arc you follow, not whichever arc a tie-in happens to
    // list first: groupByArc credits a book to every arc it carries.
    const arcGroup = follow.kind === 'arc'
      ? groupByArc(held).arcs.find((a) => a.name === follow.name)
      : undefined
    const volumeGroup = runGroup(follow, held)
    const anchor = storyAnchor(follow, volumeGroup) ?? ''
    const story = stories.lines[anchor]
    // A list crosses series the way an arc does, so it is drawn as one: the deck of what
    // you hold, opening the list rather than a comic.
    const listGroup = follow.kind === 'list' && follow.list && held.length > 0
      ? { name: follow.name, books: held, seriesCount: new Set(held.map((b) => b.editionId)).size }
      : undefined
    const tile = volumeGroup
      ? <VolumeGroupTile group={volumeGroup} showCount={false} story={story} coverOpens="page" />
      : arcGroup
        ? <ArcGroupTile group={arcGroup} showCount={false} />
        : listGroup
          ? <ArcGroupTile group={listGroup} showCount={false} to={`/lists/${encodeURIComponent(follow.list!.slug)}`} />
          : null
    // Dated by the oldest comic the tile holds - the one on its cover - or by the issue that
    // is out when there is no tile. Only read when Available is sorted by cover date.
    const coverDate = tile ? oldestMonth(held.map((b) => b.date)) : monthOf(follow.want?.coverDate)
    const soon = soonFor(follow, upcoming.data)
    return {
      follow, tile, hasTile: tile != null, soon, coverDate,
      // A tile with a cover carries its own; a blank one has it hung beneath, with the
      // next story for when this one is done.
      story: volumeGroup ? undefined : story,
      nextStory: volumeGroup ? undefined : stories.next[anchor],
      row: rowFor(follow, {
        volumeGroup, lead: (volumeGroup ?? arcGroup ?? listGroup)?.books[0], story, next: stories.next[anchor], soon,
      }),
    }
  }), sort)

  type ShelfItem = (typeof shelf)[number]

  // Held-or-waiting is only decidable once the unread books have arrived. Before that
  // every follow would look empty, and the waiting tile would state - falsely - that
  // nothing is there to read.
  const ready = follows.data != null && books.data != null
  const available = shelf.filter((item) => tabOf(item) === 'available')
  const coming = shelf.filter((item) => tabOf(item) === 'coming')
  const nextWeek = nextReleaseWeek(upcoming.data)

  // The tab lives in the url, so a reload or a back press keeps you where you were. With
  // none asked for, the shelf opens on Available - unless there is nothing there and
  // something to wait for, when an empty first tab would hide the only follows you have.
  const [params, setParams] = useSearchParams()
  const asked = params.get('tab')
  const tab: FollowTab = asked === 'available' || asked === 'coming'
    ? asked
    : available.length === 0 && coming.length > 0 ? 'coming' : 'available'
  const chooseTab = (id: FollowTab) => setParams((prev) => {
    // Written through the previous params rather than over them, and always written: the
    // fallback above would otherwise bounce an explicit Available back to Coming soon.
    const next = new URLSearchParams(prev)
    next.set('tab', id)
    return next
  }, { replace: true })

  // The tile is reused untouched; everything this page adds hangs off a wrapper, so the
  // library's own shelf never learns that following exists.
  const coverOf = (item: ShelfItem): ReactNode => {
    const { follow, tile, soon } = item
    if (tile) return tile
    // Dated art is drawn for a dated follow and nowhere else. The band decides rather than
    // `soon` alone, because a follow can carry a solicitation its tile never shows - a
    // dormant run is sorted and captioned on what you have not read, not on what Marvel
    // announced - and a cover with a date on it is that date, stated.
    const dated = bandOf(item) === 'coming' && soon.state === 'next' ? soon : undefined
    if (dated?.cover) {
      return (
        <FollowUpcomingTile
          name={follow.name}
          date={writeOutShortDay(dated.week)}
          coverUrl={dated.cover.url}
          siteUrl={dated.cover.siteUrl}
        />
      )
    }
    // An issue that is published and unmatched is the one thing on this page a reader can
    // act on, so it is the one blank that carries a control. Every other blank is waiting
    // on somebody else and has nothing to offer.
    return follow.state === 'wanted'
      ? <FollowGapTile follow={follow} soon={soon} />
      : <FollowWaitingTile follow={follow} soon={soon} />
  }

  const unfollowButton = (follow: ApiFollow) => (
    <button
      type="button"
      className="follow-item__unfollow"
      aria-label={`Unfollow ${follow.name} (${KIND_NAMES[follow.kind]})`}
      onClick={() => unfollow.mutate({ kind: follow.kind, refId: follow.refId })}
    >
      Unfollow
    </button>
  )

  const keyOf = (follow: ApiFollow) => `${follow.kind}:${follow.refId}`

  const drawItem = (item: ShelfItem) => (
    <div className="follow-item" key={keyOf(item.follow)}>
      {/* A status line only ever appears on a tile with no cover, where it IS the tile.
          Beside a cover it was an extra line that only some follows carried, and one that
          wrapped set the height of every tile in its row - paid for by a sentence the
          cover had already answered. */}
      {coverOf(item)}
      <StoryLine line={item.story} next={item.nextStory} />
      {unfollowButton(item.follow)}
    </div>
  )

  const drawRow = (item: ShelfItem) => (
    <FollowRow key={keyOf(item.follow)} cover={coverOf(item)} {...item.row}>
      {unfollowButton(item.follow)}
    </FollowRow>
  )

  const band = (key: string, title: string | null, items: ShelfItem[], asRows = false): ReactNode => (
    <section className="follow-band" key={key}>
      {title && <h2 className="shelf-heading">{title}</h2>}
      {asRows
        ? <div className="follow-rows">{items.map(drawRow)}</div>
        : <div className="tile-grid">{items.map(drawItem)}</div>}
    </section>
  )

  return (
    <>
      <LibraryRail />
      <main className="library-content">
        <div className="following-header">
          <h1 className="page-title">Following</h1>
          {/* Only on Available: it is the one list the sort moves. Coming soon is in date
              order already, and its undated tail has nothing to sort on. */}
          {tab === 'available' && (
            <label className="following-sort">
              Sort
              <select value={sort} onChange={(e) => chooseSort(e.target.value as FollowSort)}>
                <option value="name">Name</option>
                <option value="date">Cover date</option>
                <option value="read">Last read</option>
              </select>
            </label>
          )}
        </div>
        {(follows.isLoading || books.isLoading) && <p>Loading…</p>}
        {follows.error && <p>Failed to load what you follow.</p>}
        {books.error && <p>Failed to load your unread comics.</p>}
        {ready && all.length === 0 && (
          <p>Not following anything yet. Open a run, a story arc or a reading list and press Follow.</p>
        )}
        {ready && all.length > 0 && (
          <>
            <div className="tabs" role="tablist" aria-label="Following view">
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
            {/* The tab names its list, so Available carries no heading of its own. */}
            {tab === 'available' && (available.length > 0
              ? band('available', null, available, rows)
              : <p className="arc-detail__meta">Nothing you follow has an issue out right now.</p>)}
            {tab === 'coming' && (coming.length > 0
              ? COMING_SECTIONS.map(({ id, title }) => {
                const items = coming.filter((item) => comingSectionOf(item, nextWeek) === id)
                return items.length > 0 ? band(id, title, items) : null
              })
              : <p className="arc-detail__meta">Everything you follow has an issue out.</p>)}
          </>
        )}
      </main>
    </>
  )
}
