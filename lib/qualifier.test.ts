import { describe, expect, it } from "bun:test";
import {
  answerFor,
  answerMatches,
  asOf,
  flagFor,
  morseFor,
  platesFor,
  proposeShortlist,
  qualifierSecret,
  rankTeams,
  signRun,
  type TeamResult,
  terminalFor,
  verifyRun,
  yearGroup,
} from "./qualifier";
import {
  DOCKS_TO_WIN,
  dockingPlan,
  MIN_GAP_MS,
  offTop,
  perfectPressAfter,
  press,
  pressesError,
  replayWins,
  START_STATE,
} from "./qualifier-docking";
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
import { fromMorse, morseSteps, morseWav, toMorse } from "./qualifier-morse";
import {
  encodePng,
  GRID_COLS,
  PLATE_H,
  PLATE_W,
  PLATE_WORDS,
  platePixels,
} from "./qualifier-plates";
import { caesar, parseCwd, runCommand } from "./qualifier-terminal";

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

describe("docking", () => {
  const plan = dockingPlan(1234);

  /** Presses a bot would make: perfect, 1 s apart. */
  function perfectRun(skew = 0) {
    let state = START_STATE;
    let t = 1000;
    const presses: number[] = [];
    while (state.streak < DOCKS_TO_WIN) {
      t = perfectPressAfter(plan, state, t + MIN_GAP_MS) + skew;
      presses.push(t);
      state = press(plan, state, t).state;
      if (presses.length > 20) break;
    }
    return presses;
  }

  it("is the same run for the same seed", () => {
    expect(dockingPlan(1234)).toEqual(plan);
    expect(dockingPlan(1235)).not.toEqual(plan);
  });

  it("wins with five docks in a row, inside the tolerance", () => {
    expect(replayWins(plan, perfectRun())).toBe(true);
    expect(replayWins(plan, perfectRun(60))).toBe(true);
  });

  it("loses when every press is off the port", () => {
    expect(replayWins(plan, perfectRun(250))).toBe(false);
  });

  it("starts the streak over on a miss", () => {
    let state = START_STATE;
    const hit = perfectPressAfter(plan, state, 500);
    state = press(plan, state, hit).state;
    expect(state.streak).toBe(1);
    const miss = perfectPressAfter(plan, state, hit + MIN_GAP_MS) + 300;
    expect(press(plan, state, miss).state.streak).toBe(0);
  });

  it("refuses press lists no person could make", () => {
    expect(pressesError([])).not.toBeNull();
    expect(pressesError([100, 150])).toContain("close");
    expect(pressesError([-1])).not.toBeNull();
    expect(pressesError(["1"])).not.toBeNull();
    expect(pressesError([Number.NaN])).not.toBeNull();
    expect(
      pressesError(Array.from({ length: 200 }, (_, i) => i * 300)),
    ).toContain("many");
    expect(pressesError(perfectRun())).toBeNull();
  });

  it("measures how far the port is from the top", () => {
    expect(offTop(0)).toBe(0);
    expect(offTop(350)).toBe(10);
    expect(offTop(-5)).toBe(5);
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
      expect(PLATE_WORDS).toContain(p.word as (typeof PLATE_WORDS)[number]);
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

  it("has a word list of unique six-letter words", () => {
    expect(PLATE_WORDS.every((w) => /^[A-Z]{6}$/.test(w))).toBe(true);
    expect(new Set(PLATE_WORDS).size).toBe(PLATE_WORDS.length);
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
    const real = grep.split("\n").filter((l) => l.includes("SHIFT CODE"));
    expect(real).toHaveLength(1);
    const shift = Number(real[0].match(/SET TO (\d+)/)?.[1]);
    expect(shift).toBe(world.shift);
    expect(run("ls").output).not.toContain(".vault");
    expect(run("ls -a").output).toContain(".vault/");
    const enc = run("cat .vault/lock.enc").output;
    const plain = caesar(enc, -shift);
    expect(plain).toBe(`OVERRIDE PHRASE: ${world.phrase}`);
    const phrase = plain.split(": ")[1];
    const out = run(`unlock ${phrase.toLowerCase().replaceAll("-", " ")}`);
    expect(out.unlocked).toBe(true);
    expect(out.output).toContain(flag);
  });

  it("never gives the flag for a wrong phrase or the decoy", () => {
    expect(run("unlock ORBIT-THRUST-00").unlocked).toBe(false);
    const decoy = run("cat .vault/old_lock.enc").output;
    expect(decoy).not.toContain(world.phrase);
    expect(run("unlock").output).toContain("USAGE");
    for (const cmd of ["ls -a", "cat readme.txt", "grep FLAG logs", "help"])
      expect(run(cmd).output).not.toContain(flag);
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
