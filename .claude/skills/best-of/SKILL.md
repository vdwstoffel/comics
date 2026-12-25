---
name: best-of
description: Use when the user asks Comix for a character's best stories ("the best Batman stories", "top X-Men comics"), for a story featuring someone ("give me a Spider-Man story with Carnage", "a good Venom story"), or wants a story added to, dropped from or moved in a "Best of" on the Reading Lists shelf.
---

# Best of

Each character's best stories are one row, "Best of Spider-Man", under the **Best of** tab
of the Reading Lists shelf (`/lists?pub=best`), after the universe tabs.
Its page (`/lists/best-of-spider-man`) draws every story as a paperback, in the order they
came out, with the rankings credited. Stories live in code, one file per character ranked
(`scripts/best-of/spider-man.json` → `server/bestOf/spiderMan.ts`), and every value in
an entry is Comic Vine's, copied by a script. Never type a volume, number or date.

Under the hood a best-of is a reading list: `asReadingList` (`server/bestOf/asReadingList.ts`)
turns it into one phase per story with `bestOf` set, and `server/readingLists/index.ts`
puts it among the lists. So its id and slug share the lists' space.

**Each story has a Follow of its own; the best-of as a whole is never followed** ("I want
to pick a story to follow"). A followed story wants its first issue at once, fetches the
rest as it is read, and stops at its end - it never moves on to the next story. A story's
follow is stored under its first issue's Comic Vine id (`server/models/bestOfStories.ts`),
so changing which issue a story starts with drops any follow of it. Series pages and issue
pages don't show best-ofs.

## Two kinds of request

| Request | What it means |
|---|---|
| "The best Batman stories" | A new file for that character, from several rankings (§1) |
| "A Spider-Man story with Carnage" | One or a few stories added to an existing file (§2) |
| "Drop X" / "X is wrong" | Edit the draft and write it again (§4) |

## 1. A character's best stories

Delegate the research to one general-purpose agent; it is a long read. Brief it to:

- Find 5–8 reputable **editorial** rankings of the character's best stories: IGN, CBR,
  GamesRadar/Newsarama, Marvel.com or DC.com, Comic Book Herald, Popverse, Screen Rant,
  Polygon. Not forums or AI content farms. Fetch the articles; don't answer from memory.
- Tally how often each story is named, normalising names. Give every story's exact
  issues in reading order, **including other series' parts** (Kraven's Last Hunt is six
  issues across three series), and say where sources disagree on a range.
- Split the result: stories two or more rankings name; stories one names; stories set in
  another universe (Ultimate, Elseworlds, What If).

Then pick. **Any story two rankings name goes in, and so does a highly ranked one
outside the character's main title.** A first cut at "three or more, main title only"
left out stories the user called highly regarded. **Ask before including** another
universe's stories (Ultimate stayed out for Spider-Man; Batman's Elseworlds are the same
question). Show the picks and what is left out, with source counts.

## 2. A story featuring someone

"A Spider-Man story with Carnage" is a request for the best-regarded story of that kind,
added to the character's file so it shows up in their Best of.

1. Check what exists. Is the story already in a best-of draft? Is it a reading list
   (`server/readingLists/`, e.g. Absolute Carnage)? If so, say so; don't add a copy
   without asking.
2. Find 2–3 candidates from rankings of that pairing ("best Carnage stories") and present
   them: name, issues, how many sources name it, and which series it ran through. A
   14-part crossover like Maximum Carnage is a real choice for the user, not a default.
3. Add the one they pick, and its ranking to `sources`, so the credit line stays true. A
   second article from an outlet already credited is named for its subject:
   `{ "name": "CBR (Carnage)", ... }`.

## 3. Write the draft and the module

```json
{ "id": 1001, "slug": "best-of-spider-man", "subject": "Spider-Man", "universe": "Marvel",
  "exportName": "spiderMan",
  "sources": [{ "name": "IGN", "url": "https://..." }],
  "stories": [{ "name": "Kraven's Last Hunt", "description": "…",
    "issues": [{ "cv": 28701, "series": "Web of Spider-Man", "number": "31" }] }] }
```

- **A new file takes the next free id from 1001 up** (Spider-Man 1001, Batman 1002), never
  one a reading list has, and never changed once it ships. Its slug is `best-of-<character>`, and its universe is the Reading Lists tab
  (`Marvel`, `DC Comics`).
- **Stories are listed in the order their first issues came out**, and the issues in
  reading order. Where reading order and cover dates disagree, follow the cover dates:
  The Wedding! (Sep 1987) is listed before Kraven's Last Hunt (Oct 1987).
- **No tie-ins and no extras.** Every issue listed is a chapter. Leave out side series
  that run beside a story (Spider-Island's Venom issues) and say so.
- **`description` is a teaser**, the back of the book: the premise and what is at stake,
  two sentences, nothing past the opening issue. Not who made it.
- **Ids:** `npx tsx scripts/reading-list-entries.ts volume <cvVolumeId> 31-33 400` gives
  the ids for numbers in one volume. Find a volume's id with
  `curl 'http://192.168.129.11:8090/api/comicvine/volumes?series=<name>'`.
- **Write it:** `npx tsx scripts/reading-list-entries.ts best-of scripts/best-of/<slug>.json server/bestOf/<camelName>.ts`.
  For a new file, add its export to `BEST_OF` in `server/bestOf/index.ts`. Read every
  warning: a series or number mismatch means a wrong id, and an order warning means a
  story is out of place.
- The script reads the Comic Vine key from `data/library.sqlite` in the current
  directory. In a worktree, which has no `data/`, set `COMICVINE_KEY` from the main
  folder's database first, read-only.

**Comic Vine numbering traps:**
- Amazing Spider-Man #500–700 sit in the 1963 volume (2127); the 1999 volume is only #1–58.
- Spectacular Spider-Man (1976) is two volumes: #49–134 are "Peter Parker, the
  Spectacular Spider-Man" (139754), and the rest are "The Spectacular Spider-Man" (2870).
- Annuals are their own volumes ("The Amazing Spider-Man Annual", 2189). They still show
  on the run's page, because a series name drops "Annual".

## 4. Ship it

1. `npm run typecheck`, then `npx vitest run test/best-of-files.test.ts test/reading-list-files.test.ts test/best-of.test.ts`.
2. Commit on a branch and rebuild (`docker compose up -d --build`, after the usual check
   that nothing is uploading).
3. Check the live route: `curl 'http://localhost:8090/api/lists/<slug>'` on the box.
4. Tell the user:
   - the stories added, with issues and source counts;
   - what was left out and why;
   - any range you chose between.

## Common mistakes

| Mistake | Instead |
|---|---|
| Only the main title's issues of a crossover | The full story, other series' chapters in place |
| One guide's list taken whole | Several rankings, tallied |
| A ranking's "Vol. 2 #612" taken literally | Check Comic Vine's volume; the script's warnings catch it |
| Editing `server/bestOf/*.ts` by hand | Edit the draft and run the script again |
