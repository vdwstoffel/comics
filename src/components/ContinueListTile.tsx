import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { deckDepth } from '../lib/deckDepth'
import { useBackOrigin } from '../lib/backOrigin'
import TileProgress from './TileProgress'
import type { ApiLibraryBook } from '../api'

interface ContinueListTileProps {
  name: string
  slug: string
  /** The list's comics on your shelf, unread, in the order the list reads them. */
  books: ApiLibraryBook[]
}

/**
 * A reading list you follow, as the home page's Continue reading row draws it: one deck
 * across every series the list runs through, as on Following - but the cover opens the
 * list's next comic you have rather than the list's page.
 *
 * Following opens the list because there you are checking on it. On the home page you
 * came to read, and the list is what knows which comic is next - it is in whichever series
 * the list says. The name still leads to the list for when you want the whole order.
 *
 * The line under the name names the comic, series and number both: a list crosses series,
 * so a number alone would not say which one the cover is.
 */
export default function ContinueListTile({ name, slug, books }: ContinueListTileProps) {
  const back = useBackOrigin()
  const next = books[0]
  const label = `${next.editionName}${next.number ? ` #${next.number}` : ''}`
  const depth = deckDepth(books.length)
  const plates = Array.from({ length: depth }, (_, i) => depth - i)

  return (
    <div className="volume-tile">
      <div className="volume-tile__deck">
        {plates.map((step) => (
          <span
            key={step}
            className="volume-tile__plate"
            style={{ '--step': step } as CSSProperties}
            aria-hidden="true"
          />
        ))}
        {/* No `back: 'run'`: the comic's run is not the list, so the reader closes back
            onto the page you opened it from, as the list's own Continue button does. */}
        <Link className="volume-tile__cover" to={`/read/${next.id}`} aria-label={`${name}: ${label}`}>
          <img src={`/api/books/${next.id}/thumbnail`} alt="" />
          <TileProgress readState={next.readState} percent={next.percent} />
        </Link>
      </div>
      <Link className="volume-tile__name" title={name} to={`/lists/${encodeURIComponent(slug)}`} state={back}>
        {name}
      </Link>
      <div className="volume-tile__count">{label}</div>
    </div>
  )
}
