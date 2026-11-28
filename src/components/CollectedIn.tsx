import { useState } from 'react'

export interface CollectedBook {
  title: string
  href: string | null
  blurb: string | null
}

/**
 * Which story an issue is part of: the book that collects it, as the covers view groups
 * it - two when an issue is split between books. Its blurb is folded until asked for: a
 * blurb tells you what a story is about, and a later book's tells you how the one before
 * it ended.
 *
 * Its own component so the fold can be keyed by the books: moving along the carousel
 * inside one story keeps it as you left it, and stepping into the next story closes it.
 */
export default function CollectedIn({ books }: { books: CollectedBook[] }) {
  const [open, setOpen] = useState(false)
  const blurbs = books.filter((book) => book.blurb)

  return (
    <div className="edition-run__collected">
      <p>
        {'Collected in '}
        {books.map((book, n) => (
          <span key={book.title}>
            {n > 0 && ' · '}
            {book.href ? <a href={book.href} target="_blank" rel="noreferrer">{book.title}</a> : book.title}
          </span>
        ))}
        {blurbs.length > 0 && (
          <>
            {' '}
            <button type="button" className="btn-ghost edition-run__about" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? 'Hide' : 'About this story'}
            </button>
          </>
        )}
      </p>
      {open && blurbs.map((book) => (
        <p key={book.title} className="edition-run__blurb">
          {blurbs.length > 1 && <strong>{book.title}. </strong>}
          {book.blurb}
        </p>
      ))}
    </div>
  )
}
