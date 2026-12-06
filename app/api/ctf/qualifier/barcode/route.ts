// Lock 1: the boarding pass barcode as a PNG. An image, so the key in its
// bars has to be read, not copied from the page.

import { boardingFor, qualifierSecret } from "@/lib/qualifier";
import {
  BARCODE_H,
  barcodeBits,
  barcodePixels,
  barcodeWidth,
} from "@/lib/qualifier-boarding";
import { lockLive, playContext } from "@/lib/qualifier-player";
import { encodePng } from "@/lib/qualifier-png";
import { rateLimit, rateLimitKey, tooManyRequests } from "@/lib/rate-limit";

export async function GET(req: Request) {
  const play = await playContext();
  if (!play.ok) return play.res;
  const { q, player } = play.ctx;
  if (!lockLive(q, 1)) return new Response("No such lock", { status: 404 });
  const limit = rateLimit(
    rateLimitKey(req, "qual-barcode", player.registrationId),
    30,
    60_000,
  );
  if (!limit.ok) return tooManyRequests(limit);
  const bits = barcodeBits(boardingFor(qualifierSecret(), player.team.id).key);
  const png = encodePng(barcodePixels(bits), barcodeWidth(bits), BARCODE_H);
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
