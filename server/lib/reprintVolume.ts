import { decodeEntities, stripHtml } from './html.js'

/**
 * The book's own name standing in for an issue title: "TPB", "HC", "Vol. 2", "Volume 1:
 * Killing Me". A spelled-out number as well as a digit - the Amazing Spider-Man Omnibus
 * starts at "Volume One" - but not "Volumes of Blood", which is a story.
 */
const BOOK_AS_ISSUE = /^(tpb|hc|sc|vol(ume)?\.?\s*(\d+|one|two|three|four|five|six|seven|eight|nine|ten))\b/i

/**
 * A description that opens by saying what kind of book this is. The deciding word can
 * come after a few qualifiers - "A hardcover book which reprints", "Series of deluxe
 * hardcovers collecting", "Black and White reprints", "Value priced reprint of" - so any
 * run of those is let through first.
 */
const REPRINT_OPENING = new RegExp(
  '^(?:(?:an?|series of|value[- ]priced|deluxe|oversized|black and white)\\s+)*' +
    '(?:trade paperbacks?|hardcovers?|softcovers?|paperbacks?|tpbs?|omnibus' +
    '|reprints?|reprinting|collects|collecting|collection of)\\b',
  'i',
)

/**
 * Whether a Comic Vine volume reprints comics rather than publishing new ones: a trade
 * paperback, a hardcover, an omnibus, an Epic Collection, a True Believers dollar reprint.
 *
 * Comic Vine has no field for it. It files a paperback line as a volume of its own whose
 * "issues" are the books, so Eddie Brock: Carnage (2025) - two trades of the run - comes
 * back from a search looking like a two-issue series. What it does have is two places a
 * person said so in words, and either is enough: the first issue's name, which for a
 * paperback line is the book's, and the opening of the volume's description.
 *
 * Only the OPENING. Runs name their collections too - "Ongoing series. Collected
 * Editions: Carnage: Born Again (#1-4)", "One shot. Collected in Carnage Classic." -
 * so reading for "collect" anywhere would mark the runs themselves.
 *
 * Both are prose, and this misses: Maximum Carnage (1994) has no description and its one
 * issue is named after the book. A miss shows a reprint; it never hides a run.
 */
export function isReprintVolume(
  firstIssueName: string | null | undefined,
  descriptionHtml: string | null | undefined,
): boolean {
  if (firstIssueName && BOOK_AS_ISSUE.test(firstIssueName.trim())) return true
  const opening = decodeEntities(stripHtml(descriptionHtml) ?? '')
  return REPRINT_OPENING.test(opening)
}
