# Reading lists: every issue on the page, tie-ins folded — Design

Date: 2026-11-15. Changes §4.2, §4.5 and §5 of `2026-11-13-reading-lists-design.md`.

## Why

The Core | Full switch makes you pick all or nothing: Core hides every tie-in, Full buries
the story among them. The user wants to read *some* tie-ins, picked as they go, without
choosing them in a setting first. And most lists are mostly tie-ins — Secret Invasion is
8 core to 118, Flashpoint 5 to 61, Hickman's Secret Wars phase 9 to 218 — so bigger core
covers alone would not make the story findable.

## The page

- **No switch.** Every phase is drawn, including one that is all tie-ins.
- **Core issues** are full-size covers in reading order.
- **A run of tie-ins** between two core issues (or before the first, or after the last)
  is one **fold** at that spot: a small stack of its first covers — a cover only for a
  comic you own, as everywhere — with `4 tie-ins · 1 read` and the series inside it.
  Never dashed: dashed means a missing comic.
- **Clicking a fold opens it over the run**, not in it (asked for after the first build:
  opening one pushed every later cover aside). A panel floats from the fold's own place,
  with its tie-ins as smaller tiles, each with its own read badge and its own Get / Find;
  nothing under it moves. It closes from its header, on a press anywhere else, or on
  Escape — but not on a press inside a tie-in's Find dialog. One is open at a time. Folds
  start closed and are not remembered.
- A fold you have read from **stays whole** (option (i)); the count says how much of it
  is read.
- **Sections** keep their headings whatever you follow in; folds sit inside them.

## Follow carries the length

The length is no longer a view; it belongs to the follow.

- **Follow** opens a menu: `Core · 8 issues`, `Full · 23 issues`. Following, it reads
  `Following core` / `Following full`, and its menu offers to switch to the other length
  or to unfollow. A list with no tie-ins keeps the plain Follow button.
- **Following core / full:** Follow, Continue, You're here and every count (header, phase
  bars, shelf, an issue's `47 of 92`) read that length, as the switch made them do.
- **Not following:** all of them read Core.
- Following full and the next issue is a tie-in: its fold opens on load, so You're here
  has something to point at.

## Reading status

Asked for after the folds: a **Reading status** button beside Follow opens a modal with
one row per series run in the list — `Venom · 3 of 3 read`, with a bar. The story's runs
(any run holding a core issue) come first, then the tie-ins', each in the order the list
first reaches it. A run counts every issue the list holds of it, whatever length you
follow. Two runs sharing a name get their start year. A modal, not a dropdown, because
Hickman's Avengers spans 88 series. Rows link nowhere, for now. Built from what the page
already has; no server change.

## Approaches

Picked in conversation: (B) core issues in the grid with tie-ins folded between them, over
(A) one grid with tie-ins drawn smaller and dimmer — A leaves dozens of tie-ins to scroll
past on a heavy list. A read tie-in staying inside its fold (i), over stepping out of it
(ii) — (ii) splits folds and moves the core row as you read. A Follow menu, over a
two-halved Follow switch whose "press the lit half to stop" is not obvious.

## Calls made without asking

1. Not following reads Core.
2. A phase bar says `1 issue · 4 tie-ins`; its progress counts the length you follow, and
   a phase with nothing in that length (all tie-ins, while in Core) counts its tie-ins.
3. A fold's series names drop the list's own name as a prefix: in *Queen in Black*,
   "Queen in Black: Thor" reads "Thor".
4. An open fold's panel starts at the fold and slides left only as far as it must to stay
   inside the run; it is at least as tall as the rows it covers, so no title shows
   beneath it.
5. The `Tie-in` tag goes: size and the fold already say it.
6. Server: `POST /api/follows` takes the list's `length`; following again in the other
   length is the switch. `PUT /api/lists/:slug/length` goes. A saved length is read only
   while the list is followed.
