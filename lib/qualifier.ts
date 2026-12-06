// CTF 2.0 qualifier, server side: per-team answers derived from a secret,
// answer checks, scores, ranking and the proposed shortlist. Spec:
// "CTF2_Qualifier_Spec.md" (kept out of this public repo: it has answers).
//
// Every answer comes from HMAC(QUALIFIER_SECRET, label|teamId), so the public
// code shows how each lock works but never what any team's answer is.

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { type Code, makeCode } from "./qualifier-docking";
import {
  type LockNo,
  lockByNo,
  mulberry32,
  normalizeAnswer,
  pick,
  randInt,
} from "./qualifier-locks";
import { makePlates, type Plates } from "./qualifier-plates";
import { makeTerminalWorld, type TerminalWorld } from "./qualifier-terminal";

const MIN_SECRET_LEN = 32;

/** Kept off the browser bundle: a hint is paid for (lib/qualifier-locks.ts
 *  hintCost) before the hint route sends it. */
export const LOCK_HINTS: Record<LockNo, string> = {
  1: "Invisible ink still takes up space. Try selecting the empty line.",
  2: "LOCKED + LOOSE tells you how many of your 4 colours are in the code at all. Find the 4 colours first, then swap two clamps at a time and watch LOCKED.",
  3: "VAULT wired its key backwards: every short beep should be long, and every long beep short. VVV (...- ...- ...-) arrives as ---. ---. ---. Flip every beep, then decode.",
  4: "A star that only gets brighter or dimmer has not moved. Count only the 6 dots that jump to a new spot, then read their cell letters from left to right.",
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

export function platesFor(key: string, teamId: string): Plates {
  return makePlates(teamRand(key, teamId, "plates"));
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
    case 3:
      return morseFor(key, teamId).answer;
    case 4:
      return platesFor(key, teamId).word;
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
export function asOf(team: TeamResult, at: Date | null): TeamResult {
  if (!at) return team;
  return {
    ...team,
    solves: team.solves.filter((s) => s.solvedAt < at),
    hints: team.hints.filter((h) => h.takenAt < at),
  };
}

/** Score desc, then who got there first, then fewer hints. Equal on all
 *  three shares a rank. */
export function rankTeams(teams: TeamResult[]): Ranked[] {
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

/** The year most members are in (4th counts as 3rd); a tie goes to the
 *  younger year. Null when nobody answered. */
export function yearGroup(years: unknown[]): YearGroup | null {
  const counts = new Map<YearGroup, number>();
  for (const y of years) {
    const g = y === "4th" ? "3rd" : y;
    if ((YEAR_GROUPS as readonly unknown[]).includes(g))
      counts.set(g as YearGroup, (counts.get(g as YearGroup) ?? 0) + 1);
  }
  let best: YearGroup | null = null;
  for (const g of YEAR_GROUPS)
    if ((counts.get(g) ?? 0) > (best ? (counts.get(best) ?? 0) : 0)) best = g;
  return best;
}

export type Proposal = "shortlisted" | "waitlisted";

/** Equal seats per year group from the ranking, spare seats to the best
 *  remaining teams, everyone else waitlisted. Only teams with `minSize`
 *  members and a score above 0 can take a seat. */
export function proposeShortlist(
  ranked: Ranked[],
  seats: number,
  minSize: number,
): Map<string, Proposal> {
  const out = new Map<string, Proposal>(
    ranked.map((t) => [t.id, "waitlisted"]),
  );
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
  for (const t of eligible) {
    if (taken >= seats) break;
    if (out.get(t.id) === "shortlisted") continue;
    out.set(t.id, "shortlisted");
    taken++;
  }
  return out;
}

/** Points a lock is worth; 0 for an unknown lock. */
export const lockPoints = (n: number) => lockByNo(n)?.points ?? 0;
