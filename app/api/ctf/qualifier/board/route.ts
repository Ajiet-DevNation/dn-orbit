// The live board for players, polled by the hub. Signed-in admins without a
// team (or password) spectate the same board read-only.

import { NextResponse } from "next/server";
import {
  boardAdminId,
  currentPlayer,
  currentQualifier,
  playContext,
} from "@/lib/qualifier-player";
import { boardFor } from "@/lib/qualifier-results";
import { rateLimit, rateLimitKey, tooManyRequests } from "@/lib/rate-limit";

export async function GET(req: Request) {
  const play = await playContext({ allowClosed: true });
  if (play.ok) {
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
  // Admin spectator: same board, no "you" unless they also have a team.
  const adminId = await boardAdminId();
  if (!adminId) return play.res;
  const q = await currentQualifier();
  if (!q) return play.res;
  const limit = rateLimit(rateLimitKey(req, "qual-board", adminId), 30, 60_000);
  if (!limit.ok) return tooManyRequests(limit);
  const player = await currentPlayer(q.eventId);
  return NextResponse.json(await boardFor(q, player?.team?.id ?? null), {
    headers: { "Cache-Control": "no-store" },
  });
}
