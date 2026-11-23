# Story groups on a run's covers

## Why

A run's covers grid ("Show covers") is one long wall of issue numbers. Grouped by the
paperbacks that collect them, a run reads as the stories it is made of. This is a
visual layer only: it never writes a comic's metadata, which stays Comic Vine's.

## What you see

In the covers grid of a run, the covers sit in containers, one per story, in the order
of the first issue each holds. A container has the paperback's name ("Vol. 2: Through
the Gates of Hell"), its on-sale date and its blurb, then the run's issues in it.

- **Paperback containers.** One per paperback that collects issues of this run.
  Stories told in alternating issues are separate containers (Amazing Spider-Man (2025)
  Vol. 3 holds #11, 12, 14, 16…; Vol. 4 holds #11, 13, 15…). An issue split across two
  books is in both, marked with its part ("A story", "B-E stories"). A part claim
  ("material from", "bonus page") is dropped when another book has the issue whole.
- **Only Penguin Random House groups.** Comic Vine's story arcs never make a container
  and never label a cover. An issue no paperback collects goes in the last container,
  whatever arc it is in. (First built with arc containers, folds and tie-in labels; the
  user asked on review for none of it: "it should never use story arc, rather leave them
  in uncategorized if penguin does not have it".)
- **A crossover's own book** - "Amazing Spider-Man/Venom: Death Spiral" - prints other
  series' issues besides the run's. It shows every issue its collecting line names, all
  at full size, in reading order. Penguin decides what is in the book; Comic Vine's arc
  is used only as a lookup, to tell which comic "Venom (2025) #255" is (cover, read
  badge, Get) and the order the parts are read in. Without that arc, the book shows the
  run's issues alone.
- **The rest** go in one last container. Your comics Comic Vine does not list follow it,
  as today.
- **No groups found:** the grid is exactly what it is today. The carousel is untouched.

## Where the data comes from

Penguin Random House, which distributes Marvel's and DC's books. Checked by hand on
2026-11-22 against seven runs: it is the only source that has current runs complete
(Comic Vine's arcs are mostly crossovers and its trade records lag by months; Metron,
League of Comic Geeks and the Grand Comics Database block automated fetches).

1. **Search** `penguinrandomhouse.com/search/site?q=<run name> <writer>`, once for each
   of the run's two most frequent writers. A search shows ten books, newest first (the
   two readers' guides the site menu links on every page are not results). Then search
   "<line> Vol. N" for each volume number of the run's line missing below the highest
   found, up to six.
2. **Read each book's page.** It carries one `data-work` attribute holding JSON: work
   id, ISBN, title, on-sale date, format and `aboutTheBook` - the blurb, ending in the
   `COLLECTING:` line. Pages are cached by work id.
3. **Keep the books that collect this run.** The collecting line is parsed into claims
   (series, year, issue numbers, part). A claim matches the run, one of its parts or one
   of its annuals by normalised name; the year may be one off (Marvel's "Avengers
   (2012)" is Comic Vine's 2013). A claim with no year (DC) matches when the book went
   on sale within three years after those issues' cover dates. A claim with no series
   at all ("Collects issues #21-24") takes the series from the book's title.
4. **One line per run.** Titles with a volume number form lines ("X-Men By Jed Mackay
   Vol. 3: …"). The line with the most books for this run decides; where its books
   overlap, the earlier volume keeps the issue. Books outside it (one-offs like "Raid On
   Graymalkin", crossover books, omnibuses) only take issues the line leaves.
5. **Saved per Comic Vine volume with a date.** Re-checked when the run is opened and the
   check is more than a week old, and when you press Refresh. A lookup runs in the
   background, one at a time; until the first finishes the grid is plain. A failed
   lookup keeps what was held.

The fetch identifies itself as `Mozilla/5.0 (compatible; comix/0.1; self-hosted
personal comic library)`, the agent already used for Marvel's calendar; PRH answers it.

## Not doing

- No metadata writes and no Penguin Random House ids on comics.
- No change to the carousel.
- No hand-picking between collected editions.

## Approaches considered

- **The app fetches PRH itself and saves it (chosen).** It keeps itself current with no
  one asking.
- **A script run by hand.** Rejected: the groups would go stale and need asking again.
- **PRH's series pages instead of search.** Rejected: they lag the search (X-Men's lists
  4 volumes where the search finds 7) and mix in unrelated promotions.

## Builder's calls

- The last container is called "Not in a collection yet".
- Containers do not fold; the blurb is clamped to three lines with a "More" toggle.
- The on-sale date is shown as month and year beside the name; a preorder says
  "Out Feb 2027".
- A crossover's own book is one whose run issues are all in one Comic Vine arc and whose
  collecting line names at least one other series' issue of that arc; a volume of the run
  that only holds a crossover's issues of the run (Batman Vol. 5: Zero Year) is not one.
  Comic Vine is asked for that arc only when a book's line names another series, and only
  if the arc was never read before.

## Found while checking against live data (2026-11-22)

- Marvel's own lines name a run without its year when another claim in the line has one
  ("IMMORTAL THOR #1-5 and material from THOR ANNUAL (2023) #1"): a whole claim without a
  year is accepted; a part without one in a dated line is a giveaway and is not.
- "#1000/Queen in Black #1" - a number followed by a slash - is a back-to-back giveaway,
  never the run's issue.
- DC's "Collects stories from Batman #85-94" means the whole issues; "a story from" is a part.
- Some books have no issue list at all (Captain America (2025) Vol. 1); their issues fall
  to the last container.
- Older DC lines are thin on PRH (Batman (2011) has 2 of 10 volumes with an issue list),
  so most of such a run is in the last container.

## Added on review (2026-11-23)

- **Read progress.** Each card counts what you have read of it ("4 of 6 read", the
  reading list's bar), and the card holding the first issue of the run you have not read
  says "You're here" - the first such card, when that issue is split between two books.
- **Finished books fold** to their heading ("All read", "Show issues"); what you fold or
  unfold by hand stays so for the visit.
- **The book's own cover** sits beside its name: PRH serves covers by ISBN
  (`images.penguinrandomhouse.com/cover/<isbn>`); Comic Vine's records carry their own.
- **"Looking up the paperbacks that collect this run…"** over the plain grid while the
  first look is under way.
- **The carousel** says "Collected in <book>" over an issue.
- **Comic Vine for books PRH no longer lists.** Only when the run has a hole in its middle
  that PRH leaves: Comic Vine keeps a run's paperbacks as issues of a volume named for the
  run ("Batman" #1 "Volume 1: The Court of Owls"), found by searching "<run> Volume 1" and
  "<run> Vol. 1". PRH's book wins where both have the same volume. Comic Vine's "In these
  tales from BATMAN #0, 18-20" counts as a collecting line. These are paperbacks, not story
  arcs: the no-arcs rule stands.
- **Tagged lines.** The searches for a line's missing volumes go one at a time, each
  worked out from what has been found; once a title carries a tag ("(The New 52)"), the
  line is searched by tag and writer, without the "The". Batman (2011): 2 books → 10.
- Storage is now one `paperback` table keyed 'prh:<work id>' / 'cv:<issue id>'; the first
  version's tables are dropped on start, which makes every run look itself up once more.
