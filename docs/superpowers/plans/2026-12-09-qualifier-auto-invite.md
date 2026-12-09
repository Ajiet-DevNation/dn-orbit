# Qualifier Auto-Invite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** While the CTF 2.0 qualifier window is open, email the qualifier invite (with the team's password) automatically to a registrant the moment they create a team (leader) or join one (member), with no admin button press — while keeping the admin button as retry/fallback.

**Architecture:** Extract the single-member send core (send hold → `sendMail` → audit row) out of `sendRealInvites()` in `lib/qualifier-send.ts` so admin batch send, backup script and the new auto-send share one mechanism. Scope the "already invited" record from per-registration to per-(registration, team) by adding the team id to the audit summary (legacy rows still count). Wire the auto-send into the existing `after()` mail callback of `POST /api/events/[id]/team`, gated on the qualifier window being open and the team not being a test team.

**Tech Stack:** Next.js 16 (App Router route handlers, `after()` from `next/server`), TypeScript strict, Prisma/PostgreSQL (Neon), Bun + Biome. Tests: `bun test lib` (pure-logic unit tests).

**Spec:** `docs/superpowers/specs/2026-12-09-qualifier-auto-invite-design.md`

## Global Constraints

- Auto-send only while the qualifier window is open: `startsAt <= now < endsAt` (reuse `windowState()` from `lib/qualifier-locks.ts`; do not write new date math). Before/after: no auto-send. Admin button behaviour unchanged, including early manual sends and its post-`endsAt` refusal.
- Test teams never receive a real invite from the auto-send (mirror `teamMembers(eventId, false)`).
- Nobody is emailed twice across auto-send, admin button (`POST /api/admin/qualifier/send`) and `scripts/emailQualifierInvite.ts` — one shared invited-check + audit record.
- Auto-send does **not** consult `mailAllowed` (daily public-form cap), for the reason already documented at the top of `lib/qualifier-send.ts`. A skipped/capped team mail must not swallow the invite.
- Mail failure must never fail or roll back team create/join, and must leave the registrant un-marked so the admin button retries them. `sendAutoInvite` never throws to its caller.
- `sendRealInvites()` keeps its exact batch semantics: `INVITE_BATCH = 5`, per-member 2-minute send hold (`SEND_HOLD_MS`), `remaining = due.length - sent` (failed attempts in a batch still count as remaining).
- No DB schema change, no new tables/columns, no change to the invite mail content (`lib/qualifier-mail.ts` untouched).
- TypeScript strict: no `any`, no non-null assertions without a comment (project convention). Named exports only.

## Review Focus

1. **Boundary times** — a join at exactly `startsAt` sends; at exactly `endsAt` does not. Pinned by the `autoInviteDue` tests in Task 2 using `windowState` semantics (`before` if `now < startsAt`, `open` if `now < endsAt`, else `closed`).
2. **Joining a test team while the real window is open** — no real invite (club testers use the panel's SEND TEST). Pinned by `autoInviteDue` `isTestTeam: true` test in Task 2; wired from the join branch's `isTest` in Task 3.
3. **Leader deletes sole-member team and recreates it** — new team gets a fresh invite with the new password; members of other teams are not re-mailed. Pinned by pair/legacy tests in Task 1 and the `hasInvite` cases in Task 2.
4. **Mail error during auto-send** — team create/join still succeeds, no audit row is written, admin button later retries exactly that person. Pinned by Task 2's `sendInviteToMember` false-path structure (audit written only after `sendMail` succeeds — preserve the existing order when extracting) and manual check in Task 4.
5. **Registrant hits the daily mail cap the same day** (confirm mail + team mail) — the invite is still attempted. Pinned structurally in Task 3: the existing cap `return` inside `after()` is removed so both mails are attempted independently; verified by reading the final handler in Task 4.

## File Structure

- Modify `lib/qualifier-send.ts` — invite-record format/parsing, per-(registration, team) invited check, shared single-member send, `sendRealInvites()` refactor, `autoInviteDue` gate, `sendAutoInvite` entry point. The one owner of "who was invited".
- Modify `lib/qualifier.test.ts` — parsing, invited-check and gate tests (existing `qualifier sends` block).
- Modify `app/admin/events/[id]/page.tsx` — invited count uses the pair check (selects `teamId` too).
- Modify `scripts/emailQualifierInvite.ts` — dry-run "already invited" count uses the pair check.
- Modify `app/api/events/[id]/team/route.ts` — `TeamResult` carries `teamId`/`isTest`; `after()` also attempts the auto-invite.
- Modify `app/admin/events/[id]/QualifierPanel.tsx` — invites note copy only.

---

### Task 1: Per-(registration, team) invite record

Replace the per-registration invited set with a parsed record that also knows the team, backwards-compatible with today's audit rows. Update every consumer so the tree typechecks at the end of this task.

**Files:**
- Modify: `lib/qualifier-send.ts:19-26,94-101,114-148`
- Modify: `app/admin/events/[id]/page.tsx:148-168`
- Modify: `scripts/emailQualifierInvite.ts:30-47` (read the file first; only its invited-count lines change)
- Test: `lib/qualifier.test.ts:752-757` (the `reads back the registration...` test)

**Interfaces:**
- Consumes: existing audit rows `action = INVITE_ACTION`, summaries `Qualifier invite sent to registration <uuid>`.
- Produces (used by Tasks 2–4, do not rename):
  - `inviteSummary(registrationId: string, teamId: string): string` → `` `Qualifier invite sent to registration ${registrationId} for team ${teamId}` ``
  - `parseInviteSummary(summary: string): { registrationId: string; teamId: string | null } | null` — anchored match: registration uuid required; ` for team <uuid>` optional (legacy rows → `teamId: null`); anything else → `null`.
  - `interface InvitedLog { teams: Set<string>; legacy: Set<string> }` — `teams` holds `` `${registrationId}:${teamId}` `` keys from new rows; `legacy` holds registration ids from pre-change rows.
  - `hasInvite(log: InvitedLog, registrationId: string, teamId: string | null): boolean` — true if registration is in `legacy`, or `teamId` is non-null and the pair key is in `teams`.
  - `invitedLog(): Promise<InvitedLog>` — replaces `invitedIds()` (remove the old export; update its three call sites in this task). No other exported name from this task.

- [ ] **Step 1: Write the failing tests**

In `lib/qualifier.test.ts`, update the `qualifier sends` block imports (drop `invitedId`, add `parseInviteSummary`, `hasInvite`, and a literal `InvitedLog` builder in the test) and replace the `reads back the registration an invite row names` test with:

```ts
it("reads back the registration and team an invite row names", () => {
  const id = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const team = "eeeeeeee-eeee-4eee-8eeeeeeeeeee";
  expect(parseInviteSummary(inviteSummary(id, team))).toEqual({
    registrationId: id,
    teamId: team,
  });
  // Rows written before the team was recorded still parse, team unknown.
  expect(
    parseInviteSummary(`Qualifier invite sent to registration ${id}`),
  ).toEqual({ registrationId: id, teamId: null });
  expect(parseInviteSummary("Qualifier invite sent to registration x")).toBeNull();
  expect(parseInviteSummary(`${inviteSummary(id, team)} extra`)).toBeNull();
});

it("counts legacy rows as invited for any team, new rows per team", () => {
  const log: InvitedLog = {
    teams: new Set(["r1:t1"]),
    legacy: new Set(["r2"]),
  };
  expect(hasInvite(log, "r1", "t1")).toBe(true);
  expect(hasInvite(log, "r1", "t2")).toBe(false); // recreated team: not invited
  expect(hasInvite(log, "r2", "t9")).toBe(true); // legacy: invited before this change
  expect(hasInvite(log, "r3", "t1")).toBe(false);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `bun test lib/qualifier.test.ts`
Expected: FAIL — `parseInviteSummary`/`hasInvite`/`InvitedLog` not exported (and the old test's `invitedId` import gone).

- [ ] **Step 3: Implement in `lib/qualifier-send.ts`**

- `inviteSummary(registrationId, teamId)` per the interface above.
- `parseInviteSummary` with one anchored regex over the summary shape (`registration <uuid>`, optional ` for team <uuid>`, string end). Fixed literal text before the uuids must match `inviteSummary`'s output exactly.
- `invitedLog()`: read `INVITE_ACTION` audit rows as today, `parseInviteSummary` each, fill `legacy` (teamId null) or `teams` (pair key). Export the `InvitedLog` interface.
- `hasInvite(log, registrationId, teamId)` per the interface.
- `sendRealInvites()`: switch `invitedIds()` → `invitedLog()`, filter `due` with `hasInvite(done, m.id, m.team?.id ?? null)`, and write new audit rows with `inviteSummary(m.id, m.team.id)` — note `Member.team` is nullable in the type; `teamMembers()` only returns members *with* a team, so guard: skip (do not send to) a member with no team rather than asserting. (This changes the summary format for rows the admin button writes from this commit on — intended.)
- `app/admin/events/[id]/page.tsx`: select `teamId` alongside `id` in the members query (~line 151), `invitedIds()` → `invitedLog()`, count with `hasInvite(done, m.id, m.teamId)`.
- `scripts/emailQualifierInvite.ts`: same swap for its done-set and already-invited count (member rows there already select `team`, so use `m.team?.id ?? null`).

- [ ] **Step 4: Run tests and typecheck**

Run: `bun test lib/qualifier.test.ts && bunx tsc --noEmit`
Expected: PASS (the `invites carry the team's own password...` test still passes untouched).

- [ ] **Step 5: Commit**

```bash
git add lib/qualifier-send.ts lib/qualifier.test.ts app/admin/events/[id]/page.tsx scripts/emailQualifierInvite.ts
git commit -m "feat(qualifier): record invites per registration+team"
```

---

### Task 2: Shared single-member send + auto-send gate

Extract the per-member core of `sendRealInvites()` and add the pure gate plus the `sendAutoInvite` entry point the team route will call.

**Files:**
- Modify: `lib/qualifier-send.ts:45-58,103-148`
- Test: `lib/qualifier.test.ts` (`qualifier sends` block)

**Interfaces:**
- Consumes: Task 1's `InvitedLog`, `hasInvite`, `inviteSummary`, `invitedLog`; existing `Member` (`{ id, name, email, team: { id, name } | null }`), `InviteQualifier`, `inviteFor`, `qualifierSecret`, `rateLimitDb` hold, `sendMail`.
- Produces:
  - `Member.team` gains optional `isTest?: boolean` (existing literals in tests/`teamMembers` stay valid; `teamMembers` select unchanged — it already filters by `isTest`).
  - `sendInviteToMember(q: InviteQualifier, m: Member, actor: { id: string | null; name: string | null }, invited: InvitedLog): Promise<boolean>` — assumes the caller already checked `hasInvite`; takes the per-member hold (false → return `false` without sending), sends `inviteFor(q, m, key)`, and **only on success** writes the audit row (`inviteSummary(m.id, team.id)`) and adds the pair to `invited.teams`. Returns whether the mail went. A member with no team returns `false`.
  - `sendRealInvites()` refactored onto `sendInviteToMember` — same batch size, same `sent`/`failed`/`remaining` semantics (a hold refusal and a mail error both count `failed`).
  - `autoInviteDue(args: { qualifier: { startsAt: Date; endsAt: Date } | null; isTestTeam: boolean; invited: InvitedLog; registrationId: string; teamId: string; now?: Date }): boolean` — true only when qualifier non-null, `windowState(qualifier, now ?? new Date()) === "open"`, `isTestTeam` false, and `!hasInvite(...)`.
  - `sendAutoInvite(eventId: string, member: Member, actor: { id: string | null; name: string | null }): Promise<void>` — loads the qualifier row scoped by `eventId` (`db.qualifier.findUnique` with its event, the `InviteQualifier` shape `adminQualifier` already assembles), loads `invitedLog()`, checks `autoInviteDue` (team null → return), then `sendInviteToMember`. Whole body wrapped so it logs (`console.error`) and returns on any error; it must never throw.

- [ ] **Step 1: Write the failing tests**

Add to the `qualifier sends` block (import `autoInviteDue` and `windowState` is not needed — the gate is the unit):

```ts
it("auto-invite is due only while open, for real teams not yet invited", () => {
  const win = {
    startsAt: new Date("2026-12-09T15:30:00Z"),
    endsAt: new Date("2026-12-10T18:29:59Z"),
  };
  const invited: InvitedLog = { teams: new Set(["r1:t1"]), legacy: new Set() };
  const due = (over: Partial<Parameters<typeof autoInviteDue>[0]>) =>
    autoInviteDue({
      qualifier: win,
      isTestTeam: false,
      invited,
      registrationId: "r2",
      teamId: "t1",
      now: new Date("2026-12-09T16:00:00Z"),
      ...over,
    });
  expect(due({})).toBe(true);
  expect(due({ qualifier: null })).toBe(false);
  expect(due({ now: new Date("2026-12-09T15:29:59Z") })).toBe(false); // not open yet
  expect(due({ now: win.startsAt })).toBe(true); // opens at startsAt
  expect(due({ now: win.endsAt })).toBe(false); // over at endsAt
  expect(due({ isTestTeam: true })).toBe(false);
  expect(due({ registrationId: "r1" })).toBe(false); // already invited, this team
  expect(due({ registrationId: "r1", teamId: "t2" })).toBe(true); // recreated team
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `bun test lib/qualifier.test.ts`
Expected: FAIL — `autoInviteDue` is not exported.

- [ ] **Step 3: Implement in `lib/qualifier-send.ts`**

- Add `isTest?: boolean` to `Member["team"]`.
- Extract the loop body of `sendRealInvites()` into `sendInviteToMember` exactly as interfaced (hold key `qual-invite-send:<id>`, `SEND_HOLD_MS`, audit after successful `sendMail`). `sendRealInvites()` becomes filter → slice → per-member call → count, preserving `remaining: due.length - sent`.
- Implement `autoInviteDue` with `windowState` from `./qualifier-locks`.
- Implement `sendAutoInvite`: build `InviteQualifier` from the scoped qualifier row (event title/date/location selected the same way `adminQualifier` does), `member.team` null → return; `isTestTeam` from `member.team.isTest ?? false`.
- Keep the file's header comment accurate: extend its first paragraph so it mentions the auto-send sharing this path (one or two sentences; do not restructure the comment).

- [ ] **Step 4: Run tests and typecheck**

Run: `bun test lib/qualifier.test.ts && bunx tsc --noEmit`
Expected: PASS, including the pre-existing invite-content test.

- [ ] **Step 5: Commit**

```bash
git add lib/qualifier-send.ts lib/qualifier.test.ts
git commit -m "feat(qualifier): shared single-invite send and auto-send gate"
```

---

### Task 3: Wire the auto-send into team create/join

**Files:**
- Modify: `app/api/events/[id]/team/route.ts:52-60` (`TeamResult`), `:148-172` (create branch), `:175-229` (join branch), `:363-376` (`after()`)

**Interfaces:**
- Consumes: Task 2's `sendAutoInvite(eventId, member, actor)`; `Member` shape from Task 2.
- Produces: `TeamResult` gains `teamId: string` and `isTest: boolean`. No other route changes (response JSON to the browser stays exactly as today — `teamId`/`isTest` are server-internal and must not be added to the `NextResponse.json` payload).

- [ ] **Step 1: Thread `teamId`/`isTest` through `assignTeam`**

- Create branch: return the created team's `id` and its `isTest` (the created row carries the schema default).
- Join branch: add `isTest: true` to the team `select`, return `team.id` / `team.isTest`.

- [ ] **Step 2: Attempt the invite in the existing `after()`**

Restructure the callback so the two mails are attempted independently (today's early `return` on cap-check failure/skip must go):

```ts
after(async () => {
  try {
    if (!(await mailAllowed(registration.email)).ok) {
      console.error("Team mail skipped: daily mail cap reached");
    } else {
      await sendMail({ to: registration.email, ...mail });
    }
  } catch (error) {
    console.error("Team mail skipped: mail cap check failed:", error);
  }
  await sendAutoInvite(
    eventId,
    {
      id: registration.id,
      name: registration.name,
      email: registration.email,
      team: { id: team.teamId, name: team.name, isTest: team.isTest },
    },
    { id: session?.user.id ?? null, name: registration.name },
  );
});
```

Notes for the implementer: `session` and `registration` are already in scope in `POST`; `sendAutoInvite` swallows its own errors, so no try/catch is needed around it. Do not add `mailAllowed` around the invite call.

- [ ] **Step 3: Typecheck and lint the touched files**

Run: `bunx tsc --noEmit && bun run lint`
Expected: PASS with no new findings in the touched files.

- [ ] **Step 4: Commit**

```bash
git add app/api/events/[id]/team/route.ts
git commit -m "feat(qualifier): auto-send invite on team create/join while open"
```

---

### Task 4: Panel copy + full verification

**Files:**
- Modify: `app/admin/events/[id]/QualifierPanel.tsx:304-307` (invites `EmailRow` note)

**Interfaces:**
- Consumes: Tasks 1–3. Produces: no code interfaces; truthful panel copy and a verified build.

- [ ] **Step 1: Update the invites note copy**

Replace the note text with: `` `${invites.sent} of ${invites.total} members invited. Each mail has the team's password. People who join while the qualifier is open are emailed automatically; press again for anyone missed, or to send before it opens.` `` Keep the surrounding `EmailRow`/buttons untouched.

- [ ] **Step 2: Full automated verification**

Run: `bun test lib && bunx tsc --noEmit && bun run lint`
Expected: all pure-logic tests pass; no type errors; no new lint findings.

- [ ] **Step 3: Manual verification against a dev database**

With `bun run dev`, a published team event that has a qualifier row, and the mail path observable (dev mailbox/provider as locally configured):

1. Set the qualifier window open. Register a fresh person and create a team → their confirmation/team mail **and** the qualifier invite (correct team name + password) arrive without touching the admin panel; an audit row `qualifier.invite.pass` naming registration + team exists.
2. Register a second person and join that team by code → only the joiner is emailed the invite; the leader is not re-mailed.
3. Move the window to the future (or use a second event without a qualifier) and repeat a join → no invite arrives; the roster panel now shows that person as not yet invited, and **SEND REAL** still sends it by hand.
4. Mark the team a test team in the panel, join a new person → no real invite; panel SEND TEST behaviour unchanged.
5. Reload the roster: invited count matches steps 1–2 (auto-sent people count as invited), and pressing **SEND REAL** sends nobody a second copy.
6. If a local mail failure can be forced (e.g. mail env unset), confirm the join still succeeds, no audit row is written, and the person shows as outstanding in the panel.
7. Re-read the final `after()` in `app/api/events/[id]/team/route.ts`: confirm no path returns or throws before the `sendAutoInvite` call when the team-mail cap check skips or fails (Review Focus #5) — forcing the real cap locally (5 mails/day per inbox) is optional if the code shape is unambiguous.

Expected: behaviour matches the spec's Goals in every step.

- [ ] **Step 4: Commit**

```bash
git add app/admin/events/[id]/QualifierPanel.tsx
git commit -m "docs(admin): note qualifier invites auto-send on join"
```
