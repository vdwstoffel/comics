import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../api'
import { continueReading } from '../lib/continueReading'
import { soonFor, booksFor, nextReleaseWeek } from '../lib/followShelf'
import { sortFollows, comingSectionOf } from '../lib/followOrder'
import { writeOutShortDay } from '../lib/releaseWeek'
import { groupByVolume, groupByArc } from '../lib/volumeGroups'
import { tileAnchor, useStoryLines } from '../lib/useStoryLines'
import { useUpcoming } from '../lib/useUpcoming'
import { useDocumentTitle } from '../lib/useDocumentTitle'
import VolumeGroupTile from '../components/VolumeGroupTile'
import ArcGroupTile from '../components/ArcGroupTile'
import ContinueListTile from '../components/ContinueListTile'
import FollowGapTile from '../components/FollowGapTile'
import FollowUpcomingTile from '../components/FollowUpcomingTile'
import FollowWaitingTile from '../components/FollowWaitingTile'

/**
 * Where the app opens. You open it to read, so it leads with what you follow that is out,
 * each cover opening that comic's page in its run - the reader is one press further, from
 * there; what is coming next Wednesday sits underneath, because it is worth a glance and
 * nothing more until it is out.
 *
 * Both halves are Following's, read for a different purpose: its Available tab ordered by
 * what you were just in, and the Next part of its Coming soon tab. Following is where you
 * check on and unfollow things, so those controls stay there.
 */
export default function Home() {
  // The page the app starts on, so the tab says only the app's name.
  useDocumentTitle()

  // Every unread comic, whatever its universe: the same query Following draws from, so
  // the two pages share one fetch.
  const books = useQuery({
    queryKey: ['library-books', null, 'unread'],
    queryFn: () => api.getLibraryBooks({ readState: 'unread', universe: null }),
  })
  const follows = useQuery({ queryKey: ['follows'], queryFn: api.getFollows })
  const upcoming = useUpcoming()

  const unread = books.data?.books ?? []
  // Held-or-waiting is only decidable once the unread comics are in, as on Following.
  const ready = books.data != null && follows.data != null
  const all = follows.data?.follows ?? []
  const items = ready ? continueReading(all, unread) : []
  // A run's tile, as Following draws it: the shelf's group of the comics it holds.
  const runOf = (held: typeof unread) => groupByVolume(held)[0]
  const stories = useStoryLines(items.map(({ follow, held }) => (
    follow.kind === 'volume' && held.length > 0 ? tileAnchor(runOf(held)) : null
  )))

  // What Following files under Next on its Coming soon tab: the follows out on the next
  // release Wednesday. A follow with something to read is up in Continue reading already,
  // and the weeks after are Following's to list - a glance here, the whole tab there.
  const nextWeek = nextReleaseWeek(upcoming.data)
  const coming = !ready ? [] : sortFollows(all.map((follow) => ({
    follow,
    hasTile: booksFor(follow, unread).length > 0,
    soon: soonFor(follow, upcoming.data),
  }))).filter((item) => comingSectionOf(item, nextWeek) === 'next-week')

  const failed = books.error || follows.error

  const tileFor = ({ follow, held }: (typeof items)[number]) => {
    if (held.length === 0) return <FollowGapTile follow={follow} soon={soonFor(follow, upcoming.data)} />
    if (follow.kind === 'volume') {
      const group = runOf(held)
      return <VolumeGroupTile group={group} showCount={false} story={stories.lines[tileAnchor(group) ?? '']} coverOpens="page" />
    }
    if (follow.kind === 'list' && follow.list) {
      return <ContinueListTile name={follow.name} slug={follow.list.slug} books={held} />
    }
    // An arc opens its page, as everywhere: only that page knows the running order,
    // parts you do not have included.
    const arc = groupByArc(held).arcs.find((a) => a.name === follow.name)
    return arc ? <ArcGroupTile group={arc} showCount={false} /> : null
  }

  return (
    <div className="home">
      <h1 className="page-title">Continue reading</h1>
      {!ready && !failed && <p>Loading…</p>}
      {failed && <p>Failed to load what you are reading.</p>}
      {ready && items.length === 0 && (
        <p className="arc-detail__meta">
          {all.length === 0
            ? <>Not following anything yet. Open a run, a story arc or a reading list in the <Link to="/library">Library</Link> and press Follow.</>
            : <>Nothing you follow has an issue out right now.</>}
        </p>
      )}
      {items.length > 0 && (
        <div className="tile-grid">
          {items.map((item) => (
            <div className="follow-item" key={`${item.follow.kind}:${item.follow.refId}`}>{tileFor(item)}</div>
          ))}
        </div>
      )}

      {/* Left out entirely when nothing you follow is out next week: a heading over a blank
          strip reads as a page that failed. */}
      {coming.length > 0 && (
        <section className="home__section">
          <div className="home__section-head">
            <h2 className="shelf-heading">Coming Wednesday</h2>
            <Link className="home__more" to="/following?tab=coming">Following →</Link>
          </div>
          <div className="tile-grid">
            {coming.map(({ follow, soon }) => (
              <div className="follow-item" key={`${follow.kind}:${follow.refId}`}>
                {soon.state === 'next' && soon.cover
                  ? (
                    <FollowUpcomingTile
                      name={follow.name}
                      date={writeOutShortDay(soon.week)}
                      coverUrl={soon.cover.url}
                      siteUrl={soon.cover.siteUrl}
                    />
                  )
                  : <FollowWaitingTile follow={follow} soon={soon} />}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
