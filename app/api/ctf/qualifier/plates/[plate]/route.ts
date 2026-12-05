// Lock 4: the team's plate A or B as a PNG.

import { platesFor, qualifierSecret } from "@/lib/qualifier";
import { mulberry32 } from "@/lib/qualifier-locks";
import {
  encodePng,
  PLATE_H,
  PLATE_W,
  platePixels,
} from "@/lib/qualifier-plates";
import { lockLive, playContext } from "@/lib/qualifier-player";
import { rateLimit, rateLimitKey, tooManyRequests } from "@/lib/rate-limit";

type Params = { params: Promise<{ plate: string }> };

export async function GET(req: Request, { params }: Params) {
  const { plate } = await params;
  const which = plate === "a.png" ? "a" : plate === "b.png" ? "b" : null;
  if (!which) return new Response("Not found", { status: 404 });
  const play = await playContext();
  if (!play.ok) return play.res;
  const { q, player } = play.ctx;
  if (!lockLive(q, 4)) return new Response("No such lock", { status: 404 });
  // Each one is built from scratch, which costs CPU: browsers cache it, so
  // only a script asks this often.
  const limit = rateLimit(
    rateLimitKey(req, "qual-plates", player.registrationId),
    20,
    60_000,
  );
  if (!limit.ok) return tooManyRequests(limit);
  const plates = platesFor(qualifierSecret(), player.team.id);
  const png = encodePng(
    platePixels(plates, which, mulberry32(plates.noise[which])),
    PLATE_W,
    PLATE_H,
  );
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
