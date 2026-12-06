// Check a lock's answer and record the capture for the player's team.

import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { answerFor, answerMatches, qualifierSecret } from "@/lib/qualifier";
import { type LockNo, lockByNo } from "@/lib/qualifier-locks";
import { lockLive, playContext } from "@/lib/qualifier-player";
import { tooManyRequests } from "@/lib/rate-limit";
import { rateLimitDb } from "@/lib/rate-limit-db";
import { parseBody, qualifierSubmitSchema } from "@/lib/validation";

// Wrong answers are free, so these stop guessing. The hourly cap matters
// for lock 4, a number: 40 an hour over the whole window covers about 2% of
// the smallest answer range.
const TRIES_PER_MINUTE = 10;
const TRIES_PER_HOUR = 40;

export async function POST(req: Request) {
  const play = await playContext();
  if (!play.ok) return play.res;
  const { q, player } = play.ctx;

  const parsed = await parseBody(req, qualifierSubmitSchema);
  if (!parsed.ok)
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  const lock = lockByNo(parsed.data.lock);
  if (!lock || !lockLive(q, lock.n))
    return NextResponse.json({ error: "No such lock" }, { status: 404 });

  for (const [label, tries, ms] of [
    ["min", TRIES_PER_MINUTE, 60_000],
    ["hour", TRIES_PER_HOUR, 60 * 60_000],
  ] as const) {
    const limit = await rateLimitDb(
      `qual-submit-${label}:${player.team.id}:${lock.n}`,
      tries,
      ms,
    );
    if (!limit.ok) return tooManyRequests(limit);
  }

  const expected = answerFor(
    qualifierSecret(),
    player.team.id,
    lock.n as LockNo,
  );
  if (!answerMatches(expected, parsed.data.answer))
    return NextResponse.json(
      { error: "ACCESS DENIED. VAULT IS NOT IMPRESSED." },
      { status: 422 },
    );

  try {
    await db.qualifierSolve.create({
      data: {
        teamId: player.team.id,
        lock: lock.n,
        points: lock.points,
        solvedById: player.registrationId,
      },
    });
  } catch (e) {
    // A teammate got there first: still a success for this player.
    if (
      !(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
    )
      throw e;
    return NextResponse.json({ ok: true, already: true });
  }
  return NextResponse.json({ ok: true, points: lock.points });
}
