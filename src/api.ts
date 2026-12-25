export interface ApiEdition {
  id: number
  name: string
  seriesName?: string | null
  folder?: string
  publisher?: string | null
  summary?: string | null
  comicvineId?: number | null
  createdAt?: string
  bookCount?: number
  cvName?: string | null
  cvStartYear?: number | null
  /** The Comic Vine volume this edition reprints, where `comicvineId` is the one it is. */
  collectsVolumeId?: number | null
  collectsCvName?: string | null
  collectsCvStartYear?: number | null
  collectsCvSiteUrl?: string | null
  /** A limited series rather than a run of its series. Derived, correctable by hand. */
  limited?: boolean
  /** The universe the run is shelved in - Star Wars, though Comic Vine says Marvel. */
  universe?: string | null
  /** The universe picked by hand. Null means it is worked out from the name and publisher. */
  universePick?: string | null
  /** The universe the name and publisher give it, whatever was picked. */
  universeAuto?: string | null
  /** Other Comic Vine volumes holding issues of this run - Mortal Thor inside Thor (2025). */
  cvParts?: Array<{ volumeId: number; name: string | null; startYear: number | null; siteUrl: string | null }>
}

export interface ApiBook {
  id: number
  editionId: number
  filePath?: string
  title: string | null
  number: string | null
  pageCount: number
  fileSize?: number
  writer?: string | null
  penciller?: string | null
  summary?: string | null
  date?: string | null
  comicvineId?: number | null
  comicinfoSynced: boolean
  addedAt?: string
  readState?: 'unread' | 'reading' | 'read'
  percent?: number
  year?: number | null
  /** Comic Vine's publisher for the volume. Served on every book; part of its subline. */
  publisher?: string | null
  coverUrl?: string | null
  cvSiteUrl?: string | null
}

/** One volume's worth of editions: three trade lines of one run are one of these. */
export interface ApiShelf {
  key: string
  /** The volume route target. Null when the shelf is one edition, which links to itself. */
  volumeId: number | null
  name: string
  editions: ApiEdition[]
  bookCount: number
  /** The year the volume began. What a series orders its shelves by. */
  startYear: number | null
  siteUrl: string | null
  /** True when an edition here holds the volume's own issues rather than collections. */
  holdsIssues: boolean
  /** A limited series rather than a run of its series. */
  limited: boolean
}

export interface ApiSeries {
  name: string
  bookCount: number
  editions: ApiEdition[]
  shelves: ApiShelf[]
}

export interface ApiCredit {
  name: string
  role: string
}

export interface ApiTag {
  kind: string
  value: string
  /** Comic Vine id, present on character tags matched from an issue's credits. */
  extId?: number
}

/** One piece of a Comic Vine profile. The server parses the HTML away before it gets here. */
export type ProfileBlock =
  | { kind: 'heading'; level: 2 | 3 | 4; text: string }
  | { kind: 'para'; text: string }
  | { kind: 'list'; items: string[] }

export interface ApiCharacter {
  id?: number
  name?: string
  realName?: string
  aliases: string[]
  deck?: string
  publisher?: string
  firstAppearance?: string
  appearanceCount?: number
  imageUrl?: string
  siteUrl?: string
  profile: ProfileBlock[]
}

export interface QueueEntry {
  id: number
  position: number
  /** `blocked` is waiting on a person: the site asked for a browser, not a program. */
  state: 'queued' | 'running' | 'done' | 'failed' | 'blocked'
  url: string
  edition?: string
  cvIssueId?: number
  label?: string
  /** The post the link came off. What a blocked row offers you to open. */
  postUrl?: string
  attempts: number
  fileName?: string
  bookId?: number
  /** The download was comics to review, waiting in this collection. */
  collectionId?: number
  error?: string
  queuedAt: string
  startedAt?: string
  finishedAt?: string
}

/** Comics that arrived together - a zip, or every part of a post - waiting for review. */
export interface ReviewCollection {
  id: number
  label: string
  /** Comics left in it. */
  fileCount: number
  /** Downloads queued into it: one for a single zip, several for a post split into parts. */
  parts: number
  /** Parts still queued or downloading. Ready for review at zero. */
  waiting: number
  failed: number
  /** Parts stopped at a bot check, waiting in Needs you. */
  blocked: number
  createdAt: string
}

/** One download a post offers, under the heading the post gives it. */
export interface PostPart {
  heading: string
  size?: string
  url: string
}

/** What a pasted link, or an indexed post, would download. */
export interface PostDownloads {
  /** Present when the link was a post: kept so a blocked part can offer the page. */
  postUrl?: string
  title: string | null
  size?: string
  parts: PostPart[]
  /** What an indexed post is. A `bundle` is a run of issues, even when it is one zip. */
  kind?: ReleaseKind
}

/** The answer an upload gives when what it sent was comics to review, not one comic. */
export interface StagedCollection {
  id: number
  label: string
  fileCount: number
}

export interface ActiveDownload {
  id: number
  label?: string
  fileName: string | null
  received: number
  total: number
  startedAt: string
  /** Every byte is in; it is being unpacked or filed. */
  storing?: boolean
}

export interface DownloadsView {
  active: ActiveDownload[]
  queue: QueueEntry[]
  history: QueueEntry[]
  blocked: QueueEntry[]
  /** Collections the downloads became, waiting to be checked and filed. */
  review: ReviewCollection[]
}

export interface ApiSettings {
  downloadConcurrency: number
  comicVineApiKey: string
  /** Whether the reader reads without a scrubber and page counter at the bottom. */
  hidePageBar: boolean
  /** How Following draws its Available tab: a grid of covers, or one follow a line with
   *  the story of the comic on its cover beside it. */
  followingLayout: 'covers' | 'rows'
  /** The universe the library opens on. Null: the one with the most runs. */
  defaultUniverse: string | null
  /** The words and phrases that shelve a run under Star Wars. */
  starWarsTitles: string[]
}

/** Bytes on the server: the whole disk, then the library's share of it by kind. */
export interface ApiStorage {
  total: number
  free: number
  comics: number
  covers: number
  database: number
  temp: number
  /** Collections unpacked and waiting for review. */
  review?: number
}

export interface ApiVolumeIssue {
  id: number
  number?: string
  name?: string | null
  coverDate?: string
  siteUrl?: string
  owned: boolean
  bookId?: number
  /** The one scraped row that is this issue, when there is exactly one. Present only on
   *  issues you do not own; null when nothing matched or several things did. */
  match?: { indexId: number; title: string } | null
  /** Present only on an issue filed under another of the run's volumes: that volume's
   *  name, which is what its release posts - and so a search for it - go by. */
  volumeName?: string
  /** One of the run's annuals, read in where it came out from a volume of its own. */
  annual?: boolean
  /** Where a copy of this annual is filed - its own annual edition, never the run's. */
  editionName?: string
}

/** Why a comic turned up in a search. Mirrors server/models/books.ts: src/ imports nothing
 *  from server/, so the shape is declared again here and the two must stay identical. */
export type MatchReason = 'name' | 'number' | 'run' | { role: string; name: string }

/** A comic as the library shelf receives it: the book plus the volume, series and arcs
 *  holding it, which is what lets the shelf group three ways without a request per group. */
export interface ApiLibraryBook extends ApiBook {
  editionId: number
  editionName: string
  /** The shelf this comic is on: three paperback lines of one run share one. */
  shelfKey: string
  shelfName: string
  /** The volume route for that shelf, or null when its edition stands alone. */
  shelfVolumeId: number | null
  /** The edition a shelf that stands alone opens on: an annual's is its run's. */
  shelfEditionId: number
  /** Null for a volume nobody has given a series to; the shelf falls back to its name. */
  seriesName: string | null
  /** Empty for the many comics tagged with no arc at all. */
  arcs: string[]
  /** Present only on a search result: the narrowest thing that matched. */
  matched?: MatchReason
}

export interface ApiEditionExtra {
  bookId: number
  number?: string | null
  title?: string | null
}

/** One issue of a volume, as the bulk screen needs it: owned anywhere, and where. */
export interface ApiBulkVolumeIssue {
  id: number
  number?: string
  name?: string
  coverDate?: string
  siteUrl?: string
  /** Whether the library holds it ANYWHERE - decided by Comic Vine id, never by number. */
  owned: boolean
  bookId?: number
  /** Which edition that copy is filed under, which is what tells a stray from a run. */
  ownedIn?: { editionId: number; editionName: string }
}

export interface ApiVolumeIssues {
  volumeId: number
  volume: { name: string | null; startYear: number | null } | null
  /** The library's existing edition for this volume, or null when it has none. */
  edition: { id: number; name: string } | null
  /** The name a batch of this volume should file into. Never empty. */
  editionName: string
  issues: ApiBulkVolumeIssue[]
  fetchedAt?: string | null
  /** True when Comic Vine could not be reached and this list is what we already held. */
  stale?: boolean
  /** True when Comic Vine could not be reached and we held nothing at all. */
  unavailable?: boolean
}

/** One issue of the run as a paperback holds it. Mirrors server/routes/stories.ts. */
export interface ApiStoryIssue {
  id: number
  /** "A story", "B-E stories", "material": set when the book holds only some of it. */
  part: string | null
}

/** A paperback that collects issues of a run, as Penguin Random House - or, for one it no
 *  longer lists, Comic Vine - has it. */
export interface ApiStoryGroup {
  /** 'prh:<work id>' or 'cv:<issue id>'. */
  key: string
  /** Its volume number in the run's line of paperbacks; null (or absent) for a one-off. */
  vol?: number | null
  title: string
  /** `YYYY-MM-DD`; in the future for a book still to come out. */
  onSale: string | null
  blurb: string
  /** The book's page on Penguin Random House, or on Comic Vine. */
  url: string
  coverUrl: string | null
  /** The title without the run's name its line repeats - "Vol. 3: Resolute". */
  short?: string
  /** The run's issues in it. */
  issues: ApiStoryIssue[]
  /** How many of the run's issues it collects that Comic Vine does not list yet. */
  toCome?: number
  /** A crossover's own book, which prints other series too: all of it, in reading order. */
  readingOrder?: ApiArcIssue[]
}

/** Which story a comic is in, as a shelf tile says it. Mirrors server/services/storyLine.ts. */
export interface ApiStoryLine {
  /** The book's title without the run's name: "Vol. 3: Resolute". */
  title: string
  read: number
  total: number
  /** How many of the story's issues Comic Vine does not list yet. */
  toCome: number
}

/** The next story of a run, announced but not out. Mirrors server/services/storyLine.ts. */
export interface ApiNextStory {
  title: string
  /** When its paperback is on sale. */
  onSale: string | null
}

export interface ApiEditionStories {
  /** A look for the run's paperbacks is under way; ask again for what it finds. */
  checking: boolean
  checkedAt: string | null
  groups: ApiStoryGroup[]
}

export interface ApiEditionIssues {
  volumeId: number | null
  issues: ApiVolumeIssue[]
  extras: ApiEditionExtra[]
  owned: number
  total: number
  /** The annuals you have. They live in editions of their own, so the page's books do
   *  not hold them, and a tile needs its comic. */
  annualBooks?: Array<ApiBook & { editionName: string | null }>
  unavailable?: boolean
  /** When this run was last read from Comic Vine. */
  fetchedAt?: string
  /** True when Comic Vine could not be reached and this list is what we already held. */
  stale?: boolean
  /** Comic Vine's own page for this volume. Null when the edition has no volume, or when
   *  Comic Vine could not be asked for the link. */
  siteUrl?: string | null
}

export interface ApiStoryArcSummary {
  name: string
  owned: number
}

export interface ApiArcIssue {
  id: number
  /** The story title, which Comic Vine records for only a fraction of issues. */
  name?: string
  siteUrl?: string
  /** Series and number — what the tile is labelled with. Absent if the lookup failed. */
  volumeName?: string
  /** Comic Vine's id for that volume, which is what decides where a download of it lands. */
  volumeId?: number
  number?: string
  coverDate?: string
  storeDate?: string
  owned: boolean
  /** Only for an issue you do not own; null when no single scraped row can be it. */
  match?: { indexId: number; title: string } | null
  /** Present only when owned — the issue in your library. */
  bookId?: number
  /** Only for an issue you own — one you do not have has no read state. */
  readState?: 'unread' | 'reading' | 'read'
  percent?: number
}

export interface ApiStoryArc {
  id?: number
  name?: string
  deck?: string
  publisher?: string
  imageUrl?: string
  siteUrl?: string
  issues: ApiArcIssue[]
}

/** Where one issue falls in one arc it carries - the "Part 2 of 6" under the Read button. */
export interface ApiBookArc {
  name: string
  /** Absent when the tag never got an id, which is what makes the arc unlookupable. */
  arcId?: number
  /**
   * 1-based place in the run. Absent when Comic Vine could not be reached, when the book
   * has no Comic Vine id to be found by, or when the arc does not list this issue back -
   * a tie-in can carry the tag without appearing in the run.
   */
  position?: number
  /** How many issues the arc holds. A running arc gains them, so this grows. */
  total?: number
  siteUrl?: string
}
export interface BookArcsResponse { arcs: ApiBookArc[] }

/** Core is the story; Full is the story with its tie-ins. */
export type ListLength = 'core' | 'full'

/** A reading list's row on the shelf. */
export interface ApiReadingListSummary {
  id: number
  slug: string
  name: string
  universe: string | null
  years: string | null
  /** What the story is, so the shelf can say without opening the list. */
  description: string | null
  cover: string | null
  /** How many issues each length holds. Full is Core's size on a list with no tie-ins. */
  size: { core: number; full: number }
  /** The length you follow it in - Core when you do not. The counts below are in it. */
  length: ListLength
  total: number
  read: number
  /** A character's best stories, counted by the story - finished is every issue read. Null for a list. */
  stories: { total: number; read: number } | null
  /** The comic to open next - once you have started, and only when it is one you have. */
  next: { bookId: number; label: string } | null
}

/** One entry in a reading list: an arc issue's fields, plus whether it is a tie-in. */
export interface ApiListIssue extends ApiArcIssue {
  /** Read in Full only. */
  extra: boolean
}

/** A stretch of a phase the guide names on its own. A phase the guide does not split is
 *  one section with no name. */
export interface ApiListSection {
  name: string | null
  note: string | null
  issues: ApiListIssue[]
}

export interface ApiListPhase {
  name: string
  note: string | null
  /** A best-of's story only: its teaser, like the back of the book. */
  teaser: string | null
  /** A best-of's story only: Comic Vine's cover for its first issue. */
  cover: string | null
  /** A best-of's story only: what Follow stores it under. Null for a list's phase. */
  storyId: number | null
  sections: ApiListSection[]
}

export interface ReadingListsResponse { lists: ApiReadingListSummary[] }

/** A ranking a best-of's stories were picked from. */
export interface ApiBestOfSource { name: string; url: string }

/**
 * A whole list, every tie-in marked, which is how the page draws it whatever the length.
 * `length` is the one you follow it in, Core when you do not. `next` is where you are in
 * each length, by Comic Vine id, worked out by the server with
 * the rule a follow uses so the two never disagree; null once you have read it all.
 */
export interface ReadingListResponse {
  list: {
    id: number
    slug: string
    name: string
    universe: string | null
    years: string | null
    description: string | null
    cover: string | null
    /** Set on a character's best stories: each phase is then a story of its own. */
    bestOf: { sources: ApiBestOfSource[] } | null
  }
  length: ListLength
  hasExtras: boolean
  next: { core: number | null; full: number | null }
  phases: ApiListPhase[]
}

/** Where one issue falls in a reading list holding it - the "47 of 92" on its page. */
export interface ApiBookReadingList {
  slug: string
  name: string
  /** Absent for a tie-in while the list reads in Core. */
  position?: number
  total: number
  tieIn?: true
}

export interface ApiReleaseIssue {
  id: number
  number?: string
  name?: string
  /** Comic Vine's publisher for the volume — always one of the two the tab shows. */
  publisher: string
  volumeId: number
  volumeName?: string
  /** Runs ahead of the on-sale date by about two months — the Find link's year seed. */
  coverDate?: string
  /** The day the issue went on sale, which is the day being shown. */
  storeDate?: string
  coverUrl?: string
  siteUrl?: string
  owned: boolean
  /** Present only when owned — the issue in your library. */
  bookId?: number
  /** Only for an issue you do not own; null when no single scraped row can be it. */
  match?: { indexId: number; title: string } | null
}

export interface ApiReleases {
  day: string
  fetchedAt: string | null
  stale?: boolean
  unavailable?: boolean
  publishers: Array<{ name: string; issues: ApiReleaseIssue[] }>
}

export type RunKind = 'ongoing' | 'limited'

/** One currently-published series, as Wikipedia lists it. */
export interface ApiRunningSeries {
  title: string
  kind: RunKind
  /** The issue range as printed: "#1–", "#1–5", "#957–1102". */
  issues: string | null
  pubYear: number | null
  /** An announced final issue. Filled on few rows, and worth knowing before you start. */
  endsOn: string | null
}

export interface ApiRunning {
  /** Publishers whose page could not be read; their `series` is empty. */
  failed?: string[]
  publishers: Array<{ name: string; sourceUrl: string; series: ApiRunningSeries[] }>
}

/** One solicited issue. `headline` is Marvel's own text, and is what the tile shows. */
export interface ApiUpcomingIssue {
  sourceId: string
  headline: string
  /** Derived for ordering only — never displayed. */
  seriesName: string
  /** Derived for ordering only, and null for a one-shot. Never displayed. */
  number: string | null
  releaseDate: string
  coverUrl: string | null
  siteUrl: string
  creators: string | null
}

export interface ApiUpcomingWeek {
  /** The Wednesday, `YYYY-MM-DD`. */
  week: string
  issues: ApiUpcomingIssue[]
}

export interface ApiUpcoming {
  publishers: Array<{
    name: string
    weeks: ApiUpcomingWeek[]
    /** No forward-looking source exists for this publisher. Not the same as empty. */
    unsupported?: boolean
    /** We have a source and could not read it. */
    unavailable?: boolean
  }>
  /** Weeks served from an older copy because the fetch failed. */
  staleWeeks?: string[]
}

export interface ApiProgress {
  bookId: number
  lastPage: number
  completed: boolean
  updatedAt: string | null
}

export interface CvSearchResult {
  id: number
  name?: string
  issueNumber?: string
  publisher?: string
  year?: string
  thumbnail?: string
  cover?: string
}

export type ReadState = 'unread' | 'reading' | 'read'

/**
 * What a shelf can be filtered by, which is a shorter list than the states a book can be
 * in. 'reading' is a property of one comic — the progress bar on its tile — not a shelf of
 * its own: an issue you are partway through is still an issue you have to read, so it
 * stays under Unread until it is finished.
 */
export type FilterState = 'unread' | 'read'

export type FollowState = 'wanted' | 'supplied' | 'dormant' | 'caught-up'

export type FollowKind = 'volume' | 'arc' | 'list' | 'story'

export interface ApiFollow {
  kind: FollowKind
  /** The edition id for a volume; Comic Vine's arc id for an arc; the file's id for a list;
   *  the first issue's Comic Vine id for a story of a best-of. */
  refId: number
  name: string
  state: FollowState
  /** When you last finished a comic this follow holds - read to the end or marked read -
   *  as an ISO timestamp. Opening one is not finishing it. Null when nothing in it is
   *  finished. */
  lastReadAt?: string | null
  /** Only on a `wanted` follow: the issue it is after, and what Find needs to look for
   *  it - Comic Vine's volume name, which for an arc follow is the tie-in's own run
   *  rather than the crossover the follow is named after. */
  want?: {
    id: number
    number: string | null
    name: string | null
    seriesName: string | null
    coverDate: string | null
  }
  /** Only on a `wanted` follow: whether that issue is already in the download queue. */
  queued?: boolean
  /** Only on a volume follow: every name its run answers to, for matching the solicitation
   *  calendar. `cvStartYear` is what tells a relaunch from the run before it, and
   *  `lastHeldNumber` what overrules it when the calendar dates the volume differently. */
  edition?: {
    name: string
    seriesName: string | null
    cvName: string | null
    cvStartYear: number | null
    lastHeldNumber?: number | null
  }
  /** Only on a reading-list follow: where its page is, and its comics in reading order -
   *  in the length it is read in - for finding them among your unread ones. A story of a
   *  best-of carries the same: the best-of's page, and the story's own comics. */
  list?: { slug: string; issueIds: number[] }
}

/** What POST /api/follows returns: the stored row, not the computed state. Callers refetch with
 *  getFollows() rather than reading state from this response, so the shelf always reflects the
 *  server's live computation. */
export interface ApiFollowRef {
  kind: FollowKind
  refId: number
  name: string
  createdAt: string
}

export interface ReadStateFacet {
  name: FilterState
  count: number
}

export interface UniverseFacet {
  name: string
  count: number
}

export interface EditionsListResponse { editions: ApiEdition[] }
export interface VolumeShelfResponse { shelf: ApiShelf; books: ApiBook[] }

/** The Comic Vine volume an edition reprints, proposed or confirmed. */
export interface ApiCollectsProposal {
  volumeId: number
  name: string | null
  startYear: number | null
  siteUrl: string | null
}

/** Another Comic Vine volume holding a stretch of this run, and which stretch. */
export interface ApiRunPart {
  volumeId: number
  name: string | null
  startYear: number | null
  siteUrl: string | null
  first: string | null
  last: string | null
}

export interface RunPartsResponse {
  /** The volumes you said belong to this run. */
  parts: ApiRunPart[]
  /** What Comic Vine's note on the run suggests, until it is answered. */
  proposal: ApiRunPart | null
  checkedAt: string | null
}

export interface CollectsResponse {
  proposal: ApiCollectsProposal | null
  confirmed: boolean
  /** When Comic Vine was last asked. Non-null means it will not be asked again. */
  checkedAt: string | null
}
export interface SeriesListResponse { series: ApiSeries[] }
export interface SeriesResponse { series: ApiSeries }
export interface EditionDetailResponse { edition: ApiEdition; books: ApiBook[] }
/** `editionName` is the run this comic belongs to, which the book itself holds only as an id. */
export interface BookResponse {
  book: ApiBook
  editionName?: string | null
  /** The volume shelf this comic belongs to, or null when its edition stands alone. */
  shelfVolumeId?: number | null
  progress: ApiProgress
  credits?: ApiCredit[]
  tags?: ApiTag[]
  /** Every reading list holding this issue. Only GET /api/books/:id sends it. */
  readingLists?: ApiBookReadingList[]
  /** What an apply actually moved, so a Refresh can say what changed. Absent elsewhere. */
  changed?: string[]
  /**
   * False when only the link was bound because Comic Vine could not be read - a hand-typed
   * id during an outage. The response is a 200 and the book comes back unchanged otherwise,
   * so this is the only thing that tells that apart from an apply that worked.
   */
  metadataApplied?: boolean
}
export interface ProgressResponse { progress: ApiProgress }
export interface CvSearchResponse { results: CvSearchResult[] }
/** `verified` is false when the character was resolved by name search rather than by id. */
/** Which Comic Vine character a chip names. `verified` false is a guess made by name. */
export interface CharacterRef { id: number; verified: boolean }
/**
 * A character's page. `name` is what your comics call them, there even when `character`
 * is null because Comic Vine could not be read - `unavailable` then says why.
 */
export interface CharacterPage { character: ApiCharacter | null; name: string | null; unavailable?: string }
/** A character credited in your comics, as the library search lists them. */
export interface CharacterHit { id: number; name: string; comics: number }
export interface ArcsListResponse { arcs: ApiStoryArcSummary[] }
/**
 * `ordered` is true when the run is the one you arranged, not the one dates computed.
 * `stale` is a forced read Comic Vine would not answer, served from what we already held.
 */
export interface ArcResponse {
  arc: ApiStoryArc
  /** Comic Vine's id for this arc, which is what a follow is stored under. */
  arcId?: number | null
  ordered?: boolean
  stale?: boolean
}
/**
 * A comic whose metadata is incomplete; mirrors the server's MetadataFollowup.
 *
 * `missing` is what the BOOK lacks and is what put it on the list. The `manual` fields
 * are context about a hand-typed id - including `cvMissing`, what the Comic Vine RESPONSE
 * lacked at the last read, which is a different question and decides nothing.
 */
/** The server reading Comic Vine again, on its own, for the comics on the follow-up list. */
export interface CatchupStatus {
  /** Comics it will read, now or once the pause ends. */
  due: number
  perHour: number
  /** While Comic Vine is being left alone after refusing, when it is asked again. */
  pausedUntil: string | null
  reason: string | null
}

export interface ApiMetadataFollowup {
  bookId: number
  title: string | null
  fileName: string
  bookCvId: number | null
  cvSiteUrl: string | null
  addedAt: string
  missing: string[]
  manual: boolean
  typedIssueId: number | null
  checkedAt: string | null
  cvMissing: string[]
}
export interface EditionResponse { edition: ApiEdition }
export interface MoveBookEditionResponse { book: ApiBook; edition: ApiEdition }
export interface DeleteBookResponse { deleted: true; editionId: number; editionRemoved: boolean }
export interface DeleteEditionResponse { deleted: true; books: number }
export interface DeleteSeriesResponse { deleted: true; editions: number; books: number }
export interface UniversesResponse { universes: UniverseFacet[] }
export interface ReadStatesResponse { readStates: ReadStateFacet[] }

export interface ComicIndexResult {
  id: number
  title: string
  url: string
  category: string
  number: string | null
  year: number | null
  importedAt?: string
}

export interface ComicIndexCategory {
  name: string
  count: number
}

export interface ComicIndexSearchResponse { results: ComicIndexResult[]; total: number }

export type ReleaseKind = 'issue' | 'miniseries' | 'bundle' | 'collection' | 'other'

export interface IssueRun {
  key: string
  label: string
  yearFrom: number
  yearTo: number
  first: number
  last: number
  total: number
}

export interface ComicIndexGroup {
  key: string
  name: string
  total: number
  kinds: Record<ReleaseKind, number>
  runs: IssueRun[]
}

/**
 * One Comic Vine volume a series heading could mean. Offered rather than resolved — a
 * scraped heading cannot be matched to a volume reliably, so the list is shown as Comic
 * Vine ranked it and the reader picks.
 */
export interface CvVolumeMatch {
  id: number
  name?: string
  startYear?: number
  publisher?: string
  issueCount?: number
  deck?: string
  thumbnail?: string
  siteUrl?: string
  /** A paperback, hardcover or reprint of earlier issues rather than a run. Absent on a run. */
  reprint?: boolean
}

export interface CvVolumesResponse {
  volumes: CvVolumeMatch[]
  fetchedAt: string | null
  /** True when Comic Vine could not be reached and this list is what we already held. */
  stale: boolean
}

export interface ComicIndexGroupsResponse {
  groups: ComicIndexGroup[]
  totalGroups: number
  totalResults: number
}

export interface ScrapeStatus {
  running: boolean
  mode: 'quick' | 'full' | null
  /** Started by the Wednesday and Thursday check rather than by a press of the button. */
  scheduled: boolean
  page: number
  totalPages: number
  inserted: number
  updated: number
  unchanged: number
  failedPages: number
  error: string | null
  startedAt: string | null
  finishedAt: string | null
  /** When the next automatic check is due. Only the status read carries it. */
  nextScheduledAt?: string | null
}

export interface StartScrapeResponse { started: boolean; status: ScrapeStatus }
export interface ComicIndexCategoriesResponse { categories: ComicIndexCategory[]; indexed: number }

export interface ComicIndexQuery {
  q: string
  category?: string
  yearFrom?: number
  yearTo?: number
  limit?: number
  offset?: number
}

function indexParams(
  o: ComicIndexQuery & { series?: string; kind?: ReleaseKind; run?: string },
): URLSearchParams {
  const params = new URLSearchParams({
    q: o.q, limit: String(o.limit ?? 50), offset: String(o.offset ?? 0),
  })
  if (o.category) params.set('category', o.category)
  if (o.yearFrom !== undefined) params.set('yearFrom', String(o.yearFrom))
  if (o.yearTo !== undefined) params.set('yearTo', String(o.yearTo))
  if (o.series) params.set('series', o.series)
  if (o.kind) params.set('kind', o.kind)
  if (o.run) params.set('run', o.run)
  return params
}

/**
 * The three routes that fill a gap all answer the same way and all now take the same
 * optional body: which scraped row the user picked, when Find's dialog let them pick one.
 * A press of Get sends no body at all, exactly as it always did.
 */
export interface QueuedResponse { queued: boolean; entry?: QueueEntry }

function pickedRowPost(indexId?: number): RequestInit {
  return indexId == null
    ? { method: 'POST' }
    : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ indexId }),
    }
}

async function json<T>(url: string, opts?: RequestInit): Promise<T> {
  const res = await fetch(url, opts)
  if (!res.ok) {
    // The server explains its own refusals - "Comic Vine did not accept that key" is the
    // whole point of the settings save, and a bare status throws that explanation away.
    // A body that is not json, or carries no `error`, falls back to the status, which is
    // what every caller received before.
    let message = `${res.status}`
    // The machine-readable half of a refusal, where the route sends one. A status cannot
    // stand in for it: the gap-filling routes answer 409 both for "already queued" - which
    // means the download you asked for is happening - and for "that row is gone", which
    // means it is not. A caller that cannot tell them apart has to string-match the prose.
    let reason: string | undefined
    try {
      const body = (await res.json()) as { error?: unknown; reason?: unknown }
      if (typeof body?.error === 'string' && body.error) message = body.error
      if (typeof body?.reason === 'string' && body.reason) reason = body.reason
    } catch { /* not json; the status stands */ }
    throw Object.assign(new Error(message), { status: res.status, reason })
  }
  return res.json() as Promise<T>
}

export const api = {
  getEditions: (universe?: string) => {
    const url = universe ? `/api/editions?universe=${encodeURIComponent(universe)}` : '/api/editions'
    return json<EditionsListResponse>(url)
  },
  getUniverses: () => json<UniversesResponse>('/api/universes'),
  getReadStates: () => json<ReadStatesResponse>('/api/read-states'),
  getSeries: ({ universe, readState }: { universe?: string; readState?: FilterState } = {}) => {
    const params = new URLSearchParams()
    if (universe) params.set('universe', universe)
    if (readState) params.set('readState', readState)
    const query = params.toString()
    return json<SeriesListResponse>(`/api/series${query ? `?${query}` : ''}`)
  },
  getSeriesByName: (name: string, readState?: FilterState) => {
    const query = readState ? `?readState=${readState}` : ''
    return json<SeriesResponse>(`/api/series/${encodeURIComponent(name)}${query}`)
  },
  setEditionLimited: (id: string | number, limited: boolean) =>
    json<EditionResponse>(`/api/editions/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ limited }),
    }),
  /** Null hands the run back to the name-and-publisher rule. */
  setEditionUniverse: (id: string | number, universe: string | null) =>
    json<EditionResponse>(`/api/editions/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ universe }),
    }),
  setEditionSeries: (id: string | number, seriesName: string) =>
    json<EditionResponse>(`/api/editions/${id}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ seriesName }),
    }),
  /** What this edition reprints: the stored answer, or a proposal worked out once. */
  getCollects: (id: string | number, recheck = false) =>
    json<CollectsResponse>(`/api/editions/${id}/collects${recheck ? '?recheck=1' : ''}`),
  confirmCollects: (id: string | number, proposal: ApiCollectsProposal) =>
    json<EditionResponse>(`/api/editions/${id}/collects`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(proposal),
    }),
  declineCollects: (id: string | number) =>
    json<EditionResponse>(`/api/editions/${id}/collects`, { method: 'DELETE' }),

  /** The run's other volumes: the ones you said belong to it, and one Comic Vine suggests. */
  getRunParts: (id: string | number, recheck = false) =>
    json<RunPartsResponse>(`/api/editions/${id}/parts${recheck ? '?recheck=1' : ''}`),
  /** Yes, by confirming a suggestion or from a volume id typed by hand. */
  addRunPart: (id: string | number, part: { volumeId: number; name?: string | null; startYear?: number | null; siteUrl?: string | null }) =>
    json<EditionResponse>(`/api/editions/${id}/parts`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(part),
    }),
  /** No - to a suggestion, or taking a yes back. Either way it is not suggested again. */
  removeRunPart: (id: string | number, volumeId: number) =>
    json<EditionResponse>(`/api/editions/${id}/parts/${volumeId}`, { method: 'DELETE' }),

  /** One volume's shelf: every comic of it you own, across every collection of it. */
  getVolumeShelf: (volumeId: string | number, readState?: FilterState) => {
    const query = readState ? `?readState=${readState}` : ''
    return json<VolumeShelfResponse>(`/api/volumes/${volumeId}${query}`)
  },
  getEditionDetail: (id: string | number, readState?: FilterState) => {
    const query = readState ? `?readState=${readState}` : ''
    return json<EditionDetailResponse>(`/api/editions/${id}${query}`)
  },
  getBook: (id: string | number) => json<BookResponse>(`/api/books/${id}`),
  /** Its own call, not part of getBook: a cold arc cache costs a Comic Vine read, and the
   *  issue page must never wait on that. */
  getBookArcs: (id: string | number) => json<BookArcsResponse>(`/api/books/${id}/arcs`),
  putProgress: (id: string | number, body: { lastPage: number; completed: boolean }) =>
    json<ProgressResponse>(`/api/books/${id}/progress`, {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }),
  /** Every comic in an edition read, or unread - its own comics, not the annuals drawn in it. */
  putEditionProgress: (id: string | number, completed: boolean) =>
    json<{ marked: number }>(`/api/editions/${id}/progress`, {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ completed }),
    }),
  getArcs: () => json<ArcsListResponse>('/api/arcs'),
  /** `refresh` bypasses the server's day cache — see the Refresh button on an arc page. */
  getArc: (name: string, refresh = false) =>
    json<ArcResponse>(`/api/arcs/${encodeURIComponent(name)}${refresh ? '?refresh=1' : ''}`),

  /** The WHOLE run in the order it now reads - see the route for why it is not a move. */
  saveArcOrder: (name: string, issueIds: number[]) =>
    json<{ ordered: boolean }>(`/api/arcs/${encodeURIComponent(name)}/order`, {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ issueIds }),
    }),

  /** Forget the arrangement and go back to the order dates compute. */
  resetArcOrder: (name: string) =>
    json<{ ordered: boolean }>(`/api/arcs/${encodeURIComponent(name)}/order`, { method: 'DELETE' }),

  /** `refresh` bypasses the server's day cache — see the Refresh button on This week. */
  getReleases: (refresh = false) =>
    json<ApiReleases>(`/api/releases${refresh ? '?refresh=1' : ''}`),

  getRunning: () => json<ApiRunning>('/api/releases/running'),

  getUpcoming: () => json<ApiUpcoming>('/api/releases/upcoming'),

  downloadRelease: (cvIssueId: number, indexId?: number) =>
    json<QueuedResponse>(`/api/releases/issues/${cvIssueId}/download`, pickedRowPost(indexId)),

  /** A gap in a story arc. Where it lands is the server's decision: an arc spans volumes,
   *  so there is no one edition the press can name. */
  downloadArcIssue: (cvIssueId: number, indexId?: number) =>
    json<QueuedResponse>(`/api/arcs/issues/${cvIssueId}/download`, pickedRowPost(indexId)),

  getReadingLists: () => json<ReadingListsResponse>('/api/lists'),
  getReadingList: (slug: string) => json<ReadingListResponse>(`/api/lists/${encodeURIComponent(slug)}`),
  /** A gap in a reading list. Where it lands is the server's decision, as for an arc. */
  downloadListIssue: (cvIssueId: number, indexId?: number) =>
    json<QueuedResponse>(`/api/lists/issues/${cvIssueId}/download`, pickedRowPost(indexId)),
  resolveCharacter: (bookId: string | number, name: string) =>
    json<CharacterRef>(`/api/books/${bookId}/character?name=${encodeURIComponent(name)}`),
  getCharacterPage: (id: number) => json<CharacterPage>(`/api/characters/${id}`),
  searchCharacters: (q: string) =>
    json<{ characters: CharacterHit[] }>(`/api/characters?q=${encodeURIComponent(q)}`),
  /** The comics in the library a character is credited in. */
  characterBooks: (id: number) => json<{ books: ApiLibraryBook[] }>(`/api/books?character=${id}`),
  cvSearch: (q: string, type: string) =>
    json<CvSearchResponse>(`/api/comicvine/search?q=${encodeURIComponent(q)}&type=${type}`),
  /** `manual` is for the hand-typed id input alone; Refresh and search-and-pick leave it off. */
  applyIssue: (id: string | number, issueId: number, manual?: boolean) =>
    json<BookResponse>(`/api/books/${id}/comicvine`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(manual ? { issueId, manual: true } : { issueId }),
    }),
  metadataFollowups: () => json<{ followups: ApiMetadataFollowup[]; catchup?: CatchupStatus }>('/api/metadata-followups'),
  /** Takes the note down. The comic, its metadata and its file are untouched. */
  dismissFollowup: (bookId: number) =>
    json<{ dismissed: true }>(`/api/metadata-followups/${bookId}`, { method: 'DELETE' }),
  renameEdition: (id: string | number, name: string, seriesName?: string) =>
    json<EditionResponse>(`/api/editions/${id}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(seriesName === undefined ? { name } : { name, seriesName }),
    }),
  resolveDownload: (url: string) =>
    json<{ fileName: string | null; size: number }>('/api/downloads/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    }),

  getSettings: () => json<ApiSettings>('/api/settings'),

  updateSettings: (body: Partial<Omit<ApiSettings, 'starWarsTitles'>> & { starWarsTitles?: string[] | null }) =>
    json<ApiSettings>('/api/settings', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }),

  getStorage: () => json<ApiStorage>('/api/storage'),

  getDownloads: () => json<DownloadsView>('/api/downloads'),
  queueDownload: (body: { url: string; edition?: string; issueId?: number; label?: string; manual?: boolean; postUrl?: string }) =>
    json<{ queued: boolean }>('/api/downloads', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }),
  cancelDownload: (id: number) => json<{ cancelled: boolean }>(`/api/downloads/queue/${id}`, { method: 'DELETE' }),
  retryDownload: (id: number) => json<{ retried: boolean }>(`/api/downloads/queue/${id}/retry`, { method: 'POST' }),
  moveDownload: (id: number, index: number) =>
    json<{ moved: boolean }>(`/api/downloads/queue/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ index }),
    }),
  dismissBlocked: (id: number) =>
    json<{ dismissed: boolean }>(`/api/downloads/blocked/${id}`, { method: 'DELETE' }),
  clearDownloadHistory: () => json<{ cleared: boolean }>('/api/downloads/history', { method: 'DELETE' }),

  getLibraryBooks: ({ readState, universe }: { readState: FilterState; universe?: string | null }) => {
    const params = new URLSearchParams({ readState })
    if (universe) params.set('universe', universe)
    return json<{ books: ApiLibraryBook[] }>(`/api/books?${params}`)
  },

  /** Its own call rather than a looser getLibraryBooks: that one requires a read state,
   *  and a search starts with none. */
  searchLibrary: ({ q, readState, universe }: { q: string; readState?: FilterState; universe?: string | null }) => {
    const params = new URLSearchParams({ q })
    if (readState) params.set('readState', readState)
    if (universe) params.set('universe', universe)
    return json<{ books: ApiLibraryBook[] }>(`/api/books?${params}`)
  },

  getEditionIssues: (id: string | number, refresh = false) =>
    json<ApiEditionIssues>(`/api/editions/${id}/issues${refresh ? '?refresh=1' : ''}`),

  /** The run's stories. `refresh` looks the paperbacks up again rather than in a week. */
  getEditionStories: (id: string | number, refresh = false) =>
    json<ApiEditionStories>(`/api/editions/${id}/stories${refresh ? '?refresh=1' : ''}`),

  /** Download the one scraped release that is this missing issue, into this edition. */
  downloadMissingIssue: (editionId: string | number, cvIssueId: number, indexId?: number) =>
    json<QueuedResponse>(`/api/editions/${editionId}/issues/${cvIssueId}/download`, pickedRowPost(indexId)),

  /** Every gap in this volume the index can fill, in one press. Answers with how many it
   *  is about to queue; the rows themselves arrive over the following minutes. `issueIds`
   *  asks it of those issues only - one story's. */
  downloadAllMissing: (editionId: string | number, issueIds?: number[]) =>
    json<{ queued: number }>(`/api/editions/${editionId}/issues/download-all`, issueIds
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ issueIds }) }
      : { method: 'POST' }),

  /** The story each shelf tile is in, for a whole shelf at once. Each anchor is
   *  `<edition id>:<Comic Vine issue id>`, or a bare edition id for where you are in it -
   *  which is told the run's next story as well. */
  getStoryLines: (anchors: string[]) =>
    json<{ lines: Record<string, ApiStoryLine | null>; next?: Record<string, ApiNextStory | null> }>(
      `/api/story-lines?at=${anchors.map(encodeURIComponent).join(',')}`),

  issueVolume: (issueId: number | string) =>
    json<{ volume: { id: number; name: string | null; startYear: number | null; publisher: string | null; editionName: string | null } | null }>(
      `/api/comicvine/issues/${issueId}/volume`,
    ),

  /**
   * A Comic Vine volume's issue list, each marked owned or not, keyed by the VOLUME.
   *
   * `getEditionIssues` answers the same question but needs an edition already bound to
   * the volume; a bulk add starts from a volume the library may never have heard of.
   * `editionName` is what a batch of it should file into - an existing edition's own
   * name where there is one, so a run cannot end up split across two.
   */
  getVolumeIssues: (volumeId: number | string) =>
    json<ApiVolumeIssues>(`/api/comicvine/volumes/${volumeId}/issues`),

  checkComicVineVolume: (id: string | number) =>
    json<{ matched: boolean; edition?: ApiEdition }>(`/api/editions/${id}/comicvine-volume`, { method: 'POST' }),
  moveBookEdition: (id: string | number, name: string) =>
    json<MoveBookEditionResponse>(`/api/books/${id}/edition`, {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }),
    }),
  deleteBook: (id: string | number) =>
    json<DeleteBookResponse>(`/api/books/${id}`, { method: 'DELETE' }),
  deleteEdition: (id: string | number) =>
    json<DeleteEditionResponse>(`/api/editions/${id}`, { method: 'DELETE' }),
  deleteSeries: (name: string) =>
    json<DeleteSeriesResponse>(`/api/series/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  /** Bare, the search answers with one entry per series. */
  groupComicIndex: (opts: ComicIndexQuery) =>
    json<ComicIndexGroupsResponse>(`/api/comic-index/search?${indexParams(opts)}`),

  /** Named a series, it answers with that group's rows. */
  searchComicIndex: (opts: ComicIndexQuery & { series?: string; kind?: ReleaseKind; run?: string }) =>
    json<ComicIndexSearchResponse>(`/api/comic-index/search?${indexParams(opts)}`),
  /** The link behind a post's "DOWNLOAD NOW" button; 404 when it only lists mirrors. */
  getComicIndexDownloadLink: (id: number) =>
    json<{ url: string }>(`/api/comic-index/${id}/download-link`),
  /** Every main-server download an indexed post offers, each under its heading. */
  getComicIndexDownloads: (id: number) =>
    json<PostDownloads>(`/api/comic-index/${id}/downloads`),

  /** What a pasted link would download: a post's parts, or the one file a link names. */
  readLink: (url: string) =>
    json<PostDownloads>('/api/collections/link', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }),
    }),
  /** Queue the chosen parts, all into one new collection. */
  downloadParts: (body: { label?: string; postUrl?: string; parts: PostPart[] }) =>
    json<{ collection: { id: number; label: string; parts: number } }>('/api/collections/download', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }),
  getCollection: (id: number) => json<{
    id: number; label: string; files: string[]
    /** Parts still on their way, and parts stopped at a bot check. */
    parts: number; waiting: number; blocked: number
  }>(`/api/collections/${id}`),
  discardCollection: (id: number) => json<{ discarded: true }>(`/api/collections/${id}`, { method: 'DELETE' }),

  getComicIndexCategories: () => json<ComicIndexCategoriesResponse>('/api/comic-index/categories'),
  getScrapeStatus: () => json<ScrapeStatus>('/api/comic-index/scrape'),
  /** Which Comic Vine volumes a series heading could mean. Cached server-side for a day. */
  getComicVineVolumes: (series: string) =>
    json<CvVolumesResponse>(`/api/comicvine/volumes?series=${encodeURIComponent(series)}`),
  startScrape: (mode: 'quick' | 'full') =>
    json<StartScrapeResponse>('/api/comic-index/scrape', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode }),
    }),

  getFollows: () => json<{ follows: ApiFollow[] }>('/api/follows'),

  /** A volume is followed by its edition, which is where its downloads land. */
  followVolume: (editionId: number) =>
    json<{ follow: ApiFollowRef }>('/api/follows', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'volume', editionId }),
    }),

  /** An arc is followed by the name its page is reached under; the server resolves the id. */
  followArc: (name: string) =>
    json<{ follow: ApiFollowRef }>('/api/follows', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'arc', name }),
    }),

  /**
   * A reading list is followed by the id its file declares, in a length. Following one
   * you already follow, in the other length, is how you switch.
   */
  followList: (listId: number, length: ListLength = 'core') =>
    json<{ follow: ApiFollowRef }>('/api/follows', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'list', listId, length }),
    }),

  /** A story of a best-of, which is followed on its own - never the whole best-of. */
  followStory: (storyId: number) =>
    json<{ follow: ApiFollowRef }>('/api/follows', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'story', storyId }),
    }),

  unfollow: (kind: FollowKind, refId: number) =>
    json<{ unfollowed: boolean }>(`/api/follows/${kind}/${refId}`, { method: 'DELETE' }),
}
