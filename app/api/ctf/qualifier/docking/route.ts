// Lock 2: START hands out a signed run (its seed decides the spin); FINISH
// replays the presses from that seed and returns the team's flag on 5 docks.

import { randomInt } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { flagFor, qualifierSecret, signRun, verifyRun } from "@/lib/qualifier";
import { dockingPlan, pressesError, replayWins } from "@/lib/qualifier-docking";
import { lockLive, playContext } from "@/lib/qualifier-player";
import { rateLimit, rateLimitKey, tooManyRequests } from "@/lib/rate-limit";
import { parseBody, qualifierDockingSchema } from "@/lib/validation";

/** Network and clock slack between the browser's run and the server's. */
const CLOCK_SLACK_MS = 5_000;

export async function POST(req: NextRequest) {
  const play = await playContext();
  if (!play.ok) return play.res;
  const { q, player } = play.ctx;
  if (!lockLive(q, 2))
    return NextResponse.json({ error: "No such lock" }, { status: 404 });

  const limit = rateLimit(
    rateLimitKey(req, "qual-docking", player.registrationId),
    30,
    60_000,
  );
  if (!limit.ok) return tooManyRequests(limit);

  const parsed = await parseBody(req, qualifierDockingSchema);
  if (!parsed.ok)
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  const key = qualifierSecret();

  if (parsed.data.action === "start") {
    const seed = randomInt(2 ** 31);
    return NextResponse.json({
      seed,
      token: signRun(key, { t: player.team.id, s: seed, at: Date.now() }),
    });
  }

  const run = verifyRun(key, parsed.data.token);
  if (!run || run.t !== player.team.id)
    return NextResponse.json(
      { error: "That run expired. Start a new one." },
      { status: 409 },
    );
  const { presses } = parsed.data;
  const bad = pressesError(presses);
  // Presses can't be later than the time that has passed since START.
  const tooLate =
    presses[presses.length - 1] > Date.now() - run.at + CLOCK_SLACK_MS;
  if (bad || tooLate || !replayWins(dockingPlan(run.s), presses))
    return NextResponse.json(
      { error: "VAULT: DOCKING FAILED. TRY AGAIN." },
      { status: 422 },
    );
  return NextResponse.json({ flag: flagFor(key, player.team.id, 2) });
}
