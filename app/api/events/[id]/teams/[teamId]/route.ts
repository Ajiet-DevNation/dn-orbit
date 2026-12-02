// Shortlisting on a team event (lib/teams.ts). PATCH sets or undoes the
// organizers' decision on a team and emails every member; POST resends to the
// members that email didn't reach.

import { NextResponse } from "next/server";
import { canManageEventRoster } from "@/lib/access";
import { logAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatEventDateLong, formatEventTime } from "@/lib/event-format";
import { SITE_URL, sendMail } from "@/lib/mail";
import { invalidatePublic, PUBLIC_TAG } from "@/lib/public-tags";
import { rateLimitDb } from "@/lib/rate-limit-db";
import { isLockTimeout } from "@/lib/register";
import { teamDecisionMail } from "@/lib/team-mail";
import {
  decisionError,
  parseTeamConfig,
  TEAM_DECISION_LABEL,
  type TeamDecision,
} from "@/lib/teams";
import {
  parseBody,
  teamDecisionSchema,
  teamResendSchema,
} from "@/lib/validation";

type Params = { params: Promise<{ id: string; teamId: string }> };

// The response waits for the emails, so it can say how many went out.
export const maxDuration = 60;

/** Sent at once: a full CTF team, and under Gmail's connection limit. */
const MAIL_BATCH = 6;
/** One send run per decision at a time; as long as a run can last. */
const SEND_WINDOW_MS = maxDuration * 1000;

const fail = (status: number, error: string, headers?: HeadersInit) =>
  NextResponse.json({ error }, { status, headers });

/** The signed-in admin, or the response to refuse with. Admins only, like
 *  attendance: an organizer could otherwise pick their own friends. */
async function requireAdmin(eventId: string) {
  const session = await auth();
  const access = await canManageEventRoster(eventId, session?.user);
  if (!access.ok)
    return {
      refusal: fail(
        access.status,
        access.status === 404
          ? "Event not found"
          : access.status === 401
            ? "Unauthenticated"
            : "Forbidden",
      ),
    };
  if (!access.isAdmin || !session) return { refusal: fail(403, "Forbidden") };
  return { user: session.user };
}

/** Takes the send slot for this decision, so two runs can't email one person
 *  twice. Null when taken, else the seconds until it frees up. */
async function sendSlotBusyFor(teamId: string, decidedAt: Date) {
  const slot = await rateLimitDb(
    `team-mail:${teamId}:${decidedAt.getTime()}`,
    1,
    SEND_WINDOW_MS,
  );
  return slot.ok ? null : slot.retryAfterSeconds;
}

type Team = {
  id: string;
  name: string;
  event: {
    id: string;
    title: string;
    eventDate: Date;
    location: string | null;
  };
};

/** Emails the decision to each member who hasn't had it yet. Never throws for
 *  one bad address: that member stays unmarked and can be resent to. */
async function emailMembers(
  team: Team,
  decision: TeamDecision,
  /** Doubles as the decision's version: every change gets a new one. */
  decidedAt: Date,
) {
  const members = await db.registration.findMany({
    where: { teamId: team.id },
    orderBy: { registeredAt: "asc" },
    select: { id: true, name: true, email: true, decisionEmailedAt: true },
  });
  const names = members.map((m) => m.name);
  const due = members.filter((m) => !m.decisionEmailedAt);
  // Matches only while this exact decision still stands.
  const current = { id: team.id, decidedAt };

  let emailed = 0;
  for (let at = 0; at < due.length; at += MAIL_BATCH) {
    // Changed by another admin mid-send: their run emails the new decision.
    if (at > 0 && (await db.eventTeam.count({ where: current })) === 0) break;
    const sent = await Promise.all(
      due.slice(at, at + MAIL_BATCH).map(async (m) => {
        const ok = await sendMail({
          to: m.email,
          ...teamDecisionMail({
            name: m.name,
            decision,
            eventTitle: team.event.title,
            date: formatEventDateLong(team.event.eventDate),
            time: formatEventTime(team.event.eventDate),
            location: team.event.location,
            eventUrl: `${SITE_URL}/events/${team.event.id}/register`,
            teamName: team.name,
            members: names,
          }),
        });
        if (!ok) return false;
        try {
          await db.registration.updateMany({
            where: { id: m.id, team: current },
            data: { decisionEmailedAt: new Date() },
          });
        } catch (error) {
          // It was delivered; the worst case is a second copy on a resend.
          console.error("Team decision email sent but not recorded:", error);
        }
        return true;
      }),
    );
    emailed += sent.filter(Boolean).length;
  }
  return { emailed, failed: due.length - emailed };
}

const emailNote = (r: { emailed: number; failed: number }) =>
  `(${r.emailed} emailed${r.failed ? `, ${r.failed} failed` : ""})`;

export async function PATCH(req: Request, { params }: Params) {
  const { id: eventId, teamId } = await params;
  const admin = await requireAdmin(eventId);
  if ("refusal" in admin) return admin.refusal;

  const parsed = await parseBody(req, teamDecisionSchema);
  if (!parsed.ok) return fail(400, parsed.error);
  const { decision, current } = parsed.data;

  const decidedAt = decision ? new Date() : null;
  let outcome: { refusal: Response } | { team: Team };
  try {
    outcome = await db.$transaction(
      async (tx) => {
        // The lock joins take: nobody can slip into a team being decided, and
        // two admins can't both decide it.
        await tx.$queryRaw`SELECT id FROM events WHERE id = ${eventId} FOR UPDATE`;
        // Scoped by event so an id from another event can't be changed here.
        const team = await tx.eventTeam.findFirst({
          where: { id: teamId, eventId },
          select: {
            id: true,
            name: true,
            decision: true,
            _count: { select: { members: true } },
            event: {
              select: {
                id: true,
                title: true,
                eventDate: true,
                location: true,
                teamConfig: true,
              },
            },
          },
        });
        const config = parseTeamConfig(team?.event.teamConfig);
        if (!team || !config) return { refusal: fail(404, "Team not found") };
        if (team.decision !== current)
          return {
            refusal: fail(
              409,
              `Another admin already changed "${team.name}". It is now ${team.decision ? TEAM_DECISION_LABEL[team.decision].toLowerCase() : "undecided"}.`,
            ),
          };
        const blocked = decisionError(decision, team._count.members, config);
        if (blocked) return { refusal: fail(409, blocked) };

        await tx.eventTeam.update({
          where: { id: teamId },
          data: { decision, decidedAt },
        });
        await tx.registration.updateMany({
          where: { teamId },
          data: { decisionEmailedAt: null },
        });
        return { team };
      },
      { maxWait: 5_000, timeout: 10_000 },
    );
  } catch (e) {
    if (isLockTimeout(e))
      return fail(503, "This event is busy right now. Retry in a moment.", {
        "Retry-After": "3",
      });
    throw e;
  }
  if ("refusal" in outcome) return outcome.refusal;
  const { team } = outcome;

  // A decided team counts as closed to joins on the event cards.
  invalidatePublic(PUBLIC_TAG.events);

  let result = { emailed: 0, failed: 0 };
  if (decision && decidedAt) {
    await sendSlotBusyFor(teamId, decidedAt);
    result = await emailMembers(team, decision, decidedAt);
  }
  void logAudit({
    action: `team.${decision === "shortlisted" ? "shortlist" : decision ? "waitlist" : "undecide"}`,
    actorId: admin.user.id,
    actorName: admin.user.name,
    summary: decision
      ? `${decision === "shortlisted" ? "Shortlisted" : "Waitlisted"} team "${team.name}" for "${team.event.title}" ${emailNote(result)}`
      : `Undid the decision on team "${team.name}" for "${team.event.title}"`,
  });
  return NextResponse.json({ decision, ...result });
}

export async function POST(req: Request, { params }: Params) {
  const { id: eventId, teamId } = await params;
  const admin = await requireAdmin(eventId);
  if ("refusal" in admin) return admin.refusal;

  const parsed = await parseBody(req, teamResendSchema);
  if (!parsed.ok) return fail(400, parsed.error);

  const team = await db.eventTeam.findFirst({
    where: { id: teamId, eventId },
    select: {
      id: true,
      name: true,
      decision: true,
      decidedAt: true,
      event: {
        select: { id: true, title: true, eventDate: true, location: true },
      },
    },
  });
  if (!team) return fail(404, "Team not found");
  const { decision, decidedAt } = team;
  if (!decision || !decidedAt || decision !== parsed.data.decision)
    return fail(409, `Another admin already changed "${team.name}".`);

  const busyFor = await sendSlotBusyFor(teamId, decidedAt);
  if (busyFor != null)
    return fail(
      429,
      `Emails to this team were sent a moment ago. Try again in ${busyFor}s.`,
      { "Retry-After": String(busyFor) },
    );

  const result = await emailMembers(team, decision, decidedAt);
  void logAudit({
    action: "team.resend",
    actorId: admin.user.id,
    actorName: admin.user.name,
    summary: `Resent the ${TEAM_DECISION_LABEL[decision].toLowerCase()} email to team "${team.name}" for "${team.event.title}" ${emailNote(result)}`,
  });
  return NextResponse.json({ decision, ...result });
}
