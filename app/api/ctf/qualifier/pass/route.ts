// The team password from the invite email: a right one marks this device with
// a cookie that lib/qualifier-player.ts checks on every page and API route.

import { type NextRequest, NextResponse } from "next/server";
import { usesSecureCookies } from "@/lib/cookies";
import { passProof, passwordMatches, qualifierSecret } from "@/lib/qualifier";
import {
  currentPlayer,
  currentQualifier,
  passCookieName,
  passCookieOptions,
} from "@/lib/qualifier-player";
import { rateLimit, rateLimitKey, tooManyRequests } from "@/lib/rate-limit";
import { rateLimitDb } from "@/lib/rate-limit-db";
import { parseBody, qualifierPassSchema } from "@/lib/validation";

const TRIES_WINDOW_MS = 10 * 60_000;

export async function POST(req: NextRequest) {
  // Per IP, loose: a hostel's teams share one IP. The per-team cap below is
  // the real guard.
  const limit = rateLimit(rateLimitKey(req, "qual-pass"), 60, TRIES_WINDOW_MS);
  if (!limit.ok) return tooManyRequests(limit);

  const q = await currentQualifier();
  if (!q)
    return NextResponse.json(
      { error: "No qualifier is running" },
      { status: 404 },
    );
  const player = await currentPlayer(q.eventId);
  if (!player?.team)
    return NextResponse.json(
      { error: "We don't know this device. Open the play link first." },
      { status: 401 },
    );
  const parsed = await parseBody(req, qualifierPassSchema);
  if (!parsed.ok)
    return NextResponse.json(
      { error: "Enter your team password" },
      { status: 400 },
    );

  // Per team, shared across instances. Right answers count too (one per
  // device), so leave room for a big team's typos at the start.
  const tries = await rateLimitDb(
    `qual-pass:${player.team.id}`,
    20,
    TRIES_WINDOW_MS,
  );
  if (!tries.ok) return tooManyRequests(tries);

  const key = qualifierSecret();
  if (!passwordMatches(key, player.team.id, parsed.data.password))
    return NextResponse.json(
      { error: "VAULT: WRONG PASSWORD. Check your invite email." },
      { status: 422 },
    );

  const res = NextResponse.json({ ok: true });
  res.cookies.set(
    passCookieName(q.eventId),
    passProof(key, player.team.id),
    passCookieOptions(
      usesSecureCookies(
        req.nextUrl.protocol,
        req.headers.get("x-forwarded-proto"),
      ),
    ),
  );
  return res;
}
