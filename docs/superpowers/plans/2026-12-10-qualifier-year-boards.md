# Qualifier Year Boards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Segregate the CTF 2.0 qualifier player board into `ALL / 1ST / 2ND / 3RD / 4TH` tabs, each year ranked within itself, opening on the viewer's own year.

**Architecture:** Pure grouping/ranking helpers alongside the existing seat logic in `lib/qualifier.ts` (`displayYearGroup`, `groupRanks`), consumed by `boardFor()` in `lib/qualifier-results.ts`, which adds `group`/`groupRank` to each row and `group` to `mine`. `HubClient.tsx` renders tabs and filters the polled rows client-side; seat allocation (`proposeShortlist`, `yearGroup`) is untouched.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript strict, Bun test, Biome. No new dependencies, no schema change.

**Spec:** `docs/superpowers/specs/2026-12-10-qualifier-year-boards-design.md`

## Global Constraints

- Tabs are exactly `ALL`, `1ST`, `2ND`, `3RD`, `4TH` — 3rd and 4th are separate boards; never render a combined `3RD +4TH` label.
- In a year tab, ranks restart at #1 within that year; ties share a rank as `rankTeams` already does.
- `ALL` keeps today's global ranking, with each team's year shown.
- Board opens on the viewer's own team year (majority member year, tie to younger); a viewer with no year opens on `ALL`.
- Seat allocation is unchanged: `proposeShortlist()` and `yearGroup()` still fold 4th-year-majority teams into the 3rd-year seat group. Display only.
- Freeze snapshot (`asOf`), `PICKED` badges, `(you)` highlight, 15 s polling, and test-team hiding behave exactly as today.
- Teams with no year answer appear only under `ALL`.
- Admin panel grouping (`QualifierPanel`) and published rules text are unchanged.

## Review Focus

- **4th-year-majority team:** shows in the `4TH` tab with its own `#1…`, while still racing in the 3rd-year seat pool — a reasonable person expects the board to say "4th" and seats to stay as published; pinned by Task 1 tests (`displayYearGroup(["4th","4th","2nd"]) === "4th"` vs existing `yearGroup(...) === "3rd"`).
- **Tie between years / no answers:** tie goes to the younger year; a team with no usable answers is `null`, appears only in `ALL`, and its `groupRank` is `null`; pinned by Task 1 tests.
- **Frozen board:** all tabs must show the same frozen snapshot — `asOf` is applied before both global and per-group ranking (Task 2 code order); a team catching a lock during the freeze must not move in any tab.
- **Test teams:** a test team still sees only itself — in its own year tab it must not see real teams, and real teams never see it; the existing filter in `boardFor` is untouched (Task 2).
- **Poll refresh:** the 15 s poll must not reset the tab the participant picked manually; selection state initializes once from the first payload (Task 3).

---

### Task 1: Display year grouping + per-group ranks (pure logic)

**Files:**
- Modify: `lib/qualifier.ts:344-363` (year-group section)
- Test: `lib/qualifier.test.ts` (extend `describe("year groups")` / new `describe("display year groups")`)

**Interfaces:**
- Consumes: existing `rankTeams()` and `TeamResult` in `lib/qualifier.ts`.
- Produces:
  - `export const BOARD_YEAR_GROUPS = ["1st", "2nd", "3rd", "4th"] as const`
  - `export type BoardYearGroup = (typeof BOARD_YEAR_GROUPS)[number]`
  - `export function displayYearGroup(years: unknown[]): BoardYearGroup | null` — majority year, tie to younger, **4th stays 4th**, `null` when no usable answer.
  - `export interface GroupedRank { group: BoardYearGroup | null; groupRank: number | null }`
  - `export function groupRanks<T extends TeamResult>(teams: T[]): Map<string, GroupedRank>` — one entry per team id; ranks each display-year subset with `rankTeams`; `groupRank` is `null` exactly when `group` is `null`.
  - `yearGroup()` signature and behaviour unchanged (seat logic).

- [ ] **Step 1: Write the failing tests**

In `lib/qualifier.test.ts`, import `displayYearGroup`, `groupRanks`, `BOARD_YEAR_GROUPS` from `./qualifier` and add:

```ts
describe("display year groups", () => {
  it("keeps 4th separate, unlike the seat grouping", () => {
    expect(displayYearGroup(["4th", "4th", "2nd"])).toBe("4th");
    expect(yearGroup(["4th", "4th", "2nd"])).toBe("3rd"); // seats: unchanged
  });

  it("takes the majority, the younger year on a tie", () => {
    expect(displayYearGroup(["3rd", "3rd", "1st"])).toBe("3rd");
    expect(displayYearGroup(["4th", "3rd"])).toBe("3rd");
    expect(displayYearGroup(["2nd", "1st"])).toBe("1st");
    expect(displayYearGroup([null, "", "5th"])).toBeNull();
    expect(displayYearGroup([])).toBeNull();
    expect(BOARD_YEAR_GROUPS).toEqual(["1st", "2nd", "3rd", "4th"]);
  });

  it("ranks each year separately; ties share within a year only", () => {
    // Local factory (the existing describes keep their own): one solve worth
    // `score`, reached earlier the higher the score; years filled or empty.
    const a = (id: string, score: number, year: string | null): TeamResult => ({
      id,
      name: id,
      size: 4,
      years: year ? Array(4).fill(year) : [],
      solves: [
        {
          lock: 1,
          points: score,
          solvedAt: new Date(Date.UTC(2026, 11, 9, 0, 1000 - score)),
        },
      ],
      hints: [],
    });
    const teams = [
      a("first-a", 100, "1st"),
      a("first-b", 100, "1st"),   // full tie with first-a inside 1st
      a("third-a", 100, "3rd"),   // same score, different year: own #1
      a("fourth-a", 50, "4th"),
      a("none-a", 999, null),     // years: [] -> null group
    ];
    const ranks = groupRanks(teams);
    expect(ranks.get("first-a")).toEqual({ group: "1st", groupRank: 1 });
    expect(ranks.get("first-b")).toEqual({ group: "1st", groupRank: 1 });
    expect(ranks.get("third-a")).toEqual({ group: "3rd", groupRank: 1 });
    expect(ranks.get("fourth-a")).toEqual({ group: "4th", groupRank: 1 });
    expect(ranks.get("none-a")).toEqual({ group: null, groupRank: null });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test lib/qualifier.test.ts`
Expected: FAIL — `displayYearGroup is not a function` / missing export.

- [ ] **Step 3: Implement in `lib/qualifier.ts`**

Refactor the counting in `yearGroup()` into one internal helper (e.g. `majorityGroup(years, groups)`) used by both functions, so counting cannot drift. `yearGroup` keeps mapping `"4th" → "3rd"` before counting over `YEAR_GROUPS`; `displayYearGroup` counts over `BOARD_YEAR_GROUPS` with no folding. Both keep the existing loop order (`YEAR_GROUPS`/`BOARD_YEAR_GROUPS` order gives ties to the younger year).

`groupRanks`: bucket teams by `displayYearGroup(t.years)`, run `rankTeams` per non-null bucket, and build the map; `null`-bucket teams get `{ group: null, groupRank: null }`.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test lib/qualifier.test.ts`
Expected: PASS, including all pre-existing `yearGroup` / `proposeShortlist` tests unchanged.

- [ ] **Step 5: Commit**

```bash
git add lib/qualifier.ts lib/qualifier.test.ts
git commit -m "feat(qualifier): display year groups and per-group ranks"
```

### Task 2: `boardFor()` returns group + groupRank

**Files:**
- Modify: `lib/qualifier-results.ts:64-124` (`BoardRow`, `Board`, `boardFor`; update the `loadResults` doc comment at lines 26-28)
- Test: covered by Task 1 unit tests for the pure logic; this task is typechecked and manually verified (no DB test harness exists for `boardFor`)

**Interfaces:**
- Consumes: `displayYearGroup`, `groupRanks`, `BoardYearGroup` from Task 1 (`lib/qualifier.ts`); `loadResults(eventId, formSchema)` as the admin roster already calls it.
- Produces:
  - `BoardRow` gains `group: BoardYearGroup | null` and `groupRank: number | null`.
  - `Board.mine` gains `group: BoardYearGroup | null`.
  - `boardFor(q, teamId, now?)` signature unchanged; `ALL` ordering/global ranks identical to today.

- [ ] **Step 1: Extend the interfaces and load years**

In `boardFor`, before loading teams, read the event's form schema and pass it to `loadResults` (today it passes none, so `years` is always `[]`):

```ts
const event = await db.event.findUnique({
  where: { id: q.eventId },
  select: { formSchema: true },
});
const teams = (await loadResults(q.eventId, event?.formSchema)).filter(
  (t) => !t.isTest || t.id === teamId,
);
```

Update the `loadResults` comment: the board now also needs years.

- [ ] **Step 2: Rank globally, then per group, from the same snapshot**

Replace the row mapping so the freeze snapshot feeds both rankings (order matters — `asOf` first, then rank):

```ts
const snapshot = teams.map((t) => asOf(t, frozenAt));
const grouped = groupRanks(snapshot);
const rows = rankTeams(snapshot).map((t) => ({
  rank: t.rank,
  group: grouped.get(t.id)?.group ?? null,
  groupRank: grouped.get(t.id)?.groupRank ?? null,
  name: t.name,
  score: t.score,
  locks: t.solves.length,
  you: t.id === teamId,
  picked: announced && !t.isTest && t.decision === "shortlisted",
}));
```

Leave the test-team filter, `announced`/`frozenAt` computation, and `mine` score logic as-is; add `group: displayYearGroup(own.years)` (or the `grouped` entry) to `mine`, `null` when there is no own team.

- [ ] **Step 3: Verify**

Run: `bun test lib && bunx tsc --noEmit && bun run lint`
Expected: PASS (tsc proves the new `Board`/`BoardRow` fields typecheck against `HubClient`'s current usage; Task 1 tests cover the logic).

Also grep-confirm untouched invariants: `git diff lib/qualifier.ts` shows no change to `proposeShortlist` behaviour, and the `!t.isTest || t.id === teamId` filter is unchanged.

- [ ] **Step 4: Commit**

```bash
git add lib/qualifier-results.ts
git commit -m "feat(qualifier): board rows carry year group and group rank"
```

### Task 3: Year tabs on the player board

**Files:**
- Modify: `app/(main)/ctf/qualifier/HubClient.tsx` (board panel, currently lines 148-212; tab state near line 25)
- Test: manual verification against the approved demo; `tsc` + Biome (no component test harness in this repo)

**Interfaces:**
- Consumes: `Board`/`BoardRow` from Task 2; `import type { BoardYearGroup } from "@/lib/qualifier"` (type-only, so no server crypto code enters the client bundle).
- Produces: no new exports; tab type is local: `type BoardTab = "all" | BoardYearGroup`.

- [ ] **Step 1: Add tab state and the tab bar**

- `const TABS: BoardTab[] = ["all", "1st", "2nd", "3rd", "4th"]` (labels `ALL`, `1ST`, `2ND`, `3RD`, `4TH`; prefix the viewer's own year label with `★`, e.g. computed from `board.mine?.group`).
- `const [tab, setTab] = useState<BoardTab>(() => initial.mine?.group ?? "all")` — initialized once; the poll callback only calls `setBoard`, never `setTab`.
- Render one `<button type="button" aria-pressed={tab === t}>` per tab above the table, active style `border-brand bg-brand/10 text-brand-light`, inactive `border-white/15 text-muted-foreground`, matching the demo — never a combined `3RD +4TH`.
- Under the tabs, one note line: `ALL` → "Global board — every team, ranked overall."; a year → `` `Ranked within ${tab}-year teams only.` ``

- [ ] **Step 2: Filter rows and switch the rank column**

- Visible rows: `tab === "all" ? board.rows : board.rows.filter((r) => r.group === tab)` (global order is preserved within a group; optionally sort a copy by `groupRank` to be explicit).
- Rank cell: in `ALL`, today's logic (`–` when unranked, else `r.rank`); in a year tab, `–` when unranked, else `r.groupRank ?? "–"`.
- In `ALL` only, append a muted year suffix to the team name (e.g. `· 3RD`, omit when `group` is `null`); keep `(you)` and the `PICKED` badge exactly as today in every tab.
- Empty state: `ALL` with no rows keeps "No teams yet."; an empty year tab shows "No teams in this year yet."
- Keep the frozen-board note and the scroll container (`max-h-[26rem]`) unchanged.

- [ ] **Step 3: Verify**

Run: `bunx tsc --noEmit && bun run lint && bun test lib`
Expected: PASS.

Manual (dev server, qualifier window open or test team): board opens on your year tab; each tab shows only its year with ranks restarting at #1; `ALL` matches the pre-change global order with year suffixes; switching tabs then waiting >15 s (one poll) keeps the chosen tab; frozen period shows identical standings in every tab.

- [ ] **Step 4: Commit**

```bash
git add 'app/(main)/ctf/qualifier/HubClient.tsx'
git commit -m "feat(qualifier): year tabs on the live board"
```
