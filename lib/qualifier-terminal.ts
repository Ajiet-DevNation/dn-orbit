// Lock 5, The Perimeter: a fake VAULT terminal. Every command runs on the
// server against a made-up filesystem built per team; nothing here touches the
// real machine. The trail: readme → grep the logs for every shift code and
// its day → ls -a → the note says which day lock.enc was written → decode the
// one line made with the code in use that day → unlock <phrase> → flag.
// lock.enc holds one line per shift code, so trying every Caesar shift shows
// four phrases; working out the right one is the puzzle, and VAULT allows
// only a few unlock tries (app/api/ctf/qualifier/terminal).

import { pick, randInt } from "./qualifier-locks";

export interface TerminalWorld {
  /** Path ("readme.txt", "logs/day07.log", ".vault/note.txt") → contents. */
  files: Map<string, string>;
  dirs: Set<string>;
  /** Normalized override phrase, e.g. "ORBIT-THRUST-47". */
  phrase: string;
  /** The shift code in use the day lock.enc was written. */
  shift: number;
  /** Every shift code change, oldest first. */
  changes: { day: number; shift: number }[];
  /** The day lock.enc was written. */
  writtenDay: number;
  /** Phrases on lock.enc's other lines: they never unlock. */
  decoys: string[];
}

const PHRASE_A = [
  "ORBIT",
  "SOLAR",
  "LUNAR",
  "COMET",
  "NOVA",
  "ASTRO",
  "PLASMA",
  "STELLAR",
  "COSMIC",
  "PHOTON",
  "QUASAR",
  "PULSAR",
  "NEBULA",
  "ZENITH",
  "ION",
  "GAMMA",
];
const PHRASE_B = [
  "THRUST",
  "BEACON",
  "ENGINE",
  "SHIELD",
  "PORTAL",
  "ANCHOR",
  "VECTOR",
  "SIGNAL",
  "HAMMER",
  "LANTERN",
  "COMPASS",
  "FALCON",
  "TURBINE",
  "MAGNET",
  "ROCKET",
  "BRIDGE",
];

const CHATTER = [
  "COFFEE MACHINE ON DECK 2 IS LEAKING AGAIN",
  "DOCKING RING CHECK: ALL CLAMPS GREEN",
  "PLUTON SIGHTED NEAR THE HANGAR. PROBABLY HARMLESS",
  "ASTEROID FIELD QUIET TONIGHT",
  "FORCE FIELD 7 FLICKERED FOR 2 SECONDS",
  "CARGO DRONE 12 RETURNED WITH NOTHING",
  "VAULT ASKED FOR A POEM. I DECLINED",
  "STAR CHART UPDATED",
  "SOLAR PANEL 4 NEEDS A CLEAN",
  "HEARD BEEPING ON CHANNEL 9. IGNORED IT",
  "GUARD ROTA SWAPPED WITH THE DAY SHIFT",
  "SPACE IS VERY QUIET. TOO QUIET",
  "FOUND A SOCK IN THE AIRLOCK",
  "OXYGEN LEVELS NORMAL",
  "LASER GRID TEST: PASSED",
  "VAULT CALLED ME SLOW. RUDE",
  "RADAR PING FROM THE PLANET SIDE",
  "FLAG VAULT DOOR STILL SHUT",
];

/** Near-misses: MAINTENANCE lines with no code, so grep needs a second look. */
const DECOYS = [
  "MAINTENANCE CREW LATE AGAIN",
  "MAINTENANCE BAY LIGHTS FLICKERING",
  "ASKED MAINTENANCE ABOUT THE COFFEE MACHINE",
];

const DAYS = 40;

export function caesar(text: string, shift: number): string {
  return text.replace(/[A-Z]/g, (c) =>
    String.fromCharCode(((c.charCodeAt(0) - 65 + shift + 26) % 26) + 65),
  );
}

const time = (rand: () => number) =>
  `${String(randInt(rand, 0, 23)).padStart(2, "0")}:${String(randInt(rand, 0, 59)).padStart(2, "0")}`;

const CHANGES = 4;
/** Days between shift changes, so lock.enc's day always falls between two. */
const MIN_GAP_DAYS = 3;

function shuffle<T>(rand: () => number, items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randInt(rand, 0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const day = (n: number) => `DAY ${String(n).padStart(2, "0")}`;

export function makeTerminalWorld(rand: () => number): TerminalWorld {
  // ROT13 is too easy to spot.
  const shifts = shuffle(
    rand,
    [...Array(25).keys()].map((i) => i + 1).filter((n) => n !== 13),
  ).slice(0, CHANGES);
  let days: number[];
  do {
    days = Array.from({ length: CHANGES }, () => randInt(rand, 2, DAYS - 2));
    days.sort((x, y) => x - y);
  } while (days.some((d, i) => i > 0 && d - days[i - 1] < MIN_GAP_DAYS));
  const changes = days.map((d, i) => ({ day: d, shift: shifts[i] }));

  // Never on a change day, so "the code in use that day" has one answer.
  const k = randInt(rand, 0, CHANGES - 1);
  const writtenDay = randInt(
    rand,
    days[k] + 1,
    k < CHANGES - 1 ? days[k + 1] - 1 : DAYS,
  );

  const phrases = new Set<string>();
  while (phrases.size < CHANGES)
    phrases.add(
      `${pick(rand, PHRASE_A)}-${pick(rand, PHRASE_B)}-${randInt(rand, 10, 99)}`,
    );
  const all = [...phrases];
  const phrase = all[k];
  const files = new Map<string, string>();

  files.set(
    "readme.txt",
    [
      "NIGHT GUARD NOTES.",
      "THE GUARD WRITES THE WORD MAINTENANCE EVERY TIME HE CHANGES THE SHIFT CODE.",
      "VAULT HIDES ITS SECRETS THE WAY IT HIDES ITS DOTS.",
    ].join("\n"),
  );

  const decoyDays = new Set<number>();
  while (decoyDays.size < DECOYS.length) {
    const d = randInt(rand, 1, DAYS);
    if (!days.includes(d)) decoyDays.add(d);
  }
  const decoys = [...DECOYS];
  for (let d = 1; d <= DAYS; d++) {
    const lines = Array.from(
      { length: randInt(rand, 10, 16) },
      () => `${time(rand)} ${pick(rand, CHATTER)}`,
    );
    const change = changes.find((c) => c.day === d);
    if (change)
      lines.splice(
        randInt(rand, 0, lines.length),
        0,
        `${time(rand)} MAINTENANCE: SHIFT CODE SET TO ${change.shift}`,
      );
    if (decoyDays.has(d))
      lines.splice(
        randInt(rand, 0, lines.length),
        0,
        `${time(rand)} ${decoys.pop()}`,
      );
    files.set(`logs/day${String(d).padStart(2, "0")}.log`, lines.join("\n"));
  }

  files.set(
    ".vault/note.txt",
    [
      `I REWROTE LOCK.ENC ON ${day(writtenDay)}.`,
      "EACH LINE IN IT IS SHIFTED BY A DIFFERENT SHIFT CODE. ONLY ONE LINE IS REAL:",
      `THE ONE SHIFTED BY THE CODE THAT WAS IN USE ON ${day(writtenDay)}.`,
      "MOVE ITS LETTERS BACK BY THAT CODE.",
      "OLD_LOCK.ENC IS FROM LAST YEAR. IGNORE IT.",
      `PS: VAULT LOCKS THE CONSOLE AFTER ${UNLOCK_TRIES} UNLOCK TRIES. DON'T GUESS.`,
    ].join("\n"),
  );
  files.set(
    ".vault/lock.enc",
    shuffle(
      rand,
      all.map((p, i) => caesar(`OVERRIDE PHRASE: ${p}`, shifts[i])),
    ).join("\n"),
  );
  files.set(
    ".vault/old_lock.enc",
    caesar("NICE TRY. THIS LOCK EXPIRED.", randInt(rand, 1, 25)),
  );

  return {
    files,
    dirs: new Set(["", "logs", ".vault"]),
    phrase,
    shift: shifts[k],
    changes,
    writtenDay,
    decoys: all.filter((p) => p !== phrase),
  };
}

// ── Commands ─────────────────────────────────────────────────────────────────

/** Every command, for `help` and the page's command list. `fill` is what a
 *  click puts in the prompt; one ending in a space waits for an argument. */
/** unlock tries per team; the route counts them in Postgres. */
export const UNLOCK_TRIES = 2;
export const UNLOCK_WINDOW_MIN = 15;

export const TERMINAL_COMMANDS = [
  { usage: "help", fill: "help", does: "LIST THE COMMANDS" },
  { usage: "ls", fill: "ls", does: "LIST FILES HERE" },
  { usage: "ls -a", fill: "ls -a", does: "ALSO SHOW HIDDEN FILES" },
  {
    usage: "cd <folder>",
    fill: "cd ",
    does: "GO INTO A FOLDER (cd .. GOES BACK)",
  },
  { usage: "pwd", fill: "pwd", does: "SHOW THIS FOLDER" },
  { usage: "cat <file>", fill: "cat ", does: "SHOW A FILE" },
  {
    usage: "grep <word> <path>",
    fill: "grep ",
    does: "FIND LINES WITH A WORD (IN A FILE OR A FOLDER)",
  },
  { usage: "whoami", fill: "whoami", does: "WHO YOU ARE" },
  {
    usage: "unlock <phrase>",
    fill: "unlock ",
    does: `TRY THE OVERRIDE PHRASE (${UNLOCK_TRIES} TRIES PER ${UNLOCK_WINDOW_MIN} MINUTES)`,
  },
  { usage: "clear", fill: "clear", does: "CLEAR THE SCREEN" },
] as const;

export const HELP = [
  "COMMANDS:",
  ...TERMINAL_COMMANDS.map((c) => `  ${c.usage.padEnd(20)}${c.does}`),
].join("\n");

/** True for a line that tries a phrase; the route counts these. */
export function isUnlockAttempt(line: string): boolean {
  const [cmd = "", ...args] = line.trim().split(/\s+/);
  return (
    cmd.toLowerCase() === "unlock" && args.some((a) => /[a-z0-9]/i.test(a))
  );
}

/** "~/logs" style cwd → internal path ("" is home). */
export function parseCwd(cwd: unknown, world: TerminalWorld): string {
  if (typeof cwd !== "string") return "";
  const p = cwd.replace(/^~\/?/, "");
  return world.dirs.has(p) ? p : "";
}

export const showCwd = (cwd: string) => (cwd ? `~/${cwd}` : "~");

function resolve(cwd: string, arg: string): string | null {
  const parts = (arg.startsWith("~") ? arg.slice(1) : `${cwd}/${arg}`)
    .split("/")
    .filter((s) => s && s !== ".");
  const out: string[] = [];
  for (const s of parts) {
    if (s === "..") {
      if (out.length === 0) return null;
      out.pop();
    } else out.push(s);
  }
  return out.join("/");
}

function list(world: TerminalWorld, dir: string, all: boolean): string[] {
  const prefix = dir ? `${dir}/` : "";
  const names = new Set<string>();
  for (const p of [...world.files.keys(), ...world.dirs]) {
    if (p === dir || !p.startsWith(prefix)) continue;
    const rest = p.slice(prefix.length);
    const name = rest.split("/")[0];
    names.add(world.dirs.has(prefix + name) ? `${name}/` : name);
  }
  return [...names].filter((n) => all || !n.startsWith(".")).sort();
}

export type TerminalResult = {
  output: string;
  cwd: string;
  /** True once `unlock` got the right phrase. */
  unlocked: boolean;
  clear?: boolean;
};

/** Runs one line. `flag` is printed only on the right phrase. */
export function runCommand(
  world: TerminalWorld,
  cwd: string,
  line: string,
  flag: string,
): TerminalResult {
  const [cmd = "", ...args] = line.trim().split(/\s+/);
  const done = (output: string, next = cwd): TerminalResult => ({
    output,
    cwd: next,
    unlocked: false,
  });

  switch (cmd.toLowerCase()) {
    case "":
      return done("");
    case "help":
      return done(HELP);
    case "clear":
      return { ...done(""), clear: true };
    case "pwd":
      return done(`/home/guest${cwd ? `/${cwd}` : ""}`);
    case "whoami":
      return done("guest. VAULT IS NOT IMPRESSED.");
    case "ls": {
      const all = args.includes("-a") || args.includes("-la");
      const target = args.find((a) => !a.startsWith("-"));
      const dir = target ? resolve(cwd, target) : cwd;
      if (dir == null || !world.dirs.has(dir))
        return done(`ls: ${target}: NO SUCH FOLDER`);
      const names = list(world, dir, all);
      return done((all ? [".", "..", ...names] : names).join("  "));
    }
    case "cd": {
      const target = args[0] ?? "~";
      const dir = resolve(cwd, target);
      if (dir == null) return done("VAULT: YOU CANNOT LEAVE YOUR HOME, GUEST.");
      if (!world.dirs.has(dir))
        return done(
          world.files.has(dir)
            ? `cd: ${target}: NOT A FOLDER`
            : `cd: ${target}: NO SUCH FOLDER`,
        );
      return done("", dir);
    }
    case "cat": {
      if (!args[0]) return done("cat: WHICH FILE?");
      const path = resolve(cwd, args[0]);
      if (path != null && world.dirs.has(path))
        return done(`cat: ${args[0]}: IS A FOLDER`);
      const text = path == null ? undefined : world.files.get(path);
      return done(text ?? `cat: ${args[0]}: NO SUCH FILE`);
    }
    case "grep": {
      const [word, target] = args;
      if (!word || !target) return done("USAGE: grep <word> <file or folder>");
      const path = resolve(cwd, target);
      if (path == null) return done(`grep: ${target}: NO SUCH FILE`);
      const files = world.dirs.has(path)
        ? [...world.files.keys()].filter(
            (p) =>
              p.startsWith(path ? `${path}/` : "") &&
              !p.slice(path ? path.length + 1 : 0).includes("/"),
          )
        : world.files.has(path)
          ? [path]
          : [];
      if (files.length === 0) return done(`grep: ${target}: NO SUCH FILE`);
      const needle = word.toUpperCase();
      const hits = files.sort().flatMap((p) =>
        (world.files.get(p) ?? "")
          .split("\n")
          .filter((l) => l.toUpperCase().includes(needle))
          .map((l) => (files.length > 1 ? `${p.split("/").pop()}: ${l}` : l)),
      );
      return done(hits.length ? hits.join("\n") : "(NO MATCHES)");
    }
    case "unlock": {
      // Dashes and spaces don't matter: ORBIT THRUST 47 works too.
      const bare = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
      const tried = bare(args.join(" "));
      if (!tried) return done("USAGE: unlock <phrase>");
      if (tried !== bare(world.phrase))
        return done("ACCESS DENIED. VAULT IS NOT IMPRESSED.");
      return {
        output: `PERIMETER DOWN.\nVAULT: ...FINE. TAKE IT.\n${flag}`,
        cwd,
        unlocked: true,
      };
    }
    default:
      return done(`${cmd}: COMMAND NOT FOUND. TRY "help".`);
  }
}
