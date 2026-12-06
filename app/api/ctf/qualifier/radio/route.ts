// Lock 3: the team's Morse broadcast as a WAV, so the text never reaches
// the page.

import { morseFor, qualifierSecret } from "@/lib/qualifier";
import { morseWav } from "@/lib/qualifier-morse";
import { lockLive, playContext } from "@/lib/qualifier-player";
import { rateLimit, rateLimitKey, tooManyRequests } from "@/lib/rate-limit";

export async function GET(req: Request) {
  const play = await playContext();
  if (!play.ok) return play.res;
  const { q, player } = play.ctx;
  if (!lockLive(q, 3)) return new Response("No such lock", { status: 404 });
  // Each one is built from scratch (~10 ms). Players seek a lot, and every
  // seek is a range request, so the cap only stops scripts.
  const limit = rateLimit(
    rateLimitKey(req, "qual-radio", player.registrationId),
    120,
    60_000,
  );
  if (!limit.ok) return tooManyRequests(limit);
  const wav = morseWav(
    morseFor(qualifierSecret(), player.team.id).text,
    3,
    true,
  );
  const total = wav.length;
  const headers = {
    "Content-Type": "audio/wav",
    "Content-Disposition": 'inline; filename="channel-9.wav"',
    // Same file all window; per team, so never shared caches.
    "Cache-Control": "private, max-age=3600",
    "Accept-Ranges": "bytes",
  };
  // Safari only plays media that answers byte ranges, and Chrome learns the
  // length (so it can seek) from Content-Range: players replay parts a lot.
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    const [, from, to] = range;
    const start = from ? Number(from) : Math.max(0, total - Number(to));
    const end = from && to ? Math.min(Number(to), total - 1) : total - 1;
    if (start > end || start >= total)
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${total}` },
      });
    return new Response(new Uint8Array(wav.subarray(start, end + 1)), {
      status: 206,
      headers: {
        ...headers,
        "Content-Range": `bytes ${start}-${end}/${total}`,
      },
    });
  }
  return new Response(new Uint8Array(wav), { headers });
}
