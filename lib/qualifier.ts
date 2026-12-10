// CTF 2.0 qualifier, server side: per-team answers derived from a secret,
// answer checks, scores, ranking and the proposed shortlist. Spec:
// "CTF2_Qualifier_Spec.md" (kept out of this public repo: it has answers).
//
// Every answer comes from HMAC(QUALIFIER_SECRET, label|teamId), so the public
// code shows how each lock works but never what any team's answer is.

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { type Boarding, makeBoarding } from "./qualifier-boarding";
import { type Code, makeCode } from "./qualifier-docking";
import {
  type LockNo,
  lockByNo,
  mulberry32,
  normalizeAnswer,
  pick,
  randInt,
} from "./qualifier-locks";
import { makeOrrery, type Orrery } from "./qualifier-orrery";
import { makeTerminalWorld, type TerminalWorld } from "./qualifier-terminal";

const MIN_SECRET_LEN = 32;

/** Kept off the browser bundle: a hint is paid for (lib/qualifier-locks.ts
 *  hintCost) before the hint route sends it. */
export const LOCK_HINTS: Record<LockNo, string> = {
  1: "Select the empty lines to read the invisible ink. That flight code is scrambled: read the barcode (wide bar = 1, thin bar = 0, 5 bars per letter, A = 1) to get a 5-letter key, then undo a Vigenère cipher with it.",
  2: "LOCKED + LOOSE tells you how many of your 4 colours are in the code at all. Find the 4 colours first, then swap two clamps at a time and watch LOCKED.",
  3: "VAULT wired its key backwards: every short beep should be long, and every long beep short. VVV (...- ...- ...-) arrives as ---. ---. ---. Flip every beep, then decode.",
  4: "Each moon is back on the launch line every p ticks, its own fixed number. Log the first tick each one is on the line and how many ticks until it's back. You want the first tick that fits all four at once: the Chinese remainder theorem.",
  5: "grep MAINTENANCE logs lists every shift code and its day. ls -a shows the hidden folder; its note says which day lock.enc was written. Use the last code set before that day.",
};

/** The signing secret. Throws, naming the variable, when it's missing. */
export function qualifierSecret(): string {
  const key = process.env.QUALIFIER_SECRET;
  if (!key || key.length < MIN_SECRET_LEN)
    throw new Error(
      `QUALIFIER_SECRET is not set (needs ${MIN_SECRET_LEN}+ characters)`,
    );
  return key;
}

const hmac = (key: string, msg: string) =>
  createHmac("sha256", key).update(msg).digest();

/** A PRNG only this team's puzzle `label` uses. */
export function teamRand(key: string, teamId: string, label: string) {
  return mulberry32(hmac(key, `${label}|${teamId}`).readUInt32BE(0));
}

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32(buf: Buffer, len: number): string {
  let out = "";
  let bits = 0;
  let acc = 0;
  for (const b of buf) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5 && out.length < len) {
      out += B32[(acc >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out;
}

export function flagFor(key: string, teamId: string, lock: LockNo): string {
  return `DN{${base32(hmac(key, `flag|${teamId}|${lock}`), 12)}}`;
}

// ── Per-team puzzle data ─────────────────────────────────────────────────────

const MORSE_WORDS = [
  "ORBIT",
  "COMET",
  "LUNAR",
  "SOLAR",
  "ROVER",
  "PROBE",
  "VENUS",
  "PLUTO",
  "TITAN",
  "EUROPA",
  "NOVA",
  "ASTRO",
  "RADAR",
  "LASER",
  "SONAR",
  "ORION",
  "VEGA",
  "DRACO",
  "LYRA",
  "CYGNUS",
  "HYDRA",
  "ATLAS",
  "CERES",
  "MOON",
  "ROCKET",
  "METEOR",
  "NEBULA",
  "QUASAR",
  "PULSAR",
  "GALAXY",
  "SATURN",
  "PLANET",
  "COSMOS",
  "ZENITH",
  "APOGEE",
  "GEMINI",
  "PHOBOS",
  "DEIMOS",
  "LAUNCH",
  "THRUST",
  "PHOTON",
  "SIGNAL",
  "KEPLER",
  "HUBBLE",
  "APOLLO",
  "SIRIUS",
  "PARSEC",
  "FUSION",
];

/** What channel 9 broadcasts, e.g. "VVV CODE COMET 381", and its answer. */
export function morseFor(key: string, teamId: string) {
  const rand = teamRand(key, teamId, "morse");
  const word = pick(rand, MORSE_WORDS);
  const num = randInt(rand, 100, 999);
  return { text: `VVV CODE ${word} ${num}`, answer: `${word}${num}` };
}

export function boardingFor(key: string, teamId: string): Boarding {
  return makeBoarding(teamRand(key, teamId, "boarding"));
}

export function orreryFor(key: string, teamId: string): Orrery {
  return makeOrrery(teamRand(key, teamId, "orrery"));
}

/** Lock 2's secret for one run: only the server can work it out. */
export function dockingCodeFor(
  key: string,
  teamId: string,
  seed: number,
): Code {
  return makeCode(teamRand(key, teamId, `dock|${seed}`));
}

export function terminalFor(key: string, teamId: string): TerminalWorld {
  return makeTerminalWorld(teamRand(key, teamId, "term"));
}

/** The team's answer to a lock, as the player would type it. */
export function answerFor(key: string, teamId: string, lock: LockNo): string {
  switch (lock) {
    case 1:
      return `DN{${boardingFor(key, teamId).plain}}`;
    case 3:
      return morseFor(key, teamId).answer;
    case 4:
      return String(orreryFor(key, teamId).answer);
    default:
      return flagFor(key, teamId, lock);
  }
}

const digest = (s: string) => createHash("sha256").update(s).digest();

/** Constant-time compare after normalizing (case, spaces, DN{} wrapper). */
export function answerMatches(expected: string, typed: string): boolean {
  const t = normalizeAnswer(typed);
  return (
    t.length > 0 &&
    timingSafeEqual(digest(normalizeAnswer(expected)), digest(t))
  );
}

// ── Docking run tokens (lock 2) ─────────────────────────────────────────────────

export interface RunToken {
  /** Team id. */
  t: string;
  /** Run seed: with the secret, it decides the run's code. */
  s: number;
  /** Issued at, epoch ms. */
  at: number;
}

export const RUN_TOKEN_TTL_MS = 15 * 60_000;

export function signRun(key: string, run: RunToken): string {
  const body = Buffer.from(JSON.stringify(run)).toString("base64url");
  return `${body}.${hmac(key, `run|${body}`).toString("base64url")}`;
}

/** The run, or null when the token is forged, malformed or expired. */
export function verifyRun(
  key: string,
  token: string,
  now = Date.now(),
): RunToken | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const want = hmac(key, `run|${body}`);
  const got = Buffer.from(sig, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const run = JSON.parse(Buffer.from(body, "base64url").toString());
    if (
      typeof run?.t !== "string" ||
      typeof run.s !== "number" ||
      typeof run.at !== "number" ||
      now - run.at > RUN_TOKEN_TTL_MS ||
      run.at > now + 5_000
    )
      return null;
    return run;
  } catch {
    return null;
  }
}

// ── Team passwords ───────────────────────────────────────────────────────────
// The invite email carries the team's password; each device types it once.
// It keeps a registered team out until its invite arrives (the rehearsal), and
// one team's password never opens another team's hub.

// No I, O, 0 or 1: nothing to misread in an email. 32 symbols, so x & 31 is fair.
const PASS_ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** e.g. "K7QF-X3TM-9WRA": 60 bits, stable for the team. */
export function teamPassword(key: string, teamId: string): string {
  const s = Array.from(
    hmac(key, `pass|${teamId}`).subarray(0, 12),
    (b) => PASS_ABC[b & 31],
  ).join("");
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}

const squash = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Case, spaces and dashes don't matter. Constant time. */
export function passwordMatches(
  key: string,
  teamId: string,
  typed: string,
): boolean {
  const t = squash(typed);
  return (
    t.length > 0 &&
    timingSafeEqual(digest(squash(teamPassword(key, teamId))), digest(t))
  );
}

/** The cookie value that says "this device gave the team password". */
export const passProof = (key: string, teamId: string) =>
  hmac(key, `gate|${teamId}`).toString("base64url");

export function passProofOk(
  key: string,
  teamId: string,
  value: string | undefined,
): boolean {
  if (!value) return false;
  const want = Buffer.from(passProof(key, teamId));
  const got = Buffer.from(value);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** A short fingerprint of the secret, safe to show: the invite script and the
 *  admin panel print it, so a different local secret is caught before mail. */
export const secretCheck = (key: string) =>
  createHash("sha256").update(`check|${key}`).digest("hex").slice(0, 8);

// ── Scores and ranking ───────────────────────────────────────────────────────

export interface TeamResult {
  id: string;
  name: string;
  size: number;
  /** Each member's "Year of study" answer. */
  years: unknown[];
  solves: { lock: number; points: number; solvedAt: Date }[];
  hints: { lock: number; cost: number; takenAt: Date }[];
}

export interface Ranked extends TeamResult {
  score: number;
  /** When the team reached its score (last capture or hint); null with
   *  neither. */
  lastAt: Date | null;
  rank: number;
}

/** The team as the board saw it at `asOf` (the freeze), or live. */
export function asOf<T extends TeamResult>(team: T, at: Date | null): T {
  if (!at) return team;
  return {
    ...team,
    solves: team.solves.filter((s) => s.solvedAt < at),
    hints: team.hints.filter((h) => h.takenAt < at),
  };
}

/** Score desc, then who got there first, then fewer hints. Equal on all
 *  three shares a rank. */
export function rankTeams<T extends TeamResult>(
  teams: T[],
): (T & Omit<Ranked, keyof TeamResult>)[] {
  const scored = teams.map((t) => {
    const score =
      t.solves.reduce((s, x) => s + x.points, 0) -
      t.hints.reduce((s, h) => s + h.cost, 0);
    // A hint lowers the score too, so a late one moves when the team
    // reached it.
    const times = [
      ...t.solves.map((s) => s.solvedAt.getTime()),
      ...t.hints.map((h) => h.takenAt.getTime()),
    ];
    const lastAt = times.length ? new Date(Math.max(...times)) : null;
    return { ...t, score, lastAt, rank: 0 };
  });
  const key = (t: (typeof scored)[number]) =>
    [
      -t.score,
      t.lastAt?.getTime() ?? Number.POSITIVE_INFINITY,
      t.hints.length,
    ] as const;
  scored.sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    return (
      x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || a.name.localeCompare(b.name)
    );
  });
  scored.forEach((t, i) => {
    const prev = scored[i - 1];
    const same = prev && key(prev).every((v, k) => v === key(t)[k]);
    t.rank = same ? prev.rank : i + 1;
  });
  return scored;
}

// ── Year groups and the proposed shortlist ───────────────────────────────────

export const YEAR_GROUPS = ["1st", "2nd", "3rd"] as const;
export type YearGroup = (typeof YEAR_GROUPS)[number];

/** Count answers per group after `normalize`; the groups are walked in
 *  order, so a tie keeps the first (younger) year. */
function majorityGroup<G extends string>(
  years: unknown[],
  groups: readonly G[],
  normalize: (y: unknown) => unknown = (y) => y,
): G | null {
  const counts = new Map<G, number>();
  for (const y of years) {
    const g = normalize(y);
    if ((groups as readonly unknown[]).includes(g))
      counts.set(g as G, (counts.get(g as G) ?? 0) + 1);
  }
  let best: G | null = null;
  for (const g of groups)
    if ((counts.get(g) ?? 0) > (best ? (counts.get(best) ?? 0) : 0)) best = g;
  return best;
}

/** The year most members are in (4th counts as 3rd); a tie goes to the
 *  younger year. Null when nobody answered. Seat grouping. */
export function yearGroup(years: unknown[]): YearGroup | null {
  return majorityGroup(years, YEAR_GROUPS, (y) => (y === "4th" ? "3rd" : y));
}

/** Board display years: 1st–4th each on their own board. */
export const BOARD_YEAR_GROUPS = ["1st", "2nd", "3rd", "4th"] as const;
export type BoardYearGroup = (typeof BOARD_YEAR_GROUPS)[number];

/** The year most members are in, 4th kept separate (unlike `yearGroup`);
 *  a tie goes to the younger year. Null when nobody answered. */
export function displayYearGroup(years: unknown[]): BoardYearGroup | null {
  return majorityGroup(years, BOARD_YEAR_GROUPS);
}

export interface GroupedRank {
  group: BoardYearGroup | null;
  /** Rank inside `group`; null exactly when `group` is null. */
  groupRank: number | null;
}

/** Each team's display year and rank within it, for every team passed.
 *  Ranking inside a year is `rankTeams` unchanged. */
export function groupRanks<T extends TeamResult>(
  teams: T[],
): Map<string, GroupedRank> {
  const out = new Map<string, GroupedRank>();
  const buckets = new Map<BoardYearGroup, T[]>();
  for (const t of teams) {
    const g = displayYearGroup(t.years);
    if (!g) {
      out.set(t.id, { group: null, groupRank: null });
    } else {
      const bucket = buckets.get(g) ?? [];
      bucket.push(t);
      buckets.set(g, bucket);
    }
  }
  for (const [g, bucket] of buckets)
    for (const t of rankTeams(bucket))
      out.set(t.id, { group: g, groupRank: t.rank });
  return out;
}

export type Proposal = "shortlisted" | "waitlisted" | null;

/** Teams after the shortlist that get the waiting-list email. */
export const WAITLIST_SIZE = 3;

/** Equal seats per year group from the ranking, spare seats to the best
 *  remaining teams; the next WAITLIST_SIZE best are waitlisted and everyone
 *  else gets no decision (and no email). Only teams with `minSize` members
 *  and a score above 0 can be picked. Pass real teams only, not test teams. */
export function proposeShortlist(
  ranked: Ranked[],
  seats: number,
  minSize: number,
  waitlist = WAITLIST_SIZE,
): Map<string, Proposal> {
  const out = new Map<string, Proposal>(ranked.map((t) => [t.id, null]));
  const eligible = ranked.filter((t) => t.size >= minSize && t.score > 0);
  const perGroup = Math.floor(seats / YEAR_GROUPS.length);
  for (const g of YEAR_GROUPS)
    eligible
      .filter((t) => yearGroup(t.years) === g)
      .slice(0, perGroup)
      .forEach((t) => {
        out.set(t.id, "shortlisted");
      });
  let taken = [...out.values()].filter((p) => p === "shortlisted").length;
  let waiting = 0;
  for (const t of eligible) {
    if (out.get(t.id) === "shortlisted") continue;
    if (taken < seats) {
      out.set(t.id, "shortlisted");
      taken++;
    } else if (waiting < waitlist) {
      out.set(t.id, "waitlisted");
      waiting++;
    } else break;
  }
  return out;
}

/** Points a lock is worth; 0 for an unknown lock. */
export const lockPoints = (n: number) => lockByNo(n)?.points ?? 0;
