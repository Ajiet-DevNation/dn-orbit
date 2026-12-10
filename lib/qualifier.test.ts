import { describe, expect, it } from "bun:test";
import {
  answerFor,
  answerMatches,
  asOf,
  BOARD_YEAR_GROUPS,
  boardingFor,
  displayYearGroup,
  dockingCodeFor,
  flagFor,
  groupRanks,
  morseFor,
  notSelectedTeams,
  orreryFor,
  passProof,
  passProofOk,
  passwordMatches,
  proposeShortlist,
  qualifierSecret,
  rankTeams,
  secretCheck,
  signRun,
  standingOf,
  type TeamResult,
  teamPassword,
  terminalFor,
  verifyRun,
} from "./qualifier";
import {
  BARCODE_H,
  barcodeBits,
  barcodePixels,
  barcodeWidth,
  KEY_LENGTH,
  makeBoarding,
  sayable,
  vigenere,
} from "./qualifier-boarding";
import { CLAMPS, isGuess, MAX_GUESSES, scoreGuess } from "./qualifier-docking";
import {
  freezesAt,
  hintCost,
  LOCKS,
  lockBySlug,
  mulberry32,
  normalizeAnswer,
  TOTAL_POINTS,
  teamWindow,
  teamWindowState,
  windowState,
} from "./qualifier-locks";
import {
  fromMorse,
  MORSE_CHART,
  morseSteps,
  morseWav,
  toMorse,
} from "./qualifier-morse";
import {
  firstAlignment,
  MAX_TICK,
  moonSlot,
  ORRERY_SIZE,
  orreryPixels,
} from "./qualifier-orrery";
import { encodePng } from "./qualifier-png";
import {
  autoInviteDue,
  hasInvite,
  type InvitedLog,
  inviteFor,
  inviteHoldKey,
  inviteSummary,
  notSelectedSummary,
  parseInviteSummary,
  parseNotSelectedSummary,
  testSubject,
} from "./qualifier-send";
import {
  caesar,
  isUnlockAttempt,
  parseCwd,
  runCommand,
} from "./qualifier-terminal";

const KEY = "k".repeat(40);
const TEAM = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

describe("locks", () => {
  it("totals 1000 points with 20% hints", () => {
    expect(TOTAL_POINTS).toBe(1000);
    expect(LOCKS.map(hintCost)).toEqual([20, 30, 40, 50, 60]);
    expect(lockBySlug("the-perimeter")?.n).toBe(5);
  });

  it("opens and closes on the server clock", () => {
    const q = {
      startsAt: new Date("2026-12-08T18:30:00Z"),
      endsAt: new Date("2026-12-10T18:30:00Z"),
    };
    expect(windowState(q, new Date("2026-12-08T18:29:59Z"))).toBe("before");
    expect(windowState(q, new Date("2026-12-08T18:30:00Z"))).toBe("open");
    expect(windowState(q, new Date("2026-12-10T18:30:00Z"))).toBe("closed");
    expect(freezesAt(q).toISOString()).toBe("2026-12-10T18:20:00.000Z");
  });

  it("normalizes answers however they're typed", () => {
    expect(normalizeAnswer(" dn{ab2c-xy} ")).toBe("AB2CXY");
    expect(normalizeAnswer("Comet 381")).toBe("COMET381");
    expect(normalizeAnswer("DN{")).toBe("DN");
  });
});

describe("secret", () => {
  it("fails loud, naming the variable", () => {
    const old = process.env.QUALIFIER_SECRET;
    process.env.QUALIFIER_SECRET = "short";
    expect(() => qualifierSecret()).toThrow("QUALIFIER_SECRET");
    delete process.env.QUALIFIER_SECRET;
    expect(() => qualifierSecret()).toThrow("QUALIFIER_SECRET");
    process.env.QUALIFIER_SECRET = KEY;
    expect(qualifierSecret()).toBe(KEY);
    if (old === undefined) delete process.env.QUALIFIER_SECRET;
    else process.env.QUALIFIER_SECRET = old;
  });
});

describe("per-team answers", () => {
  it("are stable per team and differ between teams and locks", () => {
    expect(flagFor(KEY, TEAM, 1)).toBe(flagFor(KEY, TEAM, 1));
    expect(flagFor(KEY, TEAM, 1)).toMatch(/^DN\{[A-Z2-7]{12}\}$/);
    expect(flagFor(KEY, TEAM, 1)).not.toBe(flagFor(KEY, OTHER, 1));
    expect(flagFor(KEY, TEAM, 1)).not.toBe(flagFor(KEY, TEAM, 2));
    expect(flagFor(KEY, TEAM, 1)).not.toBe(flagFor("x".repeat(40), TEAM, 1));
    for (const n of [1, 2, 3, 4, 5] as const)
      expect(answerFor(KEY, TEAM, n)).toBe(answerFor(KEY, TEAM, n));
  });

  it("accept any case, spacing and wrapper, and nothing else", () => {
    const flag = flagFor(KEY, TEAM, 5);
    expect(answerMatches(flag, flag)).toBe(true);
    expect(answerMatches(flag, flag.toLowerCase())).toBe(true);
    expect(answerMatches(flag, flag.slice(3, -1))).toBe(true);
    expect(answerMatches(flag, flagFor(KEY, OTHER, 5))).toBe(false);
    expect(answerMatches(flag, "")).toBe(false);
    expect(answerMatches("COMET381", "comet 381")).toBe(true);
    expect(answerMatches("COMET381", "COMET38")).toBe(false);
  });
});

describe("docking codes", () => {
  it("makes a code of 4 different colours, new per run and per team", () => {
    const code = dockingCodeFor(KEY, TEAM, 7);
    expect(isGuess(code)).toBe(true);
    expect(dockingCodeFor(KEY, TEAM, 7)).toEqual(code);
    const runs = new Set(
      Array.from({ length: 40 }, (_, s) => dockingCodeFor(KEY, TEAM, s).join()),
    );
    expect(runs.size).toBeGreaterThan(30);
    const teams = new Set(
      ["a", "b", "c", "d", "e", "f"].map((t) =>
        dockingCodeFor(KEY, t, 7).join(),
      ),
    );
    expect(teams.size).toBeGreaterThan(4);
  });

  it("scores LOCKED and LOOSE clamps", () => {
    const code = [0, 1, 2, 3];
    expect(scoreGuess(code, [0, 1, 2, 3])).toEqual({ locked: 4, loose: 0 });
    expect(scoreGuess(code, [3, 2, 1, 0])).toEqual({ locked: 0, loose: 4 });
    expect(scoreGuess(code, [0, 2, 4, 5])).toEqual({ locked: 1, loose: 1 });
    expect(scoreGuess(code, [4, 5, 4, 5])).toEqual({ locked: 0, loose: 0 });
  });

  it("only takes 4 different colours as a guess", () => {
    expect(isGuess([0, 1, 2, 5])).toBe(true);
    expect(isGuess([0, 1, 2])).toBe(false);
    expect(isGuess([0, 1, 2, 2])).toBe(false);
    expect(isGuess([0, 1, 2, 6])).toBe(false);
    expect(isGuess([0, 1, 2, 1.5])).toBe(false);
    expect(isGuess([0, 1, 2, -1])).toBe(false);
    expect(isGuess("0123")).toBe(false);
  });

  it("can always be cracked inside the guess limit", () => {
    // Keep only codes that fit every answer so far: a careful player.
    const all: number[][] = [];
    for (let a = 0; a < 6; a++)
      for (let b = 0; b < 6; b++)
        for (let c = 0; c < 6; c++)
          for (let d = 0; d < 6; d++)
            if (isGuess([a, b, c, d])) all.push([a, b, c, d]);
    expect(all).toHaveLength(360);
    let worst = 0;
    for (const code of all) {
      let left = all;
      let tries = 0;
      for (;;) {
        const guess = left[0];
        tries++;
        const s = scoreGuess(code, guess);
        if (s.locked === CLAMPS) break;
        left = left.filter((c) => {
          const t = scoreGuess(c, guess);
          return t.locked === s.locked && t.loose === s.loose;
        });
      }
      worst = Math.max(worst, tries);
    }
    expect(worst).toBeLessThanOrEqual(MAX_GUESSES);
  });
});

describe("team passwords", () => {
  const pw = teamPassword(KEY, TEAM);

  it("is 3 groups of 4 easy-to-read symbols, stable per team", () => {
    expect(pw).toMatch(
      /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/,
    );
    expect(teamPassword(KEY, TEAM)).toBe(pw);
    expect(teamPassword(KEY, OTHER)).not.toBe(pw);
    expect(teamPassword("q".repeat(40), TEAM)).not.toBe(pw);
  });

  it("accepts any case, spaces or dashes, only for its own team", () => {
    expect(passwordMatches(KEY, TEAM, pw)).toBe(true);
    expect(
      passwordMatches(KEY, TEAM, ` ${pw.toLowerCase().replace(/-/g, " ")} `),
    ).toBe(true);
    expect(passwordMatches(KEY, OTHER, pw)).toBe(false);
    expect(passwordMatches(KEY, TEAM, "")).toBe(false);
    expect(passwordMatches(KEY, TEAM, "---")).toBe(false);
    expect(passwordMatches(KEY, TEAM, pw.slice(0, -1))).toBe(false);
  });

  it("the device cookie proves the password for one team only", () => {
    const proof = passProof(KEY, TEAM);
    expect(passProofOk(KEY, TEAM, proof)).toBe(true);
    expect(passProofOk(KEY, OTHER, proof)).toBe(false);
    expect(passProofOk(KEY, TEAM, undefined)).toBe(false);
    expect(passProofOk(KEY, TEAM, `${proof}x`)).toBe(false);
    expect(passProofOk(KEY, TEAM, pw)).toBe(false);
  });

  it("secret check tells secrets apart without showing them", () => {
    expect(secretCheck(KEY)).toMatch(/^[0-9a-f]{8}$/);
    expect(secretCheck(KEY)).not.toBe(secretCheck("q".repeat(40)));
    expect(KEY).not.toContain(secretCheck(KEY));
  });
});

describe("run tokens", () => {
  const run = { t: TEAM, s: 42, at: 1_000_000 };

  it("round-trip, and refuse forged or stale ones", () => {
    const token = signRun(KEY, run);
    expect(verifyRun(KEY, token, run.at + 1000)).toEqual(run);
    expect(verifyRun("y".repeat(40), token, run.at + 1000)).toBeNull();
    expect(verifyRun(KEY, token, run.at + 16 * 60_000)).toBeNull();
    const [body, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...run, t: OTHER })).toString(
      "base64url",
    );
    expect(verifyRun(KEY, `${forged}.${sig}`, run.at)).toBeNull();
    expect(verifyRun(KEY, body, run.at)).toBeNull();
    expect(verifyRun(KEY, "nonsense", run.at)).toBeNull();
  });
});

describe("morse", () => {
  it("encodes and decodes", () => {
    expect(toMorse("VVV SOS")).toBe("...- ...- ...- / ... --- ...");
    expect(fromMorse(toMorse("VVV CODE COMET 381"))).toBe("VVV CODE COMET 381");
  });

  it("gives each team its own message", () => {
    const m = morseFor(KEY, TEAM);
    expect(m.text).toMatch(/^VVV CODE [A-Z]+ \d{3}$/);
    expect(m.answer).toBe(m.text.slice(9).replace(" ", ""));
    expect(morseFor(KEY, OTHER).text).not.toBe(m.text);
  });

  it("lists the chart A to Z, then 0 to 9", () => {
    const keys = MORSE_CHART.map(([k]) => k).join("");
    expect(keys).toBe("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789");
  });

  it("can send every beep backwards: dots long, dashes short", () => {
    const tones = (text: string, flip: boolean) =>
      morseSteps(text, 1, flip)
        .filter(([on]) => on)
        .map(([, ms]) => ms);
    // E is one dot; T one dash. Wired backwards, they swap.
    expect(tones("E", true)).toEqual(tones("T", false));
    expect(tones("V", true)).toEqual(tones("V", false).map((ms) => 280 - ms));
    // Same gaps, so the message length barely changes.
    expect(morseSteps("VVV", 1, true).length).toBe(morseSteps("VVV", 1).length);
  });

  it("builds a playable 8-bit WAV of the whole broadcast", () => {
    const wav = morseWav("VVV E");
    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.toString("ascii", 8, 12)).toBe("WAVE");
    expect(wav.readUInt32LE(40)).toBe(wav.length - 44);
    const ms = morseSteps("VVV E").reduce((s, [, d]) => s + d, 0);
    expect(Math.abs(wav.readUInt32LE(40) / 11.025 - ms)).toBeLessThan(50);
  });
});

describe("boarding pass", () => {
  const SAYABLE = /^([BDFGHJKLMNPRSTVZ][AEIOU])*[BDFGHJKLMNPRSTVZ]?$/;

  it("undoes its own Vigenère", () => {
    expect(vigenere("ATTACKATDAWN", "LEMON")).toBe("LXFOPVEFRNHR");
    expect(vigenere("LXFOPVEFRNHR", "LEMON", -1)).toBe("ATTACKATDAWN");
  });

  it("scrambles the code with a sayable key; the flag is the plain code", () => {
    for (const id of [TEAM, OTHER, "a", "b", "c"]) {
      const b = boardingFor(KEY, id);
      expect(b.key).toHaveLength(KEY_LENGTH);
      expect(b.key).toMatch(SAYABLE);
      expect(b.plain).toMatch(/^[A-Z]{12}$/);
      expect(b.scrambled).not.toBe(b.plain);
      expect(vigenere(b.scrambled, b.key, -1)).toBe(b.plain);
      expect(answerFor(KEY, id, 1)).toBe(`DN{${b.plain}}`);
      expect(answerMatches(answerFor(KEY, id, 1), `DN{${b.scrambled}}`)).toBe(
        false,
      );
    }
  });

  it("barcode reads back to the key: wide 1, thin 0, five bars a letter, A = 1", () => {
    const bits = barcodeBits("MIRAK");
    expect(bits).toHaveLength(25);
    const letters = [];
    for (let i = 0; i < bits.length; i += 5)
      letters.push(
        String.fromCharCode(
          64 + bits.slice(i, i + 5).reduce((n, b) => n * 2 + b, 0),
        ),
      );
    expect(letters.join("")).toBe("MIRAK");
    expect(bits.slice(0, 5)).toEqual([0, 1, 1, 0, 1]);
  });

  it("draws the barcode so only bar widths carry the bits", () => {
    const bits = barcodeBits(boardingFor(KEY, TEAM).key);
    const w = barcodeWidth(bits);
    const px = barcodePixels(bits);
    expect(px.length).toBe(w * BARCODE_H * 3);
    // Measure dark runs along the middle row.
    const y = BARCODE_H >> 1;
    const runs: number[] = [];
    let run = 0;
    for (let x = 0; x < w; x++) {
      const dark = px[(y * w + x) * 3] < 100;
      if (dark) run++;
      else if (run) {
        runs.push(run);
        run = 0;
      }
    }
    expect(runs.map((r) => (r > 16 ? 1 : 0))).toEqual(bits);
  });

  it("keys spread out and are never rude", () => {
    const rand = mulberry32(7);
    const keys = Array.from({ length: 2000 }, () => sayable(rand, 5));
    for (const k of keys) expect(k).toMatch(SAYABLE);
    expect(new Set(keys).size).toBeGreaterThan(1500);
    const teams = Array.from(
      { length: 200 },
      (_, i) => makeBoarding(mulberry32(i)).plain,
    );
    expect(new Set(teams).size).toBe(200);
  });
});

describe("orrery", () => {
  const ids = [TEAM, OTHER, ...Array.from({ length: 30 }, (_, i) => `o${i}`)];

  it("answer is the first tick after 0 with all four moons on the line", () => {
    for (const id of ids.slice(0, 6)) {
      const o = orreryFor(KEY, id);
      for (const m of o.moons) expect(moonSlot(m, o.answer)).toBe(0);
      for (let t = 1; t < o.answer; t++)
        expect(o.moons.every((m) => moonSlot(m, t) === 0)).toBe(false);
      expect(answerFor(KEY, id, 4)).toBe(String(o.answer));
    }
  });

  it("can't be watched or guessed: far past the last tick shown", () => {
    for (const id of ids) {
      const o = orreryFor(KEY, id);
      expect(o.answer).toBeGreaterThan(MAX_TICK * 4);
      expect(new Set(o.moons.map((m) => m.p)).size).toBe(4);
      for (const m of o.moons) {
        expect(m.k).toBeGreaterThanOrEqual(2);
        expect(m.k).toBeLessThanOrEqual(m.p - 2);
        expect(m.c).toBeLessThan(m.p);
        // Each moon does cross the line inside the ticks shown.
        expect(moonSlot(m, m.c)).toBe(0);
        expect(moonSlot(m, m.c + m.p)).toBe(0);
        expect(m.c + m.p).toBeLessThanOrEqual(MAX_TICK);
      }
    }
    const answers = new Set(ids.map((id) => orreryFor(KEY, id).answer));
    expect(answers.size).toBeGreaterThan(ids.length - 2);
  });

  it("firstAlignment solves small systems by hand", () => {
    // t ≡ 2 (3), t ≡ 3 (5): 8.
    expect(
      firstAlignment([
        { p: 3, c: 2, k: 1 },
        { p: 5, c: 3, k: 1 },
      ]),
    ).toBe(8);
    // All on the line at 0: next time is the product.
    expect(
      firstAlignment([
        { p: 3, c: 0, k: 1 },
        { p: 5, c: 0, k: 1 },
      ]),
    ).toBe(15);
  });

  it("draws frames as valid PNGs that change tick to tick", () => {
    const o = orreryFor(KEY, TEAM);
    const a = orreryPixels(o, 0);
    const b = orreryPixels(o, 1);
    expect(a.length).toBe(ORRERY_SIZE * ORRERY_SIZE * 3);
    expect(Buffer.compare(Buffer.from(a), Buffer.from(b))).not.toBe(0);
    const png = encodePng(a, ORRERY_SIZE, ORRERY_SIZE);
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(png.length).toBeLessThan(800_000);
  });
});

describe("terminal", () => {
  const world = terminalFor(KEY, TEAM);
  const flag = flagFor(KEY, TEAM, 5);
  const run = (line: string, cwd = "") => runCommand(world, cwd, line, flag);

  it("walks the whole trail to the flag", () => {
    expect(run("cat readme.txt").output).toContain("MAINTENANCE");
    const grep = run("grep maintenance logs").output;
    const changes = grep
      .split("\n")
      .filter((l) => l.includes("SHIFT CODE"))
      .map((l) => ({
        day: Number(l.match(/^day(\d+)\.log/)?.[1]),
        shift: Number(l.match(/SET TO (\d+)/)?.[1]),
      }));
    expect(changes).toEqual(world.changes);
    expect(run("ls").output).not.toContain(".vault");
    expect(run("ls -a").output).toContain(".vault/");
    const note = run("cat .vault/note.txt").output;
    const written = Number(note.match(/ON DAY (\d+)/)?.[1]);
    expect(written).toBe(world.writtenDay);
    const inUse = changes.filter((c) => c.day < written).at(-1)?.shift;
    expect(inUse).toBe(world.shift);
    const lines = run("cat .vault/lock.enc").output.split("\n");
    expect(lines).toHaveLength(4);
    const real = lines
      .map((l) => caesar(l, -world.shift))
      .filter((l) => l.startsWith("OVERRIDE PHRASE: "));
    expect(real).toEqual([`OVERRIDE PHRASE: ${world.phrase}`]);
    const out = run(
      `unlock ${world.phrase.toLowerCase().replaceAll("-", " ")}`,
    );
    expect(out.unlocked).toBe(true);
    expect(out.output).toContain(flag);
  });

  it("hides one phrase per shift code, and only the right one unlocks", () => {
    const lines = run("cat .vault/lock.enc").output.split("\n");
    const phrases = world.changes.map(({ shift }) =>
      lines
        .map((l) => caesar(l, -shift))
        .find((l) => l.startsWith("OVERRIDE PHRASE: "))
        ?.slice(17),
    );
    expect(new Set(phrases).size).toBe(4);
    expect(phrases).toContain(world.phrase);
    expect(world.decoys).toHaveLength(3);
    for (const p of world.decoys) {
      expect(phrases).toContain(p);
      expect(run(`unlock ${p}`).unlocked).toBe(false);
    }
  });

  it("puts the written day strictly between shift changes, every team", () => {
    for (const id of [TEAM, OTHER, "a", "b", "c", "d", "e", "f", "g", "h"]) {
      const w = terminalFor(KEY, id);
      const days = w.changes.map((c) => c.day);
      expect(days).toHaveLength(4);
      expect(new Set(w.changes.map((c) => c.shift)).size).toBe(4);
      expect(w.changes.every((c) => c.shift >= 1 && c.shift <= 25)).toBe(true);
      expect(w.changes.some((c) => c.shift === 13)).toBe(false);
      expect(days).not.toContain(w.writtenDay);
      expect(w.writtenDay).toBeGreaterThan(days[0]);
      expect(w.writtenDay).toBeLessThanOrEqual(40);
      expect(w.changes.filter((c) => c.day < w.writtenDay).at(-1)?.shift).toBe(
        w.shift,
      );
    }
  });

  it("never gives the flag for a wrong phrase or the decoy", () => {
    expect(run("unlock ORBIT-THRUST-00").unlocked).toBe(false);
    const decoy = run("cat .vault/old_lock.enc").output;
    expect(decoy).not.toContain(world.phrase);
    expect(run("unlock").output).toContain("USAGE");
    for (const cmd of ["ls -a", "cat readme.txt", "grep FLAG logs", "help"])
      expect(run(cmd).output).not.toContain(flag);
  });

  it("knows which lines try a phrase", () => {
    expect(isUnlockAttempt("unlock ORBIT THRUST 47")).toBe(true);
    expect(isUnlockAttempt("  UNLOCK x")).toBe(true);
    expect(isUnlockAttempt("unlock")).toBe(false);
    expect(isUnlockAttempt("unlock - -")).toBe(false);
    expect(isUnlockAttempt("cat unlock")).toBe(false);
  });

  it("moves between folders and stays inside home", () => {
    const cd = run("cd logs");
    expect(cd.cwd).toBe("logs");
    expect(run("ls", "logs").output).toContain("day01.log");
    expect(run("cd ..", "logs").cwd).toBe("");
    expect(run("cd ..").output).toContain("CANNOT LEAVE");
    expect(run("cd readme.txt").output).toContain("NOT A FOLDER");
    expect(run("cat logs").output).toContain("IS A FOLDER");
    expect(run("cat ~/.vault/note.txt", "logs").output).toContain("SHIFTED");
    expect(run("rm -rf /").output).toContain("NOT FOUND");
    expect(parseCwd("~/logs", world)).toBe("logs");
    expect(parseCwd("~/../etc", world)).toBe("");
    expect(parseCwd(42, world)).toBe("");
  });

  it("builds a different world per team", () => {
    expect(terminalFor(KEY, OTHER).phrase).not.toBe(world.phrase);
  });
});

describe("ranking", () => {
  const t = (
    id: string,
    points: number[],
    lastMin: number,
    hints = 0,
    years: unknown[] = ["1st", "1st", "1st", "1st"],
    size = 4,
  ): TeamResult => ({
    id,
    name: id,
    size,
    years,
    solves: points.map((p, i) => ({
      lock: i + 1,
      points: p,
      solvedAt: new Date(Date.UTC(2026, 11, 9, 10, lastMin - i)),
    })),
    hints: Array.from({ length: hints }, (_, i) => ({
      lock: i + 1,
      cost: 20,
      takenAt: new Date(Date.UTC(2026, 11, 9, 9)),
    })),
  });

  it("ranks by score, then who got there first, then fewer hints", () => {
    const r = rankTeams([
      t("slow", [100, 150], 50),
      t("fast", [100, 150], 10),
      t("top", [300], 59),
      t("none", [], 0),
    ]);
    expect(r.map((x) => x.id)).toEqual(["top", "fast", "slow", "none"]);
    expect(r.map((x) => x.rank)).toEqual([1, 2, 3, 4]);
    expect(r[3].lastAt).toBeNull();
  });

  it("subtracts hint costs and shares a rank on a full tie", () => {
    const r = rankTeams([t("a", [100], 5, 1), t("b", [100], 5, 1)]);
    expect(r[0].score).toBe(80);
    expect(r.map((x) => x.rank)).toEqual([1, 1]);
  });

  it("counts a late hint as the time a team reached its score", () => {
    const at = (min: number) => new Date(Date.UTC(2026, 11, 9, 10, min));
    // Both end on 80: "late" got there at its hint (min 40), "early" at its
    // capture (min 20).
    const late: TeamResult = {
      ...t("late", [], 0),
      solves: [{ lock: 1, points: 100, solvedAt: at(5) }],
      hints: [{ lock: 2, cost: 20, takenAt: at(40) }],
    };
    const early: TeamResult = {
      ...t("early", [], 0),
      solves: [{ lock: 1, points: 100, solvedAt: at(20) }],
      hints: [{ lock: 2, cost: 20, takenAt: at(10) }],
    };
    const r = rankTeams([late, early]);
    expect(r.map((x) => x.id)).toEqual(["early", "late"]);
    expect(r[1].lastAt).toEqual(at(40));
  });

  it("shows the board as it stood at the freeze", () => {
    const team = t("a", [100, 150], 30);
    const frozen = asOf(team, new Date(Date.UTC(2026, 11, 9, 10, 30)));
    expect(frozen.solves).toHaveLength(1);
    expect(asOf(team, null)).toBe(team);
  });
});

describe("test team window", () => {
  const q = {
    startsAt: new Date("2026-12-08T15:30:00Z"),
    endsAt: new Date("2026-12-09T18:29:59Z"),
  };
  it("lets a test team play before the window, never after it", () => {
    const early = new Date("2026-12-06T10:00:00Z");
    expect(windowState(q, early)).toBe("before");
    expect(teamWindowState(q, false, early)).toBe("before");
    expect(teamWindowState(q, true, early)).toBe("open");
    const late = new Date("2026-12-10T00:00:00Z");
    expect(teamWindowState(q, true, late)).toBe("closed");
    expect(teamWindowState(q, false, late)).toBe("closed");
  });

  it("keeps a test team to its own rehearsal window when one is set", () => {
    const t = {
      ...q,
      testStartsAt: new Date("2026-12-06T13:30:00Z"),
      testEndsAt: new Date("2026-12-06T15:30:00Z"),
    };
    const at = (iso: string) => new Date(iso);
    expect(teamWindowState(t, true, at("2026-12-06T13:00:00Z"))).toBe("before");
    expect(teamWindowState(t, true, at("2026-12-06T14:00:00Z"))).toBe("open");
    expect(teamWindowState(t, true, at("2026-12-06T16:00:00Z"))).toBe("closed");
    // Real teams never see it.
    expect(teamWindowState(t, false, at("2026-12-06T14:00:00Z"))).toBe(
      "before",
    );
    expect(teamWindow(t, true).endsAt).toEqual(t.testEndsAt);
    expect(teamWindow(q, true).startsAt).toBeNull();
  });
});

describe("display year groups", () => {
  it("keeps 4th separate from 3rd", () => {
    expect(displayYearGroup(["4th", "4th", "2nd"])).toBe("4th");
    expect(displayYearGroup(["4th", "3rd", "2nd", "2nd"])).toBe("2nd");
  });

  it("takes the majority, the younger year on a tie", () => {
    expect(displayYearGroup(["3rd", "3rd", "1st"])).toBe("3rd");
    expect(displayYearGroup(["4th", "3rd"])).toBe("3rd");
    expect(displayYearGroup(["2nd", "1st"])).toBe("1st");
    expect(displayYearGroup(["3rd", "3rd", "1st", "1st", "2nd"])).toBe("1st");
    expect(displayYearGroup([null, "", "5th"])).toBeNull();
    expect(displayYearGroup([])).toBeNull();
    expect(BOARD_YEAR_GROUPS).toEqual(["1st", "2nd", "3rd", "4th"]);
  });

  it("ranks each year separately; ties share within a year only", () => {
    // Local factory (the existing describes keep their own): one solve worth
    // `score`, reached earlier the higher the score; years filled or empty.
    const a = (id: string, score: number, year: string | null): TeamResult => ({
      id,
      name: id,
      size: 4,
      years: year ? Array(4).fill(year) : [],
      solves: [
        {
          lock: 1,
          points: score,
          solvedAt: new Date(Date.UTC(2026, 11, 9, 0, 1000 - score)),
        },
      ],
      hints: [],
    });
    const teams = [
      a("first-a", 100, "1st"),
      a("first-b", 100, "1st"), // full tie with first-a inside 1st
      a("third-a", 100, "3rd"), // same score, different year: own #1
      a("fourth-a", 50, "4th"),
      a("none-a", 999, null), // years: [] -> null group
    ];
    const ranks = groupRanks(teams);
    expect(ranks.get("first-a")).toEqual({ group: "1st", groupRank: 1 });
    expect(ranks.get("first-b")).toEqual({ group: "1st", groupRank: 1 });
    expect(ranks.get("third-a")).toEqual({ group: "3rd", groupRank: 1 });
    expect(ranks.get("fourth-a")).toEqual({ group: "4th", groupRank: 1 });
    expect(ranks.get("none-a")).toEqual({ group: null, groupRank: null });
  });
});

describe("proposeShortlist", () => {
  const team = (
    id: string,
    score: number,
    year: string,
    size = 4,
  ): TeamResult => ({
    id,
    name: id,
    size,
    years: Array(size).fill(year),
    solves: score
      ? [
          {
            lock: 1,
            points: score,
            solvedAt: new Date(Date.UTC(2026, 11, 9, 0, 1000 - score)),
          },
        ]
      : [],
    hints: [],
  });

  it("seats the top 12 by rank, whatever their year", () => {
    // 3rd-years hold the top 10, so they take 10 of the 12 seats.
    const teams = [
      ...Array.from({ length: 10 }, (_, i) =>
        team(`third-${i}`, 900 - i * 10, "3rd"),
      ),
      ...Array.from({ length: 5 }, (_, i) =>
        team(`second-${i}`, 500 - i * 10, "2nd"),
      ),
      team("first-a", 100, "1st"),
    ];
    const ranked = rankTeams(teams);
    const p = proposeShortlist(ranked, 12, 4);
    const of = (d: string | null) =>
      ranked.filter((t) => p.get(t.id) === d).map((t) => t.id);
    expect(of("shortlisted")).toEqual([
      ...Array.from({ length: 10 }, (_, i) => `third-${i}`),
      "second-0",
      "second-1",
    ]);
    expect(of("waitlisted")).toEqual(["second-2", "second-3", "second-4"]);
    expect(p.get("first-a")).toBeNull();
  });

  it("waitlists only the next 3 best teams; the rest get no decision", () => {
    const teams = Array.from({ length: 20 }, (_, i) =>
      team(`t${i}`, 900 - i * 10, ["1st", "2nd", "3rd"][i % 3]),
    );
    const ranked = rankTeams(teams);
    const p = proposeShortlist(ranked, 12, 4);
    const of = (d: string | null) =>
      ranked.filter((t) => p.get(t.id) === d).map((t) => t.id);
    expect(of("shortlisted")).toHaveLength(12);
    expect(of("waitlisted")).toEqual(["t12", "t13", "t14"]);
    expect(of(null)).toEqual(["t15", "t16", "t17", "t18", "t19"]);
    expect(proposeShortlist(ranked, 12, 4, 0).get("t12")).toBeNull();
  });

  it("skips ineligible teams, so the next eligible ones move up", () => {
    // Rank 2 (3 members) and a 0-point team never take a place.
    const teams = Array.from({ length: 16 }, (_, i) =>
      team(`t${i}`, 900 - i * 10, "1st", i === 1 ? 3 : 4),
    );
    teams.push(team("zero", 0, "2nd"));
    const ranked = rankTeams(teams);
    const p = proposeShortlist(ranked, 12, 4);
    const of = (d: string | null) =>
      ranked.filter((t) => p.get(t.id) === d).map((t) => t.id);
    expect(of("shortlisted")).toEqual(
      [0, ...Array.from({ length: 11 }, (_, i) => i + 2)].map((i) => `t${i}`),
    );
    expect(of("waitlisted")).toEqual(["t13", "t14", "t15"]);
    expect(of(null)).toEqual(["t1", "zero"]);
  });

  it("follows the seat count it is given", () => {
    const ranked = rankTeams(
      Array.from({ length: 10 }, (_, i) => team(`t${i}`, 900 - i * 10, "1st")),
    );
    const p = proposeShortlist(ranked, 5, 4);
    expect(ranked.filter((t) => p.get(t.id) === "shortlisted")).toHaveLength(5);
    expect(p.get("t5")).toBe("waitlisted");
    expect(p.get("t7")).toBe("waitlisted");
    expect(p.get("t8")).toBeNull();
  });

  it("never seats a small team or one that scored nothing", () => {
    const p = proposeShortlist(
      rankTeams([team("small", 900, "1st", 3), team("zero", 0, "1st")]),
      12,
      4,
    );
    expect(p.get("small")).toBeNull();
    expect(p.get("zero")).toBeNull();
  });
});

describe("not selected", () => {
  const t = (id: string, decision: "shortlisted" | "waitlisted" | null) => ({
    id,
    decision,
  });

  it("is only a team with no decision that wasn't proposed either", () => {
    const proposal = new Map<string, "shortlisted" | "waitlisted" | null>([
      ["picked", "shortlisted"],
      ["waiting", "waitlisted"],
      // Proposed but its results send hasn't reached it yet.
      ["pending", "waitlisted"],
      ["out", null],
      // An admin's own pick from outside the proposal.
      ["manual", null],
    ]);
    const teams = [
      t("picked", "shortlisted"),
      t("waiting", "waitlisted"),
      t("pending", null),
      t("out", null),
      t("manual", "shortlisted"),
      t("unknown", null),
    ];
    expect(notSelectedTeams(teams, proposal).map((x) => x.id)).toEqual([
      "out",
      "unknown",
    ]);
  });

  it("gives a standing only to teams that played", () => {
    const base = { name: "x", size: 4, years: [], lastAt: null, rank: 7 };
    const at = new Date(Date.UTC(2026, 11, 9));
    expect(
      standingOf({ ...base, id: "a", score: 0, solves: [], hints: [] }),
    ).toBeNull();
    expect(
      standingOf({
        ...base,
        id: "b",
        score: 300,
        solves: [{ lock: 1, points: 300, solvedAt: at }],
        hints: [],
      }),
    ).toEqual({ rank: 7, score: 300 });
    expect(
      standingOf({
        ...base,
        id: "c",
        score: -50,
        solves: [],
        hints: [{ lock: 1, cost: 50, takenAt: at }],
      }),
    ).toEqual({ rank: 7, score: -50 });
  });
});

describe("qualifier sends", () => {
  const q = {
    eventId: "e",
    startsAt: new Date("2026-12-08T15:30:00Z"),
    endsAt: new Date("2026-12-09T18:29:59Z"),
    seats: 12,
    event: {
      title: "Capture The Flag 2.0",
      eventDate: new Date("2026-12-11T11:00:00Z"),
      location: "Room 426",
    },
  };

  it("reads back the registration and team an invite row names", () => {
    const id = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    const team = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    expect(parseInviteSummary(inviteSummary(id, team))).toEqual({
      registrationId: id,
      teamId: team,
    });
    // Rows written before the team was recorded still parse, team unknown.
    expect(
      parseInviteSummary(`Qualifier invite sent to registration ${id}`),
    ).toEqual({ registrationId: id, teamId: null });
    expect(
      parseInviteSummary("Qualifier invite sent to registration x"),
    ).toBeNull();
    expect(parseInviteSummary(`${inviteSummary(id, team)} extra`)).toBeNull();
  });

  it("counts legacy rows as invited for any team, new rows per team", () => {
    const log: InvitedLog = {
      teams: new Set(["r1:t1"]),
      legacy: new Set(["r2"]),
    };
    expect(hasInvite(log, "r1", "t1")).toBe(true);
    expect(hasInvite(log, "r1", "t2")).toBe(false); // recreated team: not invited
    expect(hasInvite(log, "r2", "t9")).toBe(true); // legacy: invited before this change
    expect(hasInvite(log, "r3", "t1")).toBe(false);
  });

  it("auto-invite is due only while open, for real teams not yet invited", () => {
    const win = {
      startsAt: new Date("2026-12-09T15:30:00Z"),
      endsAt: new Date("2026-12-10T18:29:59Z"),
    };
    const invited: InvitedLog = {
      teams: new Set(["r1:t1"]),
      legacy: new Set(),
    };
    const due = (over: Partial<Parameters<typeof autoInviteDue>[0]>) =>
      autoInviteDue({
        qualifier: win,
        isTestTeam: false,
        invited,
        registrationId: "r2",
        teamId: "t1",
        now: new Date("2026-12-09T16:00:00Z"),
        ...over,
      });
    expect(due({})).toBe(true);
    expect(due({ qualifier: null })).toBe(false);
    expect(due({ now: new Date("2026-12-09T15:29:59Z") })).toBe(false); // not open yet
    expect(due({ now: win.startsAt })).toBe(true); // opens at startsAt
    expect(due({ now: win.endsAt })).toBe(false); // over at endsAt
    expect(due({ isTestTeam: true })).toBe(false);
    expect(due({ registrationId: "r1" })).toBe(false); // already invited, this team
    expect(due({ registrationId: "r1", teamId: "t2" })).toBe(true); // recreated team
  });

  it("send holds are per registration and team, so a recreated team is not held by the old invite", () => {
    expect(inviteHoldKey("r1", "t1")).toBe("qual-invite-send:r1:t1");
    expect(inviteHoldKey("r1", "t2")).not.toBe(inviteHoldKey("r1", "t1"));
    expect(inviteHoldKey("r2", "t1")).not.toBe(inviteHoldKey("r1", "t1"));
  });

  it("reads back the registration and team a not-picked row names", () => {
    const reg = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    const team = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    expect(parseNotSelectedSummary(notSelectedSummary(reg, team))).toBe(
      `${reg}:${team}`,
    );
    expect(parseNotSelectedSummary(inviteSummary(reg, team))).toBeNull();
    expect(
      parseNotSelectedSummary(`${notSelectedSummary(reg, team)} x`),
    ).toBeNull();
  });

  it("invites carry the team's own password and the IST window", () => {
    const m = {
      id: "r",
      name: "Dee",
      email: "d@example.com",
      team: { id: TEAM, name: "Testing" },
    };
    const mail = inviteFor(q, m, KEY);
    expect(mail.text).toContain(teamPassword(KEY, TEAM));
    expect(mail.text).not.toContain(teamPassword(KEY, OTHER));
    expect(mail.text).toContain("8 Dec, 9:00 pm to 9 Dec, 11:59 pm IST");
    expect(testSubject(mail.subject)).toBe(`[TEST] ${mail.subject}`);
  });
});
