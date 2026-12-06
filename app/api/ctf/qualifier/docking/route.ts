// Lock 2, Docking Codes: START hands out a signed run; GUESS scores one guess
// against the run's code (only the server can work it out) and returns the
// team's flag when all 4 clamps lock. A run allows MAX_GUESSES guesses,
// counted in Postgres so a second tab or instance can't reset them.

import { randomInt } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import {
  dockingCodeFor,
  flagFor,
  qualifierSecret,
  RUN_TOKEN_TTL_MS,
  signRun,
  verifyRun,
} from "@/lib/qualifier";
import {
  CLAMPS,
  isGuess,
  MAX_GUESSES,
  scoreGuess,
} from "@/lib/qualifier-docking";
import { lockLive, playContext } from "@/lib/qualifier-player";
import { rateLimit, rateLimitKey, tooManyRequests } from "@/lib/rate-limit";
import { rateLimitDb } from "@/lib/rate-limit-db";
import { parseBody, qualifierDockingSchema } from "@/lib/validation";

export async function POST(req: NextRequest) {
  const play = await playContext();
  if (!play.ok) return play.res;
  const { q, player } = play.ctx;
  if (!lockLive(q, 2))
    return NextResponse.json({ error: "No such lock" }, { status: 404 });

  const limit = rateLimit(
    rateLimitKey(req, "qual-docking", player.registrationId),
    60,
    60_000,
  );
  if (!limit.ok) return tooManyRequests(limit);

  const parsed = await parseBody(req, qualifierDockingSchema);
  if (!parsed.ok)
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  const key = qualifierSecret();
  const teamId = player.team.id;

  if (parsed.data.action === "start") {
    const seed = randomInt(2 ** 47);
    return NextResponse.json({
      token: signRun(key, { t: teamId, s: seed, at: Date.now() }),
      guesses: MAX_GUESSES,
    });
  }

  const { token, guess } = parsed.data;
  const run = verifyRun(key, token);
  if (!run || run.t !== teamId)
    return NextResponse.json(
      { error: "VAULT: THAT RUN EXPIRED. START A NEW ONE." },
      { status: 409 },
    );
  if (!isGuess(guess))
    return NextResponse.json(
      { error: "Pick 4 different colours." },
      { status: 400 },
    );

  const used = await rateLimitDb(
    `qual-dock-run:${teamId}:${run.s}`,
    MAX_GUESSES,
    RUN_TOKEN_TTL_MS,
  );
  if (!used.ok)
    return NextResponse.json(
      { error: "VAULT: OUT OF GUESSES. START A NEW RUN." },
      { status: 409 },
    );

  const code = dockingCodeFor(key, teamId, run.s);
  const { locked, loose } = scoreGuess(code, guess);
  const left = used.remaining;
  const won = locked === CLAMPS;
  return NextResponse.json({
    locked,
    loose,
    left,
    ...(won ? { flag: flagFor(key, teamId, 2) } : {}),
    // The run is over: its code is useless now, so show it.
    ...(!won && left === 0 ? { code } : {}),
  });
}
