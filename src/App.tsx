import { Routes, Route, Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useEffect, useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { FormEvent, ReactNode, RefObject } from 'react'
import Library from './pages/Library'
import Series from './pages/Series'
import SeriesAnnuals from './pages/SeriesAnnuals'
import Edition from './pages/Edition'
import Volume from './pages/Volume'
import BookRedirect from './pages/BookRedirect'
import Reader from './pages/Reader'
import Upload from './pages/Upload'
import BulkUpload from './pages/BulkUpload'
import SearchComics from './pages/SearchComics'
import Arcs from './pages/Arcs'
import Arc from './pages/Arc'
import Character from './pages/Character'
import Following from './pages/Following'
import ReadingLists from './pages/ReadingLists'
import ReadingList from './pages/ReadingList'
import LibrarySearch from './pages/LibrarySearch'
import Releases from './pages/Releases'
import SettingsLayout from './pages/settings/SettingsLayout'
import ComicVineSection from './pages/settings/ComicVineSection'
import DownloadsSection from './pages/settings/DownloadsSection'
import ReadingSection from './pages/settings/ReadingSection'
import HomeSection from './pages/settings/HomeSection'
import MissingMetadataSection from './pages/settings/MissingMetadataSection'
import DownloadBar from './components/DownloadBar'

/**
 * The two things you browse: what you have, and what just came out. They are peers rather
 * than a brand and a link, because they are the same kind of thing.
 *
 * A page that is neither - a book, an arc, the search - marks neither, rather than leaving
 * the library lit while you are somewhere else.
 */
function Tabs() {
  const { pathname } = useLocation()
  const tabs = [
    { to: '/', label: 'Library', active: pathname === '/' },
    { to: '/releases', label: 'Latest releases', active: pathname.startsWith('/releases') },
  ]
  return (
    <nav className="app-header__tabs">
      {tabs.map(({ to, label, active }) => (
        <Link
          key={to}
          to={to}
          className="app-header__tab"
          // Styling hangs off this too, so the mark a screen reader hears and the mark you
          // see can never disagree.
          aria-current={active ? 'page' : undefined}
        >
          {label}
        </Link>
      ))}
    </nav>
  )
}

/**
 * Searches the comics you own. It submits to a results page rather than answering in place:
 * there is no menu of suggestions and no history, because the results are shelves and a
 * shelf wants a page.
 *
 * This is not the search that looks outward at what could be downloaded; that one is the
 * Get comics link, and it is why that link no longer says Search.
 */
function LibrarySearchBox({ inputRef }: { inputRef?: RefObject<HTMLInputElement | null> }) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [params] = useSearchParams()
  // The results page has no box of its own, so this is the only place to refine a search.
  // Elsewhere there is no query to show.
  const searching = pathname === '/library/search' ? (params.get('q') ?? '') : ''
  const [text, setText] = useState(searching)
  const [shown, setShown] = useState(searching)
  // Follows the url as well as the keyboard: a link, back or a reload changes the query
  // without anyone typing in the box. Done while rendering rather than in an effect so the
  // box never paints the old query. That is all this guarantees: it keeps the box in step
  // with the url. Focus survives a search only within a layout. Layout and LibraryLayout are
  // different component types, so going between them (say /releases to /library/search)
  // remounts the whole header, dropping focus and any text typed but not submitted. Known
  // limitation; lifting Header above Routes would fix it but restructures every route.
  if (shown !== searching) {
    setShown(searching)
    setText(searching)
  }

  const onResults = pathname === '/library/search'

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const q = text.trim()
    if (q === '') {
      // On the results page an empty box means "clear this search": the page would
      // otherwise keep showing, and filtering by, a query the box no longer holds.
      if (onResults) navigate('/')
      // Anywhere else there is nothing to ask. Leaving you where you are beats a results
      // page that says only to type something in the box you have just pressed Enter in.
      return
    }
    navigate(`/library/search?q=${encodeURIComponent(q)}`)
  }

  const change = (value: string) => {
    setText(value)
    // The native clear button of a search input empties the text and fires no submit, so
    // the change is the only signal. Raw value, not trimmed: a lone space is mid-edit.
    if (value === '' && onResults) navigate('/')
  }

  return (
    <form role="search" className="app-header__search" onSubmit={submit}>
      <input
        ref={inputRef}
        type="search"
        className="app-header__search-input"
        aria-label="Search your library"
        placeholder="Search your library"
        value={text}
        onChange={(e) => change(e.target.value)}
      />
    </form>
  )
}

const SearchIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
)

const MenuIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M4 7h16M4 12h16M4 17h16" />
  </svg>
)

const CloseIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
)

// Remounts when you move between Layout and LibraryLayout; see LibrarySearchBox.
function Header() {
  const { pathname } = useLocation()
  const onResults = pathname === '/library/search'
  // A phone's header has room for the tabs and two buttons, not for the box and the three
  // links as well: the box opens over the tabs, the links drop down from a menu. These two
  // only matter below 760px; styles.css hides their buttons above it, where nothing is
  // folded away. The results page has no box of its own, so there the box arrives open.
  const [searchOpen, setSearchOpen] = useState(onResults)
  const [menuOpen, setMenuOpen] = useState(false)
  const [lastPath, setLastPath] = useState(pathname)
  if (lastPath !== pathname) {
    setLastPath(pathname)
    setSearchOpen(onResults)
    setMenuOpen(false)
  }
  const searchInput = useRef<HTMLInputElement>(null)
  const menuRoot = useRef<HTMLDivElement>(null)
  const menuId = useId()

  // The menu closes on a tap anywhere else, and on Escape.
  useEffect(() => {
    if (!menuOpen) return undefined
    const away = (e: PointerEvent) => { if (!menuRoot.current?.contains(e.target as Node)) setMenuOpen(false) }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false) }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', escape)
    }
  }, [menuOpen])

  const openSearch = () => {
    // Rendered before focusing, because the box is display: none until the header says
    // it is searching. Synchronously, because iOS raises the keyboard only for a focus
    // made inside the tap itself.
    flushSync(() => { setSearchOpen(true); setMenuOpen(false) })
    searchInput.current?.focus()
  }

  return (
    <header className={`app-header${searchOpen ? ' app-header--searching' : ''}`}>
      <div className="app-header__inner">
        <Tabs />
        {/* Neither a tab nor a utility link: it is not a place to browse, and it is a form
            rather than a destination. Its own group keeps the tabs peers and the right-hand
            side links. */}
        <LibrarySearchBox inputRef={searchInput} />
        <nav className="app-header__nav">
          {/* Downloads had its own link here, because the download bar - the only other way
              in - appears only once something is already downloading. The queue lives under
              Settings now, which is always one click away, so the link has nothing left to
              reach that this one does not. */}
          <Link to="/settings" className="app-header__link">Settings</Link>
          <Link to="/search" className="app-header__link">Get comics</Link>
          <Link to="/upload" className="app-header__upload">+ Upload</Link>
        </nav>
        {/* The phone's stand-ins for the box and the nav above. Links to the same places,
            in the same words, so the menu reads as the nav folded up rather than a second
            set of destinations. */}
        <div className="app-header__compact" ref={menuRoot}>
          <button type="button" className="app-header__icon app-header__search-open" aria-label="Open search" onClick={openSearch}>
            <SearchIcon />
          </button>
          <button type="button" className="app-header__icon app-header__search-close" aria-label="Close search" onClick={() => setSearchOpen(false)}>
            <CloseIcon />
          </button>
          <button
            type="button"
            className="app-header__icon app-header__menu-button"
            aria-label="Menu"
            aria-expanded={menuOpen}
            aria-controls={menuId}
            onClick={() => setMenuOpen((o) => !o)}
          >
            <MenuIcon />
          </button>
          {menuOpen && (
            // Each link shuts the menu itself, as well as the change of page doing it: a
            // link to the page you are already on changes nothing.
            <nav className="app-header__menu" id={menuId} aria-label="Menu">
              <Link to="/settings" className="app-header__menu-item" onClick={() => setMenuOpen(false)}>Settings</Link>
              <Link to="/search" className="app-header__menu-item" onClick={() => setMenuOpen(false)}>Get comics</Link>
              <Link to="/upload" className="app-header__menu-item app-header__menu-item--upload" onClick={() => setMenuOpen(false)}>+ Upload</Link>
            </nav>
          )}
        </div>
      </div>
    </header>
  )
}

function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <Header />
      <DownloadBar />
      <main className="page-container">{children}</main>
    </>
  )
}

/** The rail-and-content shell. The arc views share it so the sidebar stays put. */
function LibraryLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Header />
      <DownloadBar />
      <div className="library-shell">{children}</div>
    </>
  )
}

function ReaderLayout({ children }: { children: ReactNode }) {
  return <>{children}</>
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LibraryLayout><Library /></LibraryLayout>} />
      <Route path="/arcs" element={<LibraryLayout><Arcs /></LibraryLayout>} />
      <Route path="/arcs/:name" element={<LibraryLayout><Arc /></LibraryLayout>} />
      <Route path="/lists" element={<LibraryLayout><ReadingLists /></LibraryLayout>} />
      <Route path="/lists/:slug" element={<LibraryLayout><ReadingList /></LibraryLayout>} />
      <Route path="/following" element={<LibraryLayout><Following /></LibraryLayout>} />
      <Route path="/library/search" element={<LibraryLayout><LibrarySearch /></LibraryLayout>} />
      <Route path="/series/:name" element={<Layout><Series /></Layout>} />
      <Route path="/series/:name/annuals" element={<Layout><SeriesAnnuals /></Layout>} />
      <Route path="/edition/:id" element={<Layout><Edition /></Layout>} />
      {/* A run that arrived as several collections. Keyed by the Comic Vine volume,
          because that is the one thing all of its editions agree on. */}
      <Route path="/volume/:volumeId" element={<Layout><Volume /></Layout>} />
      {/* The comic's own page is gone; everything it said and did lives in the run. */}
      <Route path="/book/:id" element={<Layout><BookRedirect /></Layout>} />
      <Route path="/characters/:id" element={<Layout><Character /></Layout>} />
      <Route path="/read/:id" element={<ReaderLayout><Reader /></ReaderLayout>} />
      <Route path="/upload" element={<Layout><Upload /></Layout>} />
      <Route path="/upload/bulk" element={<Layout><BulkUpload /></Layout>} />
      <Route path="/search" element={<Layout><SearchComics /></Layout>} />
      <Route path="/releases" element={<Layout><Releases /></Layout>} />
      {/* The queue was a page of its own until it moved in beside the dial that governs
          it. Kept as a redirect: it was in the header for a long time, so it is bookmarked
          and typed from memory. */}
      <Route path="/downloads" element={<Navigate to="/settings/downloads" replace />} />
      {/* One pane at a time, chosen from the sidebar. Each section is its own url so the
          back button steps between them, and so /settings/metadata - which Bulk upload
          links to - still lands on the list. */}
      <Route path="/settings" element={<Layout><SettingsLayout /></Layout>}>
        <Route index element={<Navigate to="/settings/comic-vine" replace />} />
        <Route path="comic-vine" element={<ComicVineSection />} />
        <Route path="downloads" element={<DownloadsSection />} />
        <Route path="reading" element={<ReadingSection />} />
        <Route path="home" element={<HomeSection />} />
        <Route path="metadata" element={<MissingMetadataSection />} />
      </Route>
    </Routes>
  )
}
