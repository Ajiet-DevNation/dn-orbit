import type { Prisma } from "@prisma/client";
import { type NextRequest, NextResponse } from "next/server";
import { logAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { usesSecureCookies } from "@/lib/cookies";
import { db } from "@/lib/db";
import { registrationClosed } from "@/lib/event-order";
import {
  type EventAudience,
  parseFormSchema,
  validateSubmission,
} from "@/lib/forms";
import { SITE_URL, sendMail } from "@/lib/mail";
import { invalidatePublic, PUBLIC_TAG } from "@/lib/public-tags";
import { rateLimit, rateLimitKey, tooManyRequests } from "@/lib/rate-limit";
import { mailAllowed, rateLimitDb } from "@/lib/rate-limit-db";
import {
  type InsertOutcome,
  insertRegistration,
  isLockTimeout,
  newConfirmToken,
  PENDING_RESEND_MS,
  PENDING_TTL_MS,
  type RegistrationData,
} from "@/lib/register";
import { regCookieName, regCookieOptions } from "@/lib/registration-cookie";
import { confirmRegistrationMail } from "@/lib/registration-mail";
import { parseTeamConfig } from "@/lib/teams";
import { parseBody, registrationBodySchema } from "@/lib/validation";

type Params = { params: Promise<{ id: string }> };

const ANON_REGISTRATIONS_PER_IP_PER_HOUR = 60;

export async function POST(req: NextRequest, { params }: Params) {
  const { id: eventId } = await params;

  // Public-audience events accept registrations from anonymous callers, so this
  // is the app's most exposed write. Throttle before touching the database.
  // Signed-in callers are keyed by account. Anonymous ones by IP, with a higher
  // ceiling: a whole class registering from campus Wi-Fi shares one egress IP.
  const session = await auth();
  const limit = session
    ? rateLimit(
        rateLimitKey(req, "event-register", session.user.id),
        10,
        60_000,
      )
    : rateLimit(rateLimitKey(req, "event-register"), 30, 60_000);
  if (!limit.ok) return tooManyRequests(limit);

  const event = await db.event.findUnique({ where: { id: eventId } });
  if (!event)
    return NextResponse.json({ error: "Event not found" }, { status: 404 });
  if (event.reviewStatus !== "approved" || !event.isPublished)
    return NextResponse.json({ error: "Event not available" }, { status: 403 });

  const audience = event.audience as EventAudience;

  // Members-only events require an approved, signed-in member. The combined
  // members+AJIET tier doesn't gate on an account (AJIET students register by
  // USN), but a signed-in approved member still registers via their identity.
  const needsMemberCheck =
    audience === "members" || audience === "members_college";
  // One lookup answers both questions: approved? and which year (year 1 means
  // the account's ID is a roll number, not a USN).
  const member =
    needsMemberCheck && session
      ? await db.user.findUnique({
          where: { id: session.user.id },
          select: { status: true, year: true, branch: true },
        })
      : null;
  const approvedMember = member?.status === "approved";

  if (audience === "members") {
    if (!session)
      return NextResponse.json({ error: "Sign in required" }, { status: 401 });
    if (!approvedMember)
      return NextResponse.json({ error: "Pending approval" }, { status: 403 });
  }

  const isMember = approvedMember; // member path → locked identity, USN exempt

  // Deadline + capacity gates.
  if (registrationClosed(event))
    return NextResponse.json({ error: "Registration closed" }, { status: 409 });

  // Fast, non-authoritative pre-check: reject an obviously-full event before
  // doing validation work. The real, race-free guard runs under a row lock at
  // insert time (insertRegistration, lib/register.ts).
  if (event.capacity != null) {
    const count = await db.registration.count({ where: { eventId } });
    if (count >= event.capacity)
      return NextResponse.json({ error: "Event is full" }, { status: 409 });
  }

  // parseBody also requires the JSON content type: this route is open to
  // anonymous callers, and a cross-site text/plain form could otherwise make
  // visitors' browsers register addresses of an attacker's choosing.
  const parsed = await parseBody(req, registrationBodySchema);
  if (!parsed.ok)
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  const body = parsed.data;

  // One registration per account. The (eventId, email) key alone let a
  // signed-in user register again under other emails, and every attended row
  // counts toward their leaderboard event score.
  if (session) {
    const existing = await db.registration.findFirst({
      where: { eventId, userId: session.user.id },
      select: { id: true },
    });
    if (existing)
      return NextResponse.json(
        { error: "You are already registered for this event" },
        { status: 409 },
      );
  }

  // Members submit under their account identity (email locked server-side).
  const input =
    isMember && session
      ? {
          name: session.user.name ?? body.name,
          email: session.user.email ?? body.email,
          // Members' USN comes from their account, not the (lockable) form field.
          usn: session.user.usn ?? body.usn,
          responses: body.responses,
        }
      : body;

  const schema = parseFormSchema(event.formSchema);
  const result = validateSubmission({
    audience,
    isMember,
    schema,
    // A signed-in member's year comes from their account, never the form.
    year: isMember ? (member?.year ?? undefined) : body.year,
    // Same for the branch that locks a year-1 roll number's prefix.
    branch: isMember ? (member?.branch ?? undefined) : body.branch,
    input,
  });
  if (!result.ok) {
    return NextResponse.json(
      { error: "Validation failed", fields: result.errors },
      { status: 422 },
    );
  }

  // The in-memory limit above resets on every new serverless instance; this
  // one is shared, so a script can't fill a public event's seats with fakes.
  // Counted only for valid sign-ups. A class on one Wi-Fi IP still fits.
  if (!session) {
    const hourly = await rateLimitDb(
      rateLimitKey(req, "event-register-hour"),
      ANON_REGISTRATIONS_PER_IP_PER_HOUR,
      60 * 60_000,
    );
    if (!hourly.ok) return tooManyRequests(hourly);
  }

  // Team events: this is step 1 only (the registrant's details). Picking a
  // team is step 2, POST /api/events/[id]/team, so someone who stops halfway
  // comes back to the team step instead of a blank form.
  const teamConfig = parseTeamConfig(event.teamConfig);
  const data = {
    eventId,
    userId: session?.user.id ?? null,
    name: result.value.name,
    email: result.value.email,
    usn: result.value.usn ?? null,
    responses: result.value.responses as Prisma.InputJsonValue,
  };

  // Anonymous: nothing is saved until the address owner confirms by email.
  if (!session) return parkUntilConfirmed(event, data, teamConfig != null);

  let outcome: InsertOutcome;
  try {
    outcome = await insertRegistration(data, event.capacity, teamConfig);
  } catch (e) {
    if (isLockTimeout(e)) return busy();
    throw e;
  }
  if (!outcome.ok) {
    return NextResponse.json(
      { error: outcome.error, fields: outcome.fields },
      { status: 409 },
    );
  }
  // Cards show seat counts / FULL.
  invalidatePublic(PUBLIC_TAG.events);

  void logAudit({
    action: "registration.create",
    actorId: session.user.id,
    actorName: data.name,
    summary: `${data.name} registered for "${event.title}"`,
  });

  const res = NextResponse.json({ id: outcome.id }, { status: 201 });
  // Identifies this browser's registration: it's how the registrant comes
  // back to their team (or to the team step) instead of a blank form, and
  // what authorizes step 2. See lib/registration-cookie.ts.
  res.cookies.set(
    regCookieName(eventId),
    outcome.id,
    regCookieOptions(
      usesSecureCookies(
        req.nextUrl.protocol,
        req.headers.get("x-forwarded-proto"),
      ),
    ),
  );
  return res;
}

const busy = () =>
  NextResponse.json(
    { error: "Registration is busy right now — please retry in a moment." },
    { status: 503, headers: { "Retry-After": "3" } },
  );

/**
 * Anonymous sign-up: park it in pending_registrations and email a confirmation
 * link. It holds no seat and takes no email/USN until confirmed
 * (register/verify/actions.ts), so nobody can fill an event or block a
 * student with addresses they don't own.
 */
async function parkUntilConfirmed(
  event: { id: string; title: string },
  data: RegistrationData,
  isTeamEvent: boolean,
): Promise<Response> {
  const now = Date.now();
  // Expired links can never be used; clear them as we go (indexed).
  await db.pendingRegistration.deleteMany({
    where: { createdAt: { lt: new Date(now - PENDING_TTL_MS) } },
  });

  // Fail fast on what the confirmation would refuse anyway, so nobody waits
  // on an email that can't succeed. insertRegistration re-checks under the
  // lock when they confirm.
  const taken = await db.registration.findFirst({
    where: {
      eventId: event.id,
      OR: [
        { email: data.email },
        ...(isTeamEvent && data.usn
          ? [{ usn: { equals: data.usn, mode: "insensitive" as const } }]
          : []),
      ],
    },
    select: { email: true },
  });
  if (taken) {
    const usnClash = taken.email !== data.email;
    const error = usnClash
      ? "This USN is already registered for this event"
      : "This email is already registered for this event";
    return NextResponse.json(
      { error, fields: usnClash ? { usn: error } : undefined },
      { status: 409 },
    );
  }

  const fields = {
    name: data.name,
    usn: data.usn,
    responses: data.responses,
  };

  // Signed up again within a few minutes (a fix, a double click): keep the
  // link already sent, update what it will register, and send no more mail.
  // This also caps mail to any one address at one per event per window.
  const recent = await db.pendingRegistration.findFirst({
    where: {
      eventId: event.id,
      email: data.email,
      createdAt: { gt: new Date(now - PENDING_RESEND_MS) },
    },
    select: { id: true },
  });
  if (recent) {
    await db.pendingRegistration.update({
      where: { id: recent.id },
      data: fields,
    });
    return NextResponse.json({ pending: true }, { status: 202 });
  }

  const mail = await mailAllowed(data.email);
  if (!mail.ok) return tooManyRequests(mail);

  const { token, hash } = newConfirmToken();
  const pending = await db.pendingRegistration.create({
    data: { ...fields, eventId: event.id, email: data.email, tokenHash: hash },
    select: { id: true },
  });
  const sent = await sendMail({
    to: data.email,
    ...confirmRegistrationMail({
      name: data.name,
      eventTitle: event.title,
      // Always the canonical site, never the request's Host header: that
      // would let a forged Host put the token in a link to another domain.
      url: `${SITE_URL}/events/${event.id}/register/verify?token=${token}`,
    }),
  });
  if (!sent) {
    await db.pendingRegistration.delete({ where: { id: pending.id } });
    return NextResponse.json(
      { error: "Couldn't send the confirmation email. Try again." },
      { status: 502 },
    );
  }
  return NextResponse.json({ pending: true }, { status: 202 });
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const session = await auth();
  if (!session)
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  const { id: eventId } = await params;
  const where = { eventId, userId: session.user.id };
  const teamIds = (
    await db.registration.findMany({ where, select: { teamId: true } })
  ).flatMap((r) => (r.teamId ? [r.teamId] : []));

  if (teamIds.length === 0) {
    await db.registration.deleteMany({ where });
  } else {
    // Leaving a team: drop the team too once nobody is left in it, under the
    // same event lock as register so a join can't land in a team being deleted.
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM events WHERE id = ${eventId} FOR UPDATE`;
      await tx.registration.deleteMany({ where });
      await tx.eventTeam.deleteMany({
        where: { id: { in: teamIds }, members: { none: {} } },
      });
    });
  }
  // Cards show seat counts.
  invalidatePublic(PUBLIC_TAG.events);
  const res = NextResponse.json({ success: true });
  res.cookies.delete(regCookieName(eventId));
  return res;
}
