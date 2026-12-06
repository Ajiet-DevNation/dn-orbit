import { describe, expect, it } from "bun:test";
import {
  answerFor,
  answerMatches,
  asOf,
  dockingCodeFor,
  flagFor,
  morseFor,
  passProof,
  passProofOk,
  passwordMatches,
  platesFor,
  proposeShortlist,
  qualifierSecret,
  rankTeams,
  secretCheck,
  signRun,
  type TeamResult,
  teamPassword,
  terminalFor,
  verifyRun,
  yearGroup,
} from "./qualifier";
import { CLAMPS, isGuess, MAX_GUESSES, scoreGuess } from "./qualifier-docking";
import {
  freezesAt,
  hintCost,
  LOCKS,
  lockBySlug,
  mulberry32,
  normalizeAnswer,
  TOTAL_POINTS,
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
  codeWord,
  encodePng,
  GRID_COLS,
  PLATE_H,
  PLATE_W,
  platePixels,
} from "./qualifier-plates";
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

describe("plates", () => {
  it("hides six movers whose cells spell the word, left to right", () => {
    for (const id of [TEAM, OTHER, "a", "b", "c"]) {
      const p = platesFor(KEY, id);
      expect(p.word).toMatch(/^([BDFGHJKLMNPRSTVZ][AEIOU]){3}$/);
      expect(p.movers).toHaveLength(6);
      const cols = p.movers.map((m) => m.col);
      expect([...cols].sort((a, b) => a - b)).toEqual(cols);
      expect(new Set(cols).size).toBe(6);
      expect(
        p.movers.map((m) => p.letters[m.row * GRID_COLS + m.col]).join(""),
      ).toBe(p.word);
      for (const m of p.movers) {
        const d = Math.hypot(m.a.x - m.b.x, m.a.y - m.b.y);
        expect(d).toBeGreaterThanOrEqual(7);
        expect(d).toBeLessThanOrEqual(12);
      }
    }
  });

  it("adds flickering decoys that never move or share a mover's cell", () => {
    for (const id of [TEAM, OTHER, "a", "b", "c"]) {
      const p = platesFor(KEY, id);
      expect(p.flickers).toHaveLength(5);
      const cells = new Set(
        [...p.movers, ...p.flickers].map((c) => c.row * GRID_COLS + c.col),
      );
      expect(cells.size).toBe(11);
      for (const f of p.flickers) {
        expect(Math.abs(f.a - f.b)).toBeGreaterThanOrEqual(120);
        expect(f.x).toBeGreaterThan((f.col * PLATE_W) / GRID_COLS);
        expect(f.x).toBeLessThan(((f.col + 1) * PLATE_W) / GRID_COLS);
      }
    }
  });

  it("makes sayable code words that spread out (no short list to guess)", () => {
    const rand = mulberry32(7);
    const words = Array.from({ length: 2000 }, () => codeWord(rand));
    for (const w of words)
      expect(w).toMatch(/^([BDFGHJKLMNPRSTVZ][AEIOU]){3}$/);
    expect(new Set(words).size).toBeGreaterThan(1990);
    for (const bad of ["HARAMI", "KAMINA", "LODA", "PENI", "RAPE", "NIG"])
      expect(words.some((w) => w.includes(bad))).toBe(false);
    const teams = Array.from(
      { length: 200 },
      (_, i) => platesFor(KEY, `t${i}`).word,
    );
    expect(new Set(teams).size).toBeGreaterThan(195);
  });

  it("grid letters don't give the code word's pattern away", () => {
    let vowels = 0;
    let cells = 0;
    for (let i = 0; i < 50; i++) {
      const p = platesFor(KEY, `g${i}`);
      const movers = new Set(p.movers.map((m) => m.row * GRID_COLS + m.col));
      p.letters.forEach((l, k) => {
        if (movers.has(k)) return;
        cells++;
        if ("AEIOU".includes(l)) vowels++;
      });
    }
    expect(vowels / cells).toBeGreaterThan(0.42);
    expect(vowels / cells).toBeLessThan(0.58);
  });

  it("draws both plates as valid PNGs that differ", () => {
    const p = platesFor(KEY, TEAM);
    const a = platePixels(p, "a", mulberry32(p.noise.a));
    const b = platePixels(p, "b", mulberry32(p.noise.b));
    expect(a.length).toBe(PLATE_W * PLATE_H * 3);
    expect(Buffer.compare(Buffer.from(a), Buffer.from(b))).not.toBe(0);
    const png = encodePng(a, PLATE_W, PLATE_H);
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(png.length).toBeLessThan(1_500_000);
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

describe("year groups", () => {
  it("takes the majority, the younger year on a tie, 4th with 3rd", () => {
    expect(yearGroup(["3rd", "3rd", "1st"])).toBe("3rd");
    expect(yearGroup(["3rd", "3rd", "1st", "1st", "2nd"])).toBe("1st");
    expect(yearGroup(["4th", "4th", "2nd"])).toBe("3rd");
    expect(yearGroup(["4th", "3rd", "2nd", "2nd"])).toBe("2nd");
    expect(yearGroup([null, ""])).toBeNull();
    expect(yearGroup([])).toBeNull();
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

  it("gives each year 4 of 12 seats by rank", () => {
    const teams = ["1st", "2nd", "3rd"].flatMap((y) =>
      Array.from({ length: 6 }, (_, i) => team(`${y}-${i}`, 600 - i * 50, y)),
    );
    const p = proposeShortlist(rankTeams(teams), 12, 4);
    for (const y of ["1st", "2nd", "3rd"]) {
      for (let i = 0; i < 4; i++)
        expect(p.get(`${y}-${i}`)).toBe("shortlisted");
      for (let i = 4; i < 6; i++) expect(p.get(`${y}-${i}`)).toBe("waitlisted");
    }
  });

  it("hands a short group's seats to the best remaining teams", () => {
    const teams = [
      team("first-a", 100, "1st"),
      ...Array.from({ length: 10 }, (_, i) =>
        team(`third-${i}`, 900 - i * 10, "3rd"),
      ),
      ...Array.from({ length: 5 }, (_, i) =>
        team(`second-${i}`, 500 - i * 10, "2nd"),
      ),
    ];
    const p = proposeShortlist(rankTeams(teams), 12, 4);
    const picked = [...p]
      .filter(([, v]) => v === "shortlisted")
      .map(([k]) => k);
    expect(picked).toHaveLength(12);
    expect(picked).toContain("first-a");
    // 4 of 2nd, then the spare 3 seats go to the next best: 3rd-years.
    expect(picked.filter((k) => k.startsWith("second"))).toHaveLength(4);
    expect(picked.filter((k) => k.startsWith("third"))).toHaveLength(7);
  });

  it("never seats a small team or one that scored nothing", () => {
    const p = proposeShortlist(
      rankTeams([team("small", 900, "1st", 3), team("zero", 0, "1st")]),
      12,
      4,
    );
    expect(p.get("small")).toBe("waitlisted");
    expect(p.get("zero")).toBe("waitlisted");
  });
});
