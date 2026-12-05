// Lock 2, Docking Codes: VAULT locks the 4 docking clamps with a code of 4
// different colours out of 6. Each guess says how many clamps are LOCKED
// (right colour, right clamp) and LOOSE (right colour, wrong clamp). The code
// is new every run and lives only on the server (lib/qualifier.ts
// dockingCodeFor); this file is the shared rules, safe for the browser.

import { randInt } from "./qualifier-locks";

export const CLAMPS = 4;
export const MAX_GUESSES = 8;

/** Index = colour id. `key` is what a colour-blind player reads. */
export const COLOURS = [
  { key: "R", name: "RED" },
  { key: "O", name: "ORANGE" },
  { key: "Y", name: "YELLOW" },
  { key: "G", name: "GREEN" },
  { key: "B", name: "BLUE" },
  { key: "V", name: "VIOLET" },
] as const;

/** CLAMPS distinct colour ids, in clamp order. */
export type Code = number[];

/** A random code: CLAMPS different colours, any order. */
export function makeCode(rand: () => number): Code {
  const ids = COLOURS.map((_, i) => i);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = randInt(rand, 0, i);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, CLAMPS);
}

/** True for CLAMPS distinct colour ids. */
export function isGuess(g: unknown): g is Code {
  return (
    Array.isArray(g) &&
    g.length === CLAMPS &&
    g.every((c) => Number.isInteger(c) && c >= 0 && c < COLOURS.length) &&
    new Set(g).size === CLAMPS
  );
}

/** Colours repeat in neither, so LOOSE is just "in the code, wrong clamp". */
export function scoreGuess(
  code: Code,
  guess: Code,
): { locked: number; loose: number } {
  let locked = 0;
  let loose = 0;
  guess.forEach((c, i) => {
    if (code[i] === c) locked++;
    else if (code.includes(c)) loose++;
  });
  return { locked, loose };
}
