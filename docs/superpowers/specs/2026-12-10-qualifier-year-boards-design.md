# CTF 2.0 Qualifier Board — Segregated by Year

**Date:** 2026-12-10
**Status:** Approved 2026-12-10
**Demo approved by partner:** Tabs layout v2 (`ALL / 1ST / 2ND / 3RD / 4TH`, 3rd and 4th separate)

## Intent and why

Participants see one global qualifier leaderboard on `/ctf/qualifier`
(`HubClient`, fed by `boardFor()` in `lib/qualifier-results.ts`). Years compete
for seats separately — `proposeShortlist()` already picks the top teams of each
year group — so a global rank misleads: the best 1st-year team can sit at
global #18 yet hold a seat. Segregating the board by year makes each team's
standing *for a seat* visible at a glance.

## Goals

- Player board split into tabs: `ALL`, `1ST`, `2ND`, `3RD`, `4TH`.
- In a year tab, ranks restart at #1 within that year (ties shared, as today).
- `ALL` keeps today's global board, with each team's year shown.
- Board opens on the viewer's own team year.
- Freeze snapshot, `PICKED` badges, `(you)` highlight, 15 s polling, and
  test-team hiding all behave exactly as today.

## Non-goals

- **Seat allocation is unchanged.** `proposeShortlist()` and the published
  rules still count a 4th-year-majority team with the 3rd-year group for seats
  (top `seats/3` per group). This change is display only; the board's 4TH tab
  shows standing among 4th-year teams, which is not by itself a seat race.
- No schema changes. Year answers already exist in each registration's
  `responses` (the "Year of study" form field).
- Admin panel grouping (`QualifierPanel`, 1st / 2nd / 3rd(+4th)) is unchanged.

## Approaches considered

1. **Year tabs, per-year rank (chosen).** Compact in the narrow board panel;
   one short list at a time; `ALL` preserves the global comparison.
   Trade-off: comparing years needs a tap.
2. **Stacked headed sections** (like the admin panel). All years visible at a
   glance, but ~3–4× the scrolling in a 21rem side panel and your team buried
   sections down.
3. **Year groups keeping global rank.** Rejected: a top 1st-year team reading
   "global #18" contradicts the per-year seat logic and discourages exactly
   the teams the split is meant to help.

## How it gets built

### Team → year (display)

A team's board year is the majority "Year of study" answer among its members,
ties to the younger year — the same rule `yearGroup()` applies for seats, but
**without folding 4th into 3rd**. New pure helper in `lib/qualifier.ts`
(e.g. `displayYearGroup(years): "1st" | "2nd" | "3rd" | "4th" | null`),
sharing the counting logic with `yearGroup()` so seat behaviour and its tests
cannot drift. No answer at all → `null`.

### Server: `boardFor()` (`lib/qualifier-results.ts`)

- Load years: `boardFor` currently calls `loadResults(eventId)` with no form
  schema, so `years` is empty. It will read the event's `formSchema` and pass
  it to `loadResults(eventId, formSchema)` (the path the admin roster already
  uses). One small extra query per board poll; acceptable next to the load the
  board already does.
- Ranking order is unchanged: apply the freeze snapshot (`asOf`) first, rank
  globally once for `ALL`, then rank each year subset separately with the same
  `rankTeams()`.
- `BoardRow` gains `group` (display year or `null`) and `groupRank`
  (rank inside its year, `null` when no year).
- `Board.mine` gains `group`, so the client knows the viewer's default tab.

### Client: `HubClient.tsx`

- Tab buttons `ALL / 1ST / 2ND / 3RD / 4TH` above the existing table; the
  viewer's year tab is marked (★ in the demo) and selected initially.
  Selection is client state initialized from the first board payload; polling
  refreshes rows without resetting the chosen tab.
- `ALL` shows every row sorted by global rank with a small year suffix per
  team; a year tab filters to that group and shows `groupRank`. Zero-score
  teams keep today's `–` for rank in every tab.
- Teams with no year (`group === null`) appear only under `ALL`. An empty
  year tab shows "No teams in this year yet."
- A one-line note under the tabs states the current scope ("Ranked within
  2nd-year teams only." / global wording for `ALL`), as in the demo.

### Rules text

No change to the published seat rule. The tab note carries the distinction;
the builder may leave `rules()` in `page.tsx` untouched.

## Edge cases

- Mixed-year team: exactly one board year (majority, tie → younger).
- 4th-year majority: own `4TH` tab (display); seats still via the 3rd group.
- Test teams: unchanged — a test team still sees only itself (its tab shows
  its own row); never in other players' boards.
- Frozen board: per-year ranks are computed from the same frozen snapshot,
  so tabs cannot disagree with the freeze.
- Viewer with no year answers: opens on `ALL`.

## Verification

- Unit tests in `lib/qualifier.test.ts`: `displayYearGroup` majority, tie to
  younger, 4th stays 4th, empty/`null` answers → `null`; existing
  `yearGroup`/`proposeShortlist` tests must pass unchanged.
- `bunx tsc --noEmit`, `bun run lint`, `bun test lib`.
- Manual check of `/ctf/qualifier` hub and `/api/ctf/qualifier/board`
  payload (rows carry `group`/`groupRank`, tabs switch without reload).

## Builder's leftovers

- Helper naming and whether `yearGroup` is refactored to share a counter.
- Exact tab markup/styling (match the approved demo: brand-bordered active
  tab, ★ on your year).
