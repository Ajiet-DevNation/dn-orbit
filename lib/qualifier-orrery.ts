// Lock 4, VAULT's Orrery: four moons, each jumping a fixed number of slots
// round its own ring every tick. The launch gate opens on the first tick all
// four sit on the launch line (straight up). The page only shows ticks 0–99
// and the answer lies far beyond, so a team must log when each moon crosses
// the line and how often, then solve the congruences (Chinese remainder
// theorem). Frames are drawn on the server: the numbers never reach the page.

import { randInt } from "./qualifier-locks";
import { canvas, disc, plot, type Rgb, rect, ring } from "./qualifier-png";

export const ORRERY_SIZE = 480;
/** The last tick the orrery shows. */
export const MAX_TICK = 99;
/** Ring sizes: primes, so every combination has exactly one answer per
 *  product, and the smallest product (46,189) is too big to guess through. */
const PERIODS = [11, 13, 17, 19, 23];

export interface Moon {
  /** Slots on its ring: it is back on the line every `p` ticks. */
  p: number;
  /** First tick (0 ≤ c < p) it sits on the launch line. */
  c: number;
  /** Slots it jumps per tick; never 1 or p − 1, so it never looks like a
   *  smooth orbit you could time by eye. */
  k: number;
}

export interface Orrery {
  /** Inner ring first. */
  moons: Moon[];
  /** First tick after 0 with all four on the line. */
  answer: number;
  /** Seeds the background stars. */
  stars: number;
}

/** Slot a moon is in at tick `t`; slot 0 is the launch line. */
export const moonSlot = (m: Moon, t: number) =>
  ((((t - m.c) * m.k) % m.p) + m.p) % m.p;

/** Smallest t ≥ 1 with t ≡ c (mod p) for every moon. */
export function firstAlignment(moons: Moon[]): number {
  let t = 0;
  let step = 1;
  for (const m of moons) {
    while (t % m.p !== m.c) t += step;
    step *= m.p;
  }
  return t === 0 ? step : t;
}

export function makeOrrery(rand: () => number): Orrery {
  const periods = [...PERIODS];
  for (let i = periods.length - 1; i > 0; i--) {
    const j = randInt(rand, 0, i);
    [periods[i], periods[j]] = [periods[j], periods[i]];
  }
  const chosen = periods.slice(0, 4);
  for (;;) {
    const moons = chosen.map((p) => ({
      p,
      c: randInt(rand, 0, p - 1),
      k: randInt(rand, 2, p - 2),
    }));
    const answer = firstAlignment(moons);
    // Past what the orrery shows, so it can't simply be watched.
    if (answer > MAX_TICK * 4)
      return { moons, answer, stars: randInt(rand, 1, 2 ** 31) };
  }
}

const BG: Rgb = [6, 7, 16];
const TRACK: Rgb = [40, 44, 70];
const LINE: Rgb = [124, 58, 237];
const SUN: Rgb = [250, 224, 150];
const MOON_COLOURS: Rgb[] = [
  [96, 205, 255],
  [251, 146, 60],
  [244, 114, 182],
  [74, 222, 128],
];
const RADII = [78, 124, 170, 216];

/** One frame of the orrery as RGB pixels. */
export function orreryPixels(o: Orrery, t: number): Uint8Array {
  const S = ORRERY_SIZE;
  const c = S / 2;
  const px = canvas(S, S, BG);
  // Same faint stars every frame.
  let seed = o.stars >>> 0;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 160; i++)
    plot(
      px,
      S,
      Math.floor(next() * S),
      Math.floor(next() * S),
      [255, 255, 255],
      0.15 + next() * 0.35,
    );
  rect(px, S, c - 1, 0, 3, c - 26, LINE);
  o.moons.forEach((m, i) => {
    const r = RADII[i];
    ring(px, S, c, c, r, 2, TRACK);
    const a = (2 * Math.PI * moonSlot(m, t)) / m.p;
    disc(px, S, c + r * Math.sin(a), c - r * Math.cos(a), 9, MOON_COLOURS[i]);
  });
  disc(px, S, c, c, 20, SUN);
  return px;
}

/** Ring colour names, inner first, for the page's legend. */
export const MOON_NAMES = ["BLUE", "ORANGE", "PINK", "GREEN"] as const;
