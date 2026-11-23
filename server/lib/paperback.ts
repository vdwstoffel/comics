/**
 * A paperback that collects comics, wherever it was read from: Penguin Random House, or
 * Comic Vine's record of one PRH no longer lists. Either way it is a title, a date and a
 * blurb whose collecting line says which issues it reprints - lib/storyGroups reads that.
 */
export interface Paperback {
  /** 'prh:<work id>' or 'cv:<issue id>', so the two can never be taken for one another. */
  key: string
  title: string
  /** `YYYY-MM-DD`, in the future for a book you can only preorder. */
  onSale: string | null
  /** PRH's code - TR is a paperback, HC a hardcover - when PRH gave one. */
  format: string | null
  /** The blurb, as HTML, ending (for Marvel) in the collecting line. */
  about: string
  isbn: string | null
  /** Where the book is described: its PRH page, or its Comic Vine page. */
  url: string
  coverUrl: string | null
}
