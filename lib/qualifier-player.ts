// Who is playing the qualifier: the registration this browser made for the
// qualifier's event (the registration cookie) or the signed-in account's, and
// its team. Shared by the /ctf/qualifier pages and API routes.

import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "./auth";
import { db } from "./db";
import { passProofOk, qualifierSecret } from "./qualifier";
import { teamWindowState, type WindowState } from "./qualifier-locks";
import {
  myRegistrationWhere,
  parseRegCookie,
  regCookieName,
} from "./registration-cookie";
import { canAccessAdmin } from "./roles";
import { parseTeamConfig, type TeamConfig } from "./teams";

export interface QualifierInfo {
  eventId: string;
  eventTitle: string;
  startsAt: Date;
  endsAt: Date;
  seats: number;
  locks: number[];
  teamConfig: TeamConfig;
  testStartsAt: Date | null;
  testEndsAt: Date | null;
}

// Every page and API call needs the qualifier row, and it only changes when
// an admin saves a window. Holding it a few seconds per server instance saves
// a database trip on each terminal command, guess and orrery frame.
// ponytail: per-instance TTL, a save shows within QUALIFIER_TTL_MS; use a
// shared cache with tags if that delay ever matters.
const QUALIFIER_TTL_MS = 10_000;
let held: { at: number; q: Promise<QualifierInfo | null> } | null = null;

/** The live qualifier (one at a time), or null when none is set up or its
 *  event isn't public. Up to QUALIFIER_TTL_MS old. */
export function currentQualifier(): Promise<QualifierInfo | null> {
  if (held && Date.now() - held.at < QUALIFIER_TTL_MS) return held.q;
  const q = loadQualifier();
  held = { at: Date.now(), q };
  // A failed read must not stick for the whole TTL.
  q.catch(() => {
    if (held?.q === q) held = null;
  });
  return q;
}

async function loadQualifier(): Promise<QualifierInfo | null> {
  const q = await db.qualifier.findFirst({
    orderBy: { startsAt: "desc" },
    include: {
      event: {
        select: {
          title: true,
          teamConfig: true,
          isPublished: true,
          reviewStatus: true,
        },
      },
    },
  });
  if (!q?.event.isPublished || q.event.reviewStatus !== "approved") return null;
  const teamConfig = parseTeamConfig(q.event.teamConfig);
  if (!teamConfig) return null;
  return {
    eventId: q.eventId,
    eventTitle: q.event.title,
    startsAt: q.startsAt,
    endsAt: q.endsAt,
    seats: q.seats,
    locks: q.locks,
    teamConfig,
    testStartsAt: q.testStartsAt,
    testEndsAt: q.testEndsAt,
  };
}

export interface Player {
  registrationId: string;
  name: string;
  team: { id: string; name: string; size: number; isTest: boolean } | null;
  /** This device gave the team password (lib/qualifier.ts teamPassword). */
  unlocked: boolean;
}

/** One cookie per event: proof this device typed the team password. */
export const passCookieName = (eventId: string) => `orbit_qpass_${eventId}`;

export function passCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: 30 * 24 * 60 * 60,
  };
}

export async function currentPlayer(eventId: string): Promise<Player | null> {
  const session = await auth();
  const jar = await cookies();
  const where = myRegistrationWhere(
    eventId,
    parseRegCookie(jar.get(regCookieName(eventId))?.value),
    session?.user.id,
  );
  if (!where) return null;
  const reg = await db.registration.findFirst({
    where,
    select: {
      id: true,
      name: true,
      team: {
        select: {
          id: true,
          name: true,
          isTest: true,
          _count: { select: { members: true } },
        },
      },
    },
  });
  if (!reg) return null;
  return {
    registrationId: reg.id,
    name: reg.name,
    team: reg.team
      ? {
          id: reg.team.id,
          name: reg.team.name,
          size: reg.team._count.members,
          isTest: reg.team.isTest,
        }
      : null,
    unlocked:
      !!reg.team &&
      passProofOk(
        qualifierSecret(),
        reg.team.id,
        jar.get(passCookieName(eventId))?.value,
      ),
  };
}

/** Signed-in admin (`canAccessAdmin` role, re-synced live by `auth()`): may
 *  spectate the board without a team or team password. Returns the user id
 *  (for rate limiting) or null. Players keep the password gate. */
export async function boardAdminId(): Promise<string | null> {
  const session = await auth();
  const id = session?.user?.id;
  return id && canAccessAdmin(session?.user?.role) ? id : null;
}

export type PlayContext = {
  q: QualifierInfo;
  player: Player & { team: NonNullable<Player["team"]> };
  state: WindowState;
};

const refuse = (status: number, error: string) =>
  NextResponse.json({ error }, { status });

/** For API routes: the qualifier and a player in a team, during the window
 *  (or after it, when `allowClosed`). Otherwise the response to send. */
export async function playContext(
  opts: { allowClosed?: boolean } = {},
): Promise<{ ok: true; ctx: PlayContext } | { ok: false; res: Response }> {
  const q = await currentQualifier();
  if (!q) return { ok: false, res: refuse(404, "No qualifier is running") };
  const player = await currentPlayer(q.eventId);
  if (!player)
    return {
      ok: false,
      res: refuse(401, "We don't know this device. Open the play link first."),
    };
  if (!player.team)
    return { ok: false, res: refuse(403, "You're not in a team") };
  // A test team plays in its own window (lib/qualifier-locks.ts teamWindow).
  const state = teamWindowState(q, player.team.isTest);
  if (state === "before")
    return { ok: false, res: refuse(403, "The qualifier hasn't started") };
  if (state === "closed" && !opts.allowClosed)
    return { ok: false, res: refuse(403, "The qualifier is over") };
  if (!player.unlocked)
    return {
      ok: false,
      res: refuse(403, "Enter your team password on the qualifier page first"),
    };
  return {
    ok: true,
    ctx: { q, player: { ...player, team: player.team }, state },
  };
}

/** True when lock `n` is live in this qualifier. */
export const lockLive = (q: QualifierInfo, n: number) => q.locks.includes(n);
