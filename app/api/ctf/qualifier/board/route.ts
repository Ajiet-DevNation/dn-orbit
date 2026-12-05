// The live board for players, polled by the hub.

import { NextResponse } from "next/server";
import { playContext } from "@/lib/qualifier-player";
import { boardFor } from "@/lib/qualifier-results";

export async function GET() {
  const play = await playContext({ allowClosed: true });
  if (!play.ok) return play.res;
  const { q, player } = play.ctx;
  return NextResponse.json(await boardFor(q, player.team.id), {
    headers: { "Cache-Control": "no-store" },
  });
}
