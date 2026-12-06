// Take a lock's hint. It costs points once, whether or not the lock is
// captured later; taking it again shows it for free.

import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { LOCK_HINTS } from "@/lib/qualifier";
import { hintCost, lockByNo } from "@/lib/qualifier-locks";
import { lockLive, playContext } from "@/lib/qualifier-player";
import { rateLimit, rateLimitKey, tooManyRequests } from "@/lib/rate-limit";
import { parseBody, qualifierHintSchema } from "@/lib/validation";

export async function POST(req: Request) {
  const play = await playContext();
  if (!play.ok) return play.res;
  const { q, player } = play.ctx;
  const limit = rateLimit(
    rateLimitKey(req, "qual-hint", player.registrationId),
    20,
    60_000,
  );
  if (!limit.ok) return tooManyRequests(limit);

  const parsed = await parseBody(req, qualifierHintSchema);
  if (!parsed.ok)
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  const lock = lockByNo(parsed.data.lock);
  if (!lock || !lockLive(q, lock.n))
    return NextResponse.json({ error: "No such lock" }, { status: 404 });

  const solved = await db.qualifierSolve.count({
    where: { teamId: player.team.id, lock: lock.n },
  });
  if (solved)
    return NextResponse.json(
      { error: "Your team already captured this lock." },
      { status: 409 },
    );

  try {
    await db.qualifierHint.create({
      data: { teamId: player.team.id, lock: lock.n, cost: hintCost(lock) },
    });
  } catch (e) {
    if (
      !(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
    )
      throw e;
  }
  return NextResponse.json({
    hint: LOCK_HINTS[lock.n],
    cost: hintCost(lock),
  });
}
