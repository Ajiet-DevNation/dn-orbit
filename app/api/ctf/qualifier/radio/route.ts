// Lock 3: the team's Morse broadcast as a WAV, so the text never reaches
// the page.

import { morseFor, qualifierSecret } from "@/lib/qualifier";
import { morseWav } from "@/lib/qualifier-morse";
import { lockLive, playContext } from "@/lib/qualifier-player";

export async function GET() {
  const play = await playContext();
  if (!play.ok) return play.res;
  const { q, player } = play.ctx;
  if (!lockLive(q, 3)) return new Response("No such lock", { status: 404 });
  const wav = morseWav(morseFor(qualifierSecret(), player.team.id).text);
  return new Response(new Uint8Array(wav), {
    headers: {
      "Content-Type": "audio/wav",
      "Content-Disposition": 'inline; filename="channel-9.wav"',
      // Same file all window; per team, so never shared caches.
      "Cache-Control": "private, max-age=3600",
    },
  });
}
