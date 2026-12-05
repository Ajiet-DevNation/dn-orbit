// Lock 2, Docking Window: a ring spins, its port must be at the top when the
// player fires. The browser plays it; the server replays the same presses from
// the same seed (app/api/ctf/qualifier/docking) before it hands out the flag.

import { mulberry32 } from "./qualifier-locks";

/** How far off the top (either way) still docks. */
export const DOCK_TOLERANCE_DEG = 12;
export const DOCKS_TO_WIN = 5;
/** No human fires faster than this; also caps a scripted run. */
export const MIN_GAP_MS = 200;
export const MAX_RUN_MS = 180_000;
export const MAX_PRESSES = 120;

/** Base spin per dock, degrees per second; each run jitters it ±10%. */
const BASE_SPEEDS = [90, 112, 135, 158, 180];

export interface DockingPlan {
  startDeg: number;
  /** Signed degrees per second for the 1st…5th dock; negative spins back. */
  speeds: number[];
}

export function dockingPlan(seed: number): DockingPlan {
  const rand = mulberry32(seed);
  const startDeg = rand() * 360;
  const speeds = BASE_SPEEDS.map((v, i) => {
    const s = v * (0.9 + rand() * 0.2);
    // From the 3rd dock on the ring may turn the other way.
    return i >= 2 && rand() < 0.5 ? -s : s;
  });
  return { startDeg, speeds };
}

/** Where the ring is: it turns at one speed from `atMs`, starting at `deg`. */
export interface DockingState {
  streak: number;
  atMs: number;
  deg: number;
}

export const START_STATE: DockingState = { streak: 0, atMs: 0, deg: NaN };

const mod360 = (d: number) => ((d % 360) + 360) % 360;

export function portAngle(
  plan: DockingPlan,
  state: DockingState,
  tMs: number,
): number {
  const deg = Number.isNaN(state.deg) ? plan.startDeg : state.deg;
  return mod360(deg + (plan.speeds[state.streak] * (tMs - state.atMs)) / 1000);
}

/** Degrees between the port and the top. */
export function offTop(deg: number): number {
  const d = mod360(deg);
  return Math.min(d, 360 - d);
}

/** One press: a hit speeds the ring up for the next dock, a miss starts the
 *  streak over. The ring keeps its place either way. */
export function press(
  plan: DockingPlan,
  state: DockingState,
  tMs: number,
): { state: DockingState; hit: boolean } {
  const deg = portAngle(plan, state, tMs);
  const hit = offTop(deg) <= DOCK_TOLERANCE_DEG;
  return {
    hit,
    state: { streak: hit ? state.streak + 1 : 0, atMs: tMs, deg },
  };
}

/** Why a list of press times can't be a real run, or null. */
export function pressesError(presses: unknown): string | null {
  if (!Array.isArray(presses) || presses.length === 0) return "No presses";
  if (presses.length > MAX_PRESSES) return "Too many presses";
  let last = -MIN_GAP_MS;
  for (const t of presses) {
    if (typeof t !== "number" || !Number.isFinite(t)) return "Bad press time";
    if (t < 0 || t > MAX_RUN_MS) return "Press out of range";
    if (t - last < MIN_GAP_MS) return "Presses too close together";
    last = t;
  }
  return null;
}

/** True when the presses dock 5 times in a row (the run ends there). */
export function replayWins(plan: DockingPlan, presses: number[]): boolean {
  let state = START_STATE;
  for (const t of presses) {
    state = press(plan, state, t).state;
    if (state.streak >= DOCKS_TO_WIN) return true;
  }
  return false;
}

/** The press time that lands exactly on top for the current dock, at or after
 *  `fromMs`. Tests and the replay check use it; the game never does. */
export function perfectPressAfter(
  plan: DockingPlan,
  state: DockingState,
  fromMs: number,
): number {
  const speed = plan.speeds[state.streak];
  const now = portAngle(plan, state, fromMs);
  // Degrees left to travel to reach 0 in the spin direction.
  const left = speed > 0 ? mod360(360 - now) : mod360(now);
  return fromMs + (left / Math.abs(speed)) * 1000;
}
