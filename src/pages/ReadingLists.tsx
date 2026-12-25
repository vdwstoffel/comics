import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api } from '../api'
import type { ApiReadingListSummary } from '../api'
import LibraryRail from '../components/LibraryRail'
import { useBackOrigin } from '../lib/backOrigin'
import { usePublisher } from '../lib/usePublisher'
import { useHomeUniverse } from '../lib/useHomeUniverse'
import { useDocumentTitle } from '../lib/useDocumentTitle'

const issues = (n: number) => `${n} issue${n === 1 ? '' : 's'}`

/**
 * How big a commitment it is: Core, and Full beside it when there are tie-ins to add. A
 * best-of is chosen a story at a time, so it says how many stories, and their issues.
 */
function sizeOf({ size, stories }: ApiReadingListSummary): string {
  if (stories) return `${stories.total} stories · ${issues(size.core)}`
  return size.full > size.core ? `${issues(size.core)} · ${size.full} with tie-ins` : issues(size.core)
}

/**
 * Where you are. What you have of it is the list page's to say - the shelf is for choosing.
 * A best-of counts the stories you have finished, since each is read on its own.
 */
function progressOf({ read, total, stories }: ApiReadingListSummary): string {
  if (read === 0) return 'Not started'
  if (stories) return stories.read === stories.total ? 'Finished' : `${stories.read} of ${stories.total} stories read`
  return read === total ? 'Finished' : `${read} of ${total} read`
}

const universeOf = (list: ApiReadingListSummary) => list.universe ?? 'Other'

/** The tabs in the order Releases gives them - Marvel, then DC - then Star Wars, and anyone else after. */
const TAB_ORDER = ['Marvel', 'DC Comics', 'Star Wars']

const rank = (name: string) => (TAB_ORDER.includes(name) ? TAB_ORDER.indexOf(name) : TAB_ORDER.length)

function universesOf(lists: ApiReadingListSummary[]): string[] {
  return [...new Set(lists.map(universeOf))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}

/** The tab every character's best stories sit under, after the universes'. */
const BEST_OF_TAB = 'Best of'

/** The best-ofs in the order the universe tabs go - Spider-Man before Batman - then by name. */
const byUniverse = (lists: ApiReadingListSummary[]) =>
  [...lists].sort((a, b) => rank(universeOf(a)) - rank(universeOf(b)) || a.name.localeCompare(b.name))

/** The year a story starts, from "2012–2016"; a list without one goes last. */
const startYear = ({ years }: ApiReadingListSummary) => Number(/\d{4}/.exec(years ?? '')?.[0] ?? 9999)

/** The shelf's groups, in the order it reads: what you are in, what is new, what is done. */
const STAGES = ['Reading', 'Not started', 'Finished'] as const

/**
 * Which group a list is in. A best-of is finished when every story is - its issue count
 * would call it unfinished for a story you never meant to read.
 */
function stageOf({ read, total, stories }: ApiReadingListSummary): number {
  if (read === 0) return 1
  const done = stories ? stories.read === stories.total : read === total
  return done ? 2 : 0
}

/**
 * A universe's shelf: the stories you are in the middle of first, then the rest in the order
 * they came out - with the ones you have finished last, as the least likely to be picked next.
 */
function shelve(lists: ApiReadingListSummary[]): ApiReadingListSummary[] {
  return [...lists].sort((a, b) => stageOf(a) - stageOf(b) || startYear(a) - startYear(b))
}

/** One list's row: what it is, how big it is, and where you are in it. */
function ListRow({ list, back }: { list: ApiReadingListSummary; back: ReturnType<typeof useBackOrigin> }) {
  // A finished list is greyed out, so the ones still to read are what the eye finds.
  const finished = stageOf(list) === 2
  return (
    <li className={`list-shelf__item${finished ? ' list-shelf__item--finished' : ''}`}>
      <h2 className="list-shelf__name">
        <Link className="list-shelf__link" to={`/lists/${encodeURIComponent(list.slug)}`} state={back}>
          {list.name}
        </Link>
      </h2>
      <p className="list-shelf__meta">{[list.years, sizeOf(list)].filter(Boolean).join(' · ')}</p>
      {list.description && <p className="list-shelf__deck">{list.description}</p>}
      <div className="list-shelf__progress">
        <span>{progressOf(list)}</span>
        {list.next && (
          <Link className="btn list-shelf__continue" to={`/read/${list.next.bookId}`}>
            Continue · {list.next.label}
          </Link>
        )}
      </div>
    </li>
  )
}

/**
 * Every reading list, one row each and a tab per universe: what it is, how big it is, and
 * where you are in it, so a list can be chosen - or picked back up - without opening it. No
 * cover - the first issue's cover says little about a story across thirty series.
 *
 * A tab's lists are grouped under Reading, Not started and Finished, each group a panel of
 * its own under a heading, the finished ones greyed out, so what is left to read stands
 * apart from what is done. A tab whose lists all fall in one group needs no heading.
 *
 * A character's best stories - "Best of Spider-Man", "Best of Batman" - have a Best of tab
 * of their own after the universes', so they are not lost among the lists: they are not
 * one story read in order, and are chosen a story at a time.
 */
export default function ReadingLists() {
  useDocumentTitle('Reading Lists')
  const { data, isLoading, error } = useQuery({ queryKey: ['reading-lists'], queryFn: api.getReadingLists })
  const back = useBackOrigin()
  const lists = data?.lists ?? []
  const readingLists = lists.filter((list) => list.stories == null)
  const bestOf = lists.filter((list) => list.stories != null)
  const names = [...universesOf(readingLists), ...(bestOf.length > 0 ? [BEST_OF_TAB] : [])]
  // Opens on the library's home universe, when that one has lists.
  const { current, select } = usePublisher(names, useHomeUniverse().universe)
  const shelf = current === BEST_OF_TAB
    ? byUniverse(bestOf)
    : shelve(readingLists.filter((list) => universeOf(list) === current))
  const groups = STAGES
    .map((title, stage) => ({ title, lists: shelf.filter((list) => stageOf(list) === stage) }))
    .filter((group) => group.lists.length > 0)

  return (
    <>
      <LibraryRail />
      <main className="library-content">
        <h1 className="page-title">Reading Lists</h1>
        {isLoading && <p>Loading…</p>}
        {error && <p>Failed to load reading lists.</p>}
        {data && lists.length === 0 && <p className="arc-empty">No reading lists yet.</p>}
        {/* One universe needs no choosing between. */}
        {names.length > 1 && (
          <div className="tabs" role="tablist" aria-label="Universe">
            {names.map((name) => (
              <button
                key={name}
                type="button"
                role="tab"
                aria-selected={name === current}
                className={name === current ? 'tab tab--on' : 'tab'}
                onClick={() => select(name)}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        {groups.map((group) => (
          <section key={group.title} className="list-group">
            {groups.length > 1 && (
              <header className="list-group__head">
                <h2 className="list-group__title">{group.title}</h2>
                <span className="list-group__count">{group.lists.length}</span>
              </header>
            )}
            <ul className="list-shelf" aria-label={group.title}>
              {group.lists.map((list) => <ListRow key={list.id} list={list} back={back} />)}
            </ul>
          </section>
        ))}
      </main>
    </>
  )
}
