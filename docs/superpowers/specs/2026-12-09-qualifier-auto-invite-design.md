# Qualifier invite auto-send on team create/join — design

Date: 2026-12-09

## Intent

The CTF 2.0 online qualifier ("Pre-Flight Clearance", `/ctf/qualifier`) is
already open. Today nobody gets their invite — the mail carrying their team's
password — until an admin presses **SEND REAL** in the roster's qualifier
panel (`app/admin/events/[id]/QualifierPanel.tsx` →
`POST /api/admin/qualifier/send` → `sendRealInvites()` in
`lib/qualifier-send.ts`, batches of 5). While the qualifier is live that means
a person can register, form/join a team, and wait indefinitely for a password
that only arrives when someone remembers to press the button.

From now on, while the qualifier window is open, the invite goes out by
itself at the moment the registration actually becomes playable:

- a team **leader** gets it as soon as they create their team (that is the
  moment registration is complete for them — see below);
- any other member gets it as soon as they join a team.

## Where registration stands today

Team-event sign-up is two steps:

1. `POST /api/events/[id]/register` saves the person's details (anonymous
   sign-ups become real registrations only after the emailed confirm link is
   clicked, `register/verify/actions.ts`).
2. `POST /api/events/[id]/team` creates a team (`leaderId` = the creator's
   registration) or joins one by invite code. Both roles already send a
   "team registration" mail from an `after()` callback.

The qualifier invite cannot be sent at step 1: it names the team and carries
`teamPassword(secret, teamId)`, and no team exists yet. Step 2 is therefore
the earliest — and only — hook point for both roles, which makes it a single
place to add, for leaders and joiners alike, signed-in or anonymous-confirmed.

Relevant existing facts the change builds on:

- `sendRealInvites()` emails only members of **real** teams
  (`teamMembers(eventId, false)`; test teams are excluded), in batches,
  guarded by a per-member send hold (`rateLimitDb`, 2 min) so two senders
  can't double-mail, and records each success as an audit row
  (`qualifier.invite.pass`, summary naming the registration). `invitedIds()`
  reads those rows back; the admin panel count, the admin send and
  `scripts/emailQualifierInvite.ts` all share them, so nobody is invited
  twice across any of those paths.
- Admin sends deliberately bypass the public-form daily mail cap
  (`mailAllowed`); the header comment in `lib/qualifier-send.ts` explains why
  (a member who already had registration mail that day would silently miss
  the invite).
- A leader may delete a just-created team while they are its sole member
  (`DELETE` in the team route, "undo a team made by mistake") and create a
  new one. A new team has a new id, hence a new password; an invite for the
  deleted team opens nothing.
- The admin send refuses to run after `qualifiers.endsAt`
  (`app/api/admin/qualifier/send/route.ts`); the window states
  (`before`/`open`/`closed`) live in `lib/qualifier-locks.ts`.

## Goals

- While the qualifier is **open** (`startsAt <= now < endsAt`), creating a
  team (leader) or joining one (member) automatically emails that registrant
  their qualifier invite with the correct team name and password — no admin
  action.
- Before the window opens and after it closes: no auto-send (the mail says
  "the qualifier is open"). The admin button keeps today's behaviour,
  including its ability to send early by hand.
- Test teams never receive a real invite from the auto-send, matching the
  admin send.
- A mail failure changes nothing for the registrant (join/create already
  succeeded) and leaves them un-marked, so the admin button retries them.
  Nobody is emailed twice across auto-send, admin button and script.
- The roster panel's invited count stays truthful, and its "people who join
  later: press again" note is updated.

## Non-goals

- No retroactive sweep: people already in teams before this ships are still
  invited via the button/script (one press after deploy). A periodic/cron
  sweep was considered and rejected — the project has no cron (the stats
  queue is on-visit), and the join-time send is instant rather than delayed.
- No change to the invite mail's content, timing rules for test windows, or
  results (shortlist/waitlist) mails.
- No change to who may create/join teams, and no new DB tables/columns.

## Approaches

**A. Auto-send inside the team route's `after()`, dedupe scoped to
(registration, team) — chosen.** Extract the single-member core of
`sendRealInvites()` (hold → send → audit) into a shared helper in
`lib/qualifier-send.ts` so the button, the script and the auto-send are one
mechanism. In `POST /api/events/[id]/team`, after the existing team mail,
send the invite to just this registrant when the event has a qualifier, the
window is open, and the team is not a test team. The audit summary gains the
team id (`... registration <id> for team <teamId>`), and "already invited"
is checked per (registration, team) pair; pre-change audit rows without a
team part still count as invited for any team, so nobody is re-mailed.

**B. Same auto-send, keep per-registration dedupe — rejected.** Smaller, but
a leader who deletes their sole-member team and recreates it keeps the dead
team's invite only: the panel reports them invited, the button won't resend,
and the new team's password never reaches them except by manual DB edits.
The invite is in truth per membership (person + team + that team's
password), so the record should say so.

**C. Hook step 1 (`/register` + verify confirm) — rejected.** No team (hence
no password or team name) exists at that point for a leader, and anonymous
registrants have no registration row until they confirm. Any workable version
ends up firing at team creation anyway.

## Chosen design (details)

### `lib/qualifier-send.ts`

- `inviteSummary(registrationId, teamId)` →
  `Qualifier invite sent to registration <id> for team <teamId>`.
- Parsing: a row names the registration (uuid) and, in the new format, the
  team (uuid). Old rows parse with no team. Replace `invitedIds()`'s
  `Set<registrationId>` with a structure that answers "invited for this
  (registration, team)?" — new-format pair, or a legacy row for that
  registration. Callers (`app/admin/events/[id]/page.tsx` count,
  `scripts/emailQualifierInvite.ts` dry-run count, `sendRealInvites()`
  filter) all go through the one helper; the roster query adds `teamId` to
  its selection so the count uses the same pair check.
- Extract `sendInviteToMember(q, member, actor[, alreadyInvited])`:
  the per-member hold, `sendMail(inviteFor(...))`, and the audit write,
  returning whether the mail went. `sendRealInvites()` keeps its exact
  batch/`remaining` semantics by passing its preloaded invited set; the
  batch loop's hold-failure and mail-failure counting is preserved.
- New exported `sendAutoInvite(eventId, member, actor)` (name up to the
  builder): loads the event's qualifier row (scoped by `eventId`, not the
  cached "latest qualifier"), returns without sending when there is none,
  the window is not open, or the member's team is a test team; otherwise
  sends via the shared helper after the invited check. Never throws to the
  caller — failures are logged and leave the member un-marked for the
  admin retry. Like the admin send it does **not** consult `mailAllowed`.

### `app/api/events/[id]/team/route.ts` (`POST` only)

- `TeamResult` gains the team `id` and `isTest` (create: the new team's id,
  `isTest` false by schema default; join: selected on the team lookup).
- In the existing `after()`, restructure so the invite attempt runs even if
  the team-mail daily-cap check skips/fails the team mail (the cap early
  `return` today must not swallow the invite). Team mail first, invite
  second; each failure only logs.
- Audit actor for the invite row: the registrant themselves
  (`session?.user.id ?? null`, their registration `name`), mirroring the
  `team.create`/`team.join` audit rows this same route already writes — the
  send is a consequence of their own action, not an admin's.

### Panel copy

`QualifierPanel.tsx` invites note changes from "People who join later: press
again" to say that people who join while the qualifier is open are emailed
automatically, and this button is for retries / pre-open sends.

### Tests

Pure-logic coverage in `lib/qualifier.test.ts` (the project's `bun test lib`
suite), following the existing `qualifier sends` block:

- new summary round-trips registration + team; legacy summary still parses
  (registration only); garbage/extra-suffixed summaries still parse to null;
- the invited check: pair match, legacy match, different team → not invited;
- the auto-send gate as a pure predicate if extracted (window open + real
  team), reusing `teamWindowState`/`windowState` rather than new date math.

Route-level mail behaviour (after(), cap independence) follows the existing
team-mail pattern in the same handler and is verified manually with
`bun run dev` + a test team / local mail sink rather than new integration
harness.

## Trade-offs accepted

- Joiners/creators now receive two mails back-to-back (team mail + invite).
  This is the same pair the admin flow already produced, only simultaneous;
  suppressing the team mail would lose the invite-code/reminder content.
- A team an admin later marks as a test team may already have received a
  real invite if someone joined it while it was still a real team. Marked-
  test afterwards, the admin TEST sends remain the only further mails; this
  matches today's button behaviour and is an admin-only, deliberate action.
- Audit rows are prunable after 180 days (`lib/audit.ts`); a qualifier runs
  for days, so the invited record comfortably outlives the window, as today.
