// The live board for players, polled by the hub.

import { NextResponse } from "next/server";
import { playContext } from "@/lib/qualifier-player";
import { boardFor } from "@/lib/qualifier-results";
import { rateLimit, rateLimitKey, tooManyRequests } from "@/lib/rate-limit";

export async function GET(req: Request) {
  const play = await playContext({ allowClosed: true });
  if (!play.ok) return play.res;
  const { q, player } = play.ctx;
  // The hub polls every 15 s; a script hammering it would load every team.
  const limit = rateLimit(
    rateLimitKey(req, "qual-board", player.registrationId),
    30,
    60_000,
  );
  if (!limit.ok) return tooManyRequests(limit);
  return NextResponse.json(await boardFor(q, player.team.id), {
    headers: { "Cache-Control": "no-store" },
  });
}
