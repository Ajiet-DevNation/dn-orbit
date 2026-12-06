// Lock 4: one frame of the team's orrery as a PNG. Only ticks 0–MAX_TICK, so
// the answer (far past them) can't be found by watching.

import { orreryFor, qualifierSecret } from "@/lib/qualifier";
import { MAX_TICK, ORRERY_SIZE, orreryPixels } from "@/lib/qualifier-orrery";
import { lockLive, playContext } from "@/lib/qualifier-player";
import { encodePng } from "@/lib/qualifier-png";
import { rateLimit, rateLimitKey, tooManyRequests } from "@/lib/rate-limit";

type Params = { params: Promise<{ tick: string }> };

export async function GET(req: Request, { params }: Params) {
  const { tick } = await params;
  const t = /^\d{1,3}$/.test(tick) ? Number(tick) : -1;
  if (t < 0 || t > MAX_TICK)
    return new Response("No such tick", { status: 404 });
  const play = await playContext();
  if (!play.ok) return play.res;
  const { q, player } = play.ctx;
  if (!lockLive(q, 4)) return new Response("No such lock", { status: 404 });
  // Players step and play through frames; browsers cache each one.
  const limit = rateLimit(
    rateLimitKey(req, "qual-orrery", player.registrationId),
    120,
    60_000,
  );
  if (!limit.ok) return tooManyRequests(limit);
  const png = encodePng(
    orreryPixels(orreryFor(qualifierSecret(), player.team.id), t),
    ORRERY_SIZE,
    ORRERY_SIZE,
  );
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      // Same frame all window; per team, so never shared caches.
      "Cache-Control": "private, max-age=3600",
    },
  });
}
