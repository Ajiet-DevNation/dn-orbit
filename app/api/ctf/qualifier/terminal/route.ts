// Lock 5: runs one line in the team's fake VAULT terminal. The filesystem is
// made-up data (lib/qualifier-terminal.ts); nothing touches the real server.

import { type NextRequest, NextResponse } from "next/server";
import { flagFor, qualifierSecret, terminalFor } from "@/lib/qualifier";
import { lockLive, playContext } from "@/lib/qualifier-player";
import { parseCwd, runCommand, showCwd } from "@/lib/qualifier-terminal";
import { rateLimit, rateLimitKey, tooManyRequests } from "@/lib/rate-limit";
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
  const result = runCommand(
    world,
    parseCwd(parsed.data.cwd, world),
    parsed.data.line,
    flagFor(key, player.team.id, 5),
  );
  return NextResponse.json({
    output: result.output,
    cwd: showCwd(result.cwd),
    clear: result.clear ?? false,
  });
}
