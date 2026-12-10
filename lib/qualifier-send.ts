// The qualifier's emails sent from the admin panel: the invite (with the
// team's password), a sample of the result emails, and the "not picked"
// email to teams the results left out. Real sends skip test
// teams; test sends reach only test teams and say [TEST] in the subject.
// Shared with scripts/emailQualifierInvite.ts, so the button and the script
// agree on who has been invited. The same single-member send also backs
// sendAutoInvite: while the qualifier is open, a registrant is emailed the
// moment they create or join a team, with no button press.
// No mailAllowed here: that cap (5 a day per inbox) guards public forms. An
// admin send is bounded by the member list (the auto-send by one member per
// join), and under it a member who had registration and play-link mail that
// day would silently miss the invite.

import { db } from "./db";
import { formatEventDateLong, formatEventTime } from "./event-format";
import { SITE_URL, sendMail } from "./mail";
import {
  notSelectedTeams,
  proposeShortlist,
  qualifierSecret,
  rankTeams,
  standingOf,
  teamPassword,
} from "./qualifier";
import { windowState } from "./qualifier-locks";
import {
  qualifierInviteMail,
  qualifierNotSelectedMail,
} from "./qualifier-mail";
import { loadResults, resultsOut } from "./qualifier-results";
import { rateLimitDb } from "./rate-limit-db";
import { teamDecisionMail } from "./team-mail";
import { parseTeamConfig, type TeamDecision } from "./teams";

/** Audit action of a sent invite; its summary names the registration and
 *  the team it was invited to (the invite carries that team's password, so
 *  a recreated team needs a fresh invite). */
export const INVITE_ACTION = "qualifier.invite.pass";
export const inviteSummary = (registrationId: string, teamId: string) =>
  `Qualifier invite sent to registration ${registrationId} for team ${teamId}`;
const INVITED_RE =
  /^Qualifier invite sent to registration ([0-9a-f-]{36})(?: for team ([0-9a-f-]{36}))?$/;
/** The registration (and, in rows written after the team was recorded, the
 *  team) an invite audit row names, or null for any other summary. Rows
 *  from before the team was recorded parse with `teamId: null`. */
export function parseInviteSummary(summary: string): {
  registrationId: string;
  teamId: string | null;
} | null {
  const m = INVITED_RE.exec(summary);
  return m ? { registrationId: m[1], teamId: m[2] ?? null } : null;
}

/** Invites already sent, read back from the audit rows sends leave.
 *  `teams` holds `registrationId:teamId` pairs (new rows); `legacy` holds
 *  registration ids from rows written before summaries named the team —
 *  those people were invited, for whichever team they were in then. */
export interface InvitedLog {
  teams: Set<string>;
  legacy: Set<string>;
}

/** Whether this registration already has its invite for this team
 *  (or, on a legacy row, for any team). */
export function hasInvite(
  log: InvitedLog,
  registrationId: string,
  teamId: string | null,
): boolean {
  return (
    log.legacy.has(registrationId) ||
    (teamId != null && log.teams.has(`${registrationId}:${teamId}`))
  );
}

/** Invites sent per request: well inside a function's time limit. */
export const INVITE_BATCH = 5;
// Holds a member+team while one request emails them, so two senders at
// once can't both send the same invite. Per team as well as per member: a
// leader who deletes and recreates their team must not be held by the old
// team's invite. Longer than a request can run.
const SEND_HOLD_MS = 2 * 60_000;
/** The send-hold key for one member's invite to one team. */
export const inviteHoldKey = (registrationId: string, teamId: string) =>
  `qual-invite-send:${registrationId}:${teamId}`;

export type SendMode = "test" | "real";
export const testSubject = (subject: string) => `[TEST] ${subject}`;

const IST = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

export interface InviteQualifier {
  eventId: string;
  startsAt: Date;
  endsAt: Date;
  seats: number;
  event: { title: string; eventDate: Date; location: string | null };
}

export interface Member {
  id: string;
  name: string;
  email: string;
  team: { id: string; name: string; isTest?: boolean } | null;
}

/** The invite one member gets, with their team's password. */
export function inviteFor(q: InviteQualifier, m: Member, key: string) {
  return qualifierInviteMail({
    name: m.name,
    teamName: m.team?.name ?? "",
    eventTitle: q.event.title,
    windowLabel: `${IST.format(q.startsAt)} to ${IST.format(q.endsAt)} IST`,
    eventLabel: [
      formatEventDateLong(q.event.eventDate),
      formatEventTime(q.event.eventDate),
      q.event.location,
    ]
      .filter(Boolean)
      .join(" · "),
    seats: q.seats,
    url: `${SITE_URL}/ctf/qualifier`,
    password: m.team ? teamPassword(key, m.team.id) : "",
  });
}

/** Team members of real teams, or of test teams, in sign-up order. */
export function teamMembers(eventId: string, test: boolean) {
  return db.registration.findMany({
    where: { eventId, team: { isTest: test } },
    orderBy: { registeredAt: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      team: { select: { id: true, name: true } },
    },
  });
}

/** Invites already sent, from the audit rows sends leave. */
export async function invitedLog(): Promise<InvitedLog> {
  const rows = await db.auditLog.findMany({
    where: { action: INVITE_ACTION },
    select: { summary: true },
  });
  const log: InvitedLog = { teams: new Set(), legacy: new Set() };
  for (const r of rows) {
    const parsed = parseInviteSummary(r.summary);
    if (!parsed) continue;
    if (parsed.teamId)
      log.teams.add(`${parsed.registrationId}:${parsed.teamId}`);
    else log.legacy.add(parsed.registrationId);
  }
  return log;
}

export interface SendResult {
  sent: number;
  /** Couldn't be emailed now: a mail error, or another admin's send
   *  holding them. Pressing again retries them. */
  failed: number;
  /** Real sends: members still to invite after this batch. */
  remaining: number;
}

/** Email one member their invite and mark it sent (audit row + the log
 *  passed in), under the per-member send hold so two senders can't both
 *  mail them. Assumes the caller already checked `hasInvite`. Returns
 *  whether the mail went; on any failure nothing is marked, so pressing
 *  the admin button again retries exactly this member. */
export async function sendInviteToMember(
  q: InviteQualifier,
  m: Member,
  actor: { id: string | null; name: string | null },
  invited: InvitedLog,
  key = qualifierSecret(),
): Promise<boolean> {
  // A teamless member has no team password to send.
  if (!m.team) return false;
  const team = m.team;
  const hold = await rateLimitDb(inviteHoldKey(m.id, team.id), 1, SEND_HOLD_MS);
  if (!hold.ok) return false;
  if (!(await sendMail({ to: m.email, ...inviteFor(q, m, key) }))) return false;
  await db.auditLog.create({
    data: {
      action: INVITE_ACTION,
      summary: inviteSummary(m.id, team.id),
      actorId: actor.id,
      actorName: actor.name,
    },
  });
  invited.teams.add(`${m.id}:${team.id}`);
  return true;
}

/** Real invites: the next batch of members not invited yet, each marked
 *  once its email goes. Safe to run again: nobody is emailed twice. */
export async function sendRealInvites(
  q: InviteQualifier,
  actor: { id: string | null; name: string | null },
  limit = INVITE_BATCH,
): Promise<SendResult> {
  const [members, done] = await Promise.all([
    teamMembers(q.eventId, false),
    invitedLog(),
  ]);
  const due = members.filter((m) => !hasInvite(done, m.id, m.team?.id ?? null));
  // Read once up front, as before: a missing secret fails the whole send
  // before anybody is emailed, rather than mid-batch.
  const key = qualifierSecret();
  let sent = 0;
  let failed = 0;
  for (const m of due.slice(0, limit)) {
    if (await sendInviteToMember(q, m, actor, done, key)) sent++;
    else failed++;
  }
  return { sent, failed, remaining: due.length - sent };
}

/** Should this member be emailed their invite right now, without an admin
 *  pressing anything? Only while the qualifier is open, only for real
 *  teams, and only if this (registration, team) hasn't been invited. */
export function autoInviteDue(args: {
  qualifier: { startsAt: Date; endsAt: Date } | null;
  isTestTeam: boolean;
  invited: InvitedLog;
  registrationId: string;
  teamId: string;
  now?: Date;
}): boolean {
  return (
    args.qualifier != null &&
    !args.isTestTeam &&
    windowState(args.qualifier, args.now ?? new Date()) === "open" &&
    !hasInvite(args.invited, args.registrationId, args.teamId)
  );
}

/** The auto-send behind team create/join: email this one member their
 *  invite if their event's qualifier is open and they don't have it yet.
 *  Best-effort by design — the team is already saved by the time this
 *  runs, so any failure is logged and swallowed, leaving the member
 *  un-marked for the admin button to retry. Never throws. */
export async function sendAutoInvite(
  eventId: string,
  member: Member,
  actor: { id: string | null; name: string | null },
): Promise<void> {
  try {
    if (!member.team) return;
    const team = member.team;
    const q = await db.qualifier.findUnique({
      where: { eventId },
      include: {
        event: { select: { title: true, eventDate: true, location: true } },
      },
    });
    if (!q) return;
    const invited = await invitedLog();
    if (
      !autoInviteDue({
        qualifier: q,
        isTestTeam: team.isTest ?? false,
        invited,
        registrationId: member.id,
        teamId: team.id,
      })
    )
      return;
    await sendInviteToMember(q, member, actor, invited);
  } catch (error) {
    console.error("Qualifier auto-invite skipped:", error);
  }
}

/** Test sends: every test-team member gets the mails `build` makes, marked
 *  [TEST]. Nothing is recorded, so they can be sent again. */
async function sendToTestTeams(
  members: Member[],
  build: (m: Member) => { subject: string; text: string; html: string }[],
): Promise<SendResult> {
  let sent = 0;
  let failed = 0;
  for (const m of members)
    for (const mail of build(m)) {
      const ok = await sendMail({
        to: m.email,
        ...mail,
        subject: testSubject(mail.subject),
      });
      if (ok) sent++;
      else failed++;
    }
  return { sent, failed, remaining: 0 };
}

export async function sendTestInvites(q: InviteQualifier) {
  const key = qualifierSecret();
  return sendToTestTeams(await teamMembers(q.eventId, true), (m) => [
    inviteFor(q, m, key),
  ]);
}

/** Both result emails, as a test team's members would get each one. */
export async function sendTestResults(q: InviteQualifier) {
  const members = await teamMembers(q.eventId, true);
  const names = new Map<string, string[]>();
  for (const m of members)
    if (m.team) names.set(m.team.id, [...(names.get(m.team.id) ?? []), m.name]);
  const mail = (m: Member, decision: TeamDecision) =>
    teamDecisionMail({
      name: m.name,
      decision,
      eventTitle: q.event.title,
      date: formatEventDateLong(q.event.eventDate),
      time: formatEventTime(q.event.eventDate),
      location: q.event.location,
      eventUrl: `${SITE_URL}/events/${q.eventId}/register`,
      teamName: m.team?.name ?? "",
      members: m.team ? (names.get(m.team.id) ?? []) : [],
    });
  return sendToTestTeams(members, (m) => [
    mail(m, "shortlisted"),
    mail(m, "waitlisted"),
  ]);
}

// ── "Not picked": teams the results left out ───────────────────────────────

/** Audit action of a sent "not picked" email; like invites, its summary
 *  names the registration and team, so nobody gets it twice. */
export const NOT_SELECTED_ACTION = "qualifier.results.not-selected";
export const notSelectedSummary = (registrationId: string, teamId: string) =>
  `Not-picked email sent to registration ${registrationId} for team ${teamId}`;
const NOT_SELECTED_RE =
  /^Not-picked email sent to registration ([0-9a-f-]{36}) for team ([0-9a-f-]{36})$/;
/** The `registrationId:teamId` a "not picked" audit row names, or null for
 *  any other summary. */
export function parseNotSelectedSummary(summary: string): string | null {
  const m = NOT_SELECTED_RE.exec(summary);
  return m ? `${m[1]}:${m[2]}` : null;
}

/** `registrationId:teamId` pairs already sent the "not picked" email. */
export async function notSelectedLog(): Promise<Set<string>> {
  const rows = await db.auditLog.findMany({
    where: { action: NOT_SELECTED_ACTION },
    select: { summary: true },
  });
  const sent = new Set<string>();
  for (const r of rows) {
    const key = parseNotSelectedSummary(r.summary);
    if (key) sent.add(key);
  }
  return sent;
}

const notSelectedUrl = `${SITE_URL}/ctf/shortlisted`;

function notSelectedFor(
  q: InviteQualifier,
  m: Member,
  standing: { rank: number; score: number } | null,
) {
  return qualifierNotSelectedMail({
    name: m.name,
    teamName: m.team?.name ?? "",
    eventTitle: q.event.title,
    standing,
    url: notSelectedUrl,
  });
}

/** Real "not picked" emails: the next batch of members of teams the results
 *  left out (lib/qualifier.ts notSelectedTeams), each marked once its email
 *  goes. Null before the results are out, so nobody is told they missed out
 *  while the shortlist can still change. Safe to run again: nobody is
 *  emailed twice. */
export async function sendRealNotSelected(
  q: InviteQualifier,
  actor: { id: string | null; name: string | null },
  limit = INVITE_BATCH,
): Promise<SendResult | null> {
  const [event, loaded, members, done] = await Promise.all([
    db.event.findUnique({
      where: { id: q.eventId },
      select: { teamConfig: true },
    }),
    loadResults(q.eventId),
    teamMembers(q.eventId, false),
    notSelectedLog(),
  ]);
  const config = parseTeamConfig(event?.teamConfig);
  if (!config || !resultsOut(q, loaded)) return null;
  const real = rankTeams(loaded.filter((t) => !t.isTest));
  const out = new Map(
    notSelectedTeams(real, proposeShortlist(real, q.seats, config.minSize)).map(
      (t) => [t.id, standingOf(t)],
    ),
  );
  const due = members.flatMap(({ team, ...m }) =>
    team && out.has(team.id) && !done.has(`${m.id}:${team.id}`)
      ? [{ ...m, team }]
      : [],
  );
  let sent = 0;
  let failed = 0;
  for (const m of due.slice(0, limit)) {
    const { team } = m;
    const hold = await rateLimitDb(
      `qual-not-selected-send:${m.id}:${team.id}`,
      1,
      SEND_HOLD_MS,
    );
    if (
      !hold.ok ||
      !(await sendMail({
        to: m.email,
        ...notSelectedFor(q, m, out.get(team.id) ?? null),
      }))
    ) {
      failed++;
      continue;
    }
    await db.auditLog.create({
      data: {
        action: NOT_SELECTED_ACTION,
        summary: notSelectedSummary(m.id, team.id),
        actorId: actor.id,
        actorName: actor.name,
      },
    });
    sent++;
  }
  return { sent, failed, remaining: due.length - sent };
}

/** The "not picked" email as each test-team member would get it, with their
 *  team's place among the test teams. */
export async function sendTestNotSelected(q: InviteQualifier) {
  const [members, loaded] = await Promise.all([
    teamMembers(q.eventId, true),
    loadResults(q.eventId),
  ]);
  const standing = new Map(
    rankTeams(loaded.filter((t) => t.isTest)).map((t) => [t.id, standingOf(t)]),
  );
  return sendToTestTeams(members, (m) => [
    notSelectedFor(q, m, (m.team && standing.get(m.team.id)) ?? null),
  ]);
}
