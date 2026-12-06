// Lock 5: runs one line in the team's fake VAULT terminal. The filesystem is
// made-up data (lib/qualifier-terminal.ts); nothing touches the real server.
// unlock is part of the puzzle: 3 tries per 10 minutes per team, counted in
// Postgres, so trying all four phrases on lock.enc costs a wait.

const UNLOCK_TRIES = 3;
const UNLOCK_WINDOW_MS = 10 * 60_000;

import { type NextRequest, NextResponse } from "next/server";
import { flagFor, qualifierSecret, terminalFor } from "@/lib/qualifier";
import { lockLive, playContext } from "@/lib/qualifier-player";
import {
  isUnlockAttempt,
  parseCwd,
  runCommand,
  showCwd,
} from "@/lib/qualifier-terminal";
import { rateLimit, rateLimitKey, tooManyRequests } from "@/lib/rate-limit";
import { rateLimitDb } from "@/lib/rate-limit-db";
import { parseBody, qualifierTerminalSchema } from "@/lib/validation";

export async function POST(req: NextRequest) {
  const play = await playContext();
  if (!play.ok) return play.res;
  const { q, player } = play.ctx;
  if (!lockLive(q, 5))
    return NextResponse.json({ error: "No such lock" }, { status: 404 });

  const limit = rateLimit(
    rateLimitKey(req, "qual-terminal", player.registrationId),
    60,
    60_000,
  );
  if (!limit.ok) return tooManyRequests(limit);

  const parsed = await parseBody(req, qualifierTerminalSchema);
  if (!parsed.ok)
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  const key = qualifierSecret();
  const world = terminalFor(key, player.team.id);
  const cwd = parseCwd(parsed.data.cwd, world);

  if (isUnlockAttempt(parsed.data.line)) {
    const tries = await rateLimitDb(
      `qual-unlock:${player.team.id}`,
      UNLOCK_TRIES,
      UNLOCK_WINDOW_MS,
    );
    if (!tries.ok) {
      const min = Math.ceil(tries.retryAfterSeconds / 60);
      return NextResponse.json({
        output: `VAULT: CONSOLE LOCKED. TOO MANY UNLOCK TRIES.\nTRY AGAIN IN ${min} MINUTE${min === 1 ? "" : "S"}. MAYBE THINK THIS TIME.`,
        cwd: showCwd(cwd),
        clear: false,
      });
    }
  }

  const result = runCommand(
    world,
    cwd,
    parsed.data.line,
    flagFor(key, player.team.id, 5),
  );
  return NextResponse.json({
    output: result.output,
    cwd: showCwd(result.cwd),
    clear: result.clear ?? false,
  });
}
