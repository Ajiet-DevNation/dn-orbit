// CTF 2.0 qualifier ("Pre-Flight Clearance"): what the browser may know.
// Lock list, points, hint costs, window state and the shared PRNG. No secrets here:
// answers are derived per team on the server (lib/qualifier.ts).

export type LockNo = 1 | 2 | 3 | 4 | 5;

export interface LockMeta {
  n: LockNo;
  slug: string;
  title: string;
  points: number;
  /** What the player types: a DN{...} flag, a word/code, or a number. */
  answer: "flag" | "word" | "number";
  /** One-line story shown on the hub. */
  teaser: string;
}

export const LOCKS: readonly LockMeta[] = [
  {
    n: 1,
    slug: "boarding-pass",
    title: "BOARDING PASS",
    points: 100,
    answer: "flag",
    teaser:
      "VAULT printed your flight code in invisible ink. Then it scrambled it.",
  },
  {
    n: 2,
    slug: "docking-codes",
    title: "DOCKING CODES",
    points: 150,
    answer: "flag",
    teaser: "Crack VAULT's colour clamp code before your guesses run out.",
  },
  {
    n: 3,
    slug: "channel-9",
    title: "STATIC ON CHANNEL 9",
    points: 200,
    answer: "word",
    teaser: "Something repeats on VAULT's radio, in beeps. It sounds off.",
  },
  {
    n: 4,
    slug: "the-orrery",
    title: "THE ORRERY",
    points: 250,
    answer: "number",
    teaser: "Four moons, one launch gate. They rarely agree.",
  },
  {
    n: 5,
    slug: "the-perimeter",
    title: "THE PERIMETER",
    points: 300,
    answer: "flag",
    teaser: "VAULT's own terminal. The override phrase is in there.",
  },
];

export const TOTAL_POINTS = LOCKS.reduce((s, l) => s + l.points, 0);

export function lockByNo(n: number): LockMeta | undefined {
  return LOCKS.find((l) => l.n === n);
}

export function lockBySlug(slug: string): LockMeta | undefined {
  return LOCKS.find((l) => l.slug === slug);
}

/** Share of a lock's points a hint costs. */
export const HINT_SHARE = 0.2;

/** A hint costs a fifth of its lock. */
export function hintCost(lock: LockMeta): number {
  return Math.round(lock.points * HINT_SHARE);
}

// Wrong answers are free, so these stop guessing. The hourly cap matters
// for lock 4, a number: 40 an hour over the whole window covers about 2% of
// the smallest answer range.
export const TRIES_PER_MINUTE = 10;
export const TRIES_PER_HOUR = 40;

// ── Window ───────────────────────────────────────────────────────────────────

/** The public board stops moving this long before the end. */
export const FREEZE_MS = 10 * 60_000;

export type WindowState = "before" | "open" | "closed";

export function windowState(
  q: { startsAt: Date; endsAt: Date },
  now: Date = new Date(),
): WindowState {
  if (now < q.startsAt) return "before";
  return now < q.endsAt ? "open" : "closed";
}

export interface QualifierWindows {
  startsAt: Date;
  endsAt: Date;
  /** Test teams' own window; unset, they play any time before `endsAt`. */
  testStartsAt?: Date | null;
  testEndsAt?: Date | null;
}

/** The window a team plays in. A null start: any time before the end. */
export function teamWindow(
  q: QualifierWindows,
  isTest: boolean,
): { startsAt: Date | null; endsAt: Date } {
  if (!isTest) return q;
  if (q.testStartsAt && q.testEndsAt)
    return { startsAt: q.testStartsAt, endsAt: q.testEndsAt };
  return { startsAt: null, endsAt: q.endsAt };
}

export function teamWindowState(
  q: QualifierWindows,
  isTest: boolean,
  now: Date = new Date(),
): WindowState {
  const w = teamWindow(q, isTest);
  return windowState({ startsAt: w.startsAt ?? now, endsAt: w.endsAt }, now);
}

export function freezesAt(q: { endsAt: Date }): Date {
  return new Date(q.endsAt.getTime() - FREEZE_MS);
}

// ── Answers ──────────────────────────────────────────────────────────────────

/** "dn{k7qx 29md}", "Comet 381" → "K7QX29MD", "COMET381": case, spaces,
 *  dashes and the DN{} wrapper never matter. */
export function normalizeAnswer(raw: string): string {
  const s = raw.trim().toUpperCase();
  const inner = s.startsWith("DN{") && s.endsWith("}") ? s.slice(3, -1) : s;
  return inner.replace(/[^A-Z0-9]/g, "");
}

// ── Shared PRNG ──────────────────────────────────────────────────────────────

/** Small seeded PRNG (mulberry32). Not secret on its own: the server seeds
 *  it from an HMAC (lib/qualifier.ts teamRand). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer in [min, max]. */
export function randInt(rand: () => number, min: number, max: number): number {
  return min + Math.floor(rand() * (max - min + 1));
}

export function pick<T>(rand: () => number, items: readonly T[]): T {
  return items[Math.floor(rand() * items.length)];
}
