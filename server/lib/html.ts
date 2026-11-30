export function stripHtml(s: string | null | undefined): string | undefined {
  if (!s) return undefined
  return s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim() || undefined
}

/** One piece of a Comic Vine profile, ready to render without any HTML reaching the page. */
export type Block =
  | { kind: 'heading'; level: 2 | 3 | 4; text: string }
  | { kind: 'para'; text: string }
  | { kind: 'list'; items: string[] }

// The typographic ones are what publishers' blurbs are written in: Penguin Random House
// spells every apostrophe `&rsquo;` and every dash `&mdash;`.
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…',
  eacute: 'é', egrave: 'è', aacute: 'á', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ',
  uuml: 'ü', ouml: 'ö', auml: 'ä', ccedil: 'ç', trade: '™', reg: '®', copy: '©', bull: '•',
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (m, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? m)
}

/**
 * Tags come out before entities go in, so an escaped `&lt;here&gt;` survives as literal
 * text instead of being mistaken for markup and deleted.
 */
function textOf(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim()
}

// Dropped whole rather than unwrapped: their content is images and captions, which the
// portrait already covers and which would hotlink to Comic Vine on every expand.
const DISCARDED = /<(figure|noscript|script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi
const BLOCK = /<(h[1-6]|p|ul|ol)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi
const LIST_ITEM = /<li\b[^>]*>([\s\S]*?)<\/li\s*>/gi

// A table, with the heading right above it when there is one: on Comic Vine that heading
// is the table's title ("List of covers and their creators:"), and the paragraph after the
// table is a note, not what the heading was about.
const TABLE = /(<(h[1-6])\b[^>]*>[\s\S]*?<\/\2\s*>\s*)?<table\b[^>]*>[\s\S]*?<\/table\s*>/gi
const HEADING = /<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1\s*>/gi
// Every tag that ends a line of prose. `<br>` is how half of Comic Vine's older issues list
// their stories, so it is a line break here, not a space.
const LINE_BREAK = /<\/?(p|div|ul|ol|li|blockquote|tr|br)\b[^>]*>/gi
// Marks a line that was a heading, so one left with nothing under it can be told apart.
// A control character, because nothing in a description can already be one.
const HEADING_MARK = '\u0001'

/**
 * A Comic Vine issue description as the text a comic's summary is shown and saved as: one
 * line per paragraph, heading or list item, and nothing else.
 *
 * `stripHtml` welded every paragraph onto the next ("NEW ENEMIES!Batman and Alfred…",
 * "Venom!PlotCarnage…") and left entities as they came ("Fraction &amp; Ching"). This keeps
 * the line breaks the markup meant, and decodes after the tags are gone - as `textOf` does -
 * so an escaped `&lt;` is text rather than a tag.
 *
 * A table goes whole, with the heading that titles it. On Comic Vine it is the list of
 * variant covers and who drew them, and flattened it reads "BCover BLeinil Francis Yu &
 * Romulo Fajardo Jr.Missing". Any other heading left with nothing under it goes too.
 * Figures go as they do in `toBlocks`.
 */
export function summaryText(html: string | null | undefined): string | undefined {
  if (!html) return undefined
  const marked = html
    .replace(DISCARDED, '')
    .replace(TABLE, '')
    .replace(HEADING, (_, _tag: string, inner: string) => `\n${HEADING_MARK}${inner}\n`)
    .replace(LINE_BREAK, '\n')
  const lines = decodeEntities(marked.replace(/<[^>]*>/g, ''))
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line && line !== HEADING_MARK)

  // A heading stays only when what follows it is prose.
  const kept = lines.filter((line, i) => (
    !line.startsWith(HEADING_MARK) || (i + 1 < lines.length && !lines[i + 1]!.startsWith(HEADING_MARK))
  ))
  return kept.map((line) => line.replace(HEADING_MARK, '').trim()).join('\n') || undefined
}

/**
 * Turn a Comic Vine profile into an outline of blocks.
 *
 * `stripHtml` cannot do this job: flattening the whole article welds each heading onto the
 * sentence after it ("…and Shapeshifter.OriginRoderick Kingsley was a famous…"). Keeping the
 * block boundaries is what makes 30KB of prose readable. Links are reduced to their text on
 * the way through — every href in a profile is relative, so rendering one inside the app
 * would point it at our own origin.
 */
export function toBlocks(s: string | null | undefined): Block[] {
  if (!s) return []

  const html = s.replace(DISCARDED, '')
  const blocks: Block[] = []

  const pushText = (raw: string, make: (text: string) => Block) => {
    const text = textOf(raw)
    if (text) blocks.push(make(text))
  }

  let cursor = 0
  for (const m of html.matchAll(BLOCK)) {
    // Anything sitting between two block tags is prose too; don't lose it.
    pushText(html.slice(cursor, m.index), (text) => ({ kind: 'para', text }))
    cursor = m.index + m[0].length

    const tag = m[1].toLowerCase()
    const inner = m[2]

    if (tag === 'ul' || tag === 'ol') {
      const items = [...inner.matchAll(LIST_ITEM)].map((li) => textOf(li[1])).filter(Boolean)
      if (items.length) blocks.push({ kind: 'list', items })
    } else if (tag === 'p') {
      pushText(inner, (text) => ({ kind: 'para', text }))
    } else {
      // h1 and h5/h6 are rare but real; clamp so the card only ever renders three depths.
      const level = Math.min(4, Math.max(2, Number(tag[1]))) as 2 | 3 | 4
      pushText(inner, (text) => ({ kind: 'heading', level, text }))
    }
  }
  pushText(html.slice(cursor), (text) => ({ kind: 'para', text }))

  return blocks
}
