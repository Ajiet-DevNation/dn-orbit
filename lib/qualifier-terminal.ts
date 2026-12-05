// Lock 5, The Perimeter: a fake VAULT terminal. Every command runs on the
// server against a made-up filesystem built per team; nothing here touches the
// real machine. The trail: readme → grep the logs for the shift code → ls -a →
// decode .vault/lock.enc → unlock <phrase> → flag.

import { pick, randInt } from "./qualifier-locks";

export interface TerminalWorld {
  /** Path ("readme.txt", "logs/day07.log", ".vault/note.txt") → contents. */
  files: Map<string, string>;
  dirs: Set<string>;
  /** Normalized override phrase, e.g. "ORBIT-THRUST-47". */
  phrase: string;
  shift: number;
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

export function makeTerminalWorld(rand: () => number): TerminalWorld {
  let shift = randInt(rand, 1, 25);
  if (shift === 13) shift = 14; // ROT13 is too easy to spot
  const phrase = `${pick(rand, PHRASE_A)}-${pick(rand, PHRASE_B)}-${randInt(rand, 10, 99)}`;
  const files = new Map<string, string>();

  files.set(
    "readme.txt",
    [
      "NIGHT GUARD NOTES.",
      "THE GUARD ALWAYS WRITES THE WORD MAINTENANCE WHEN HE CHANGES THE SHIFT CODE.",
      "VAULT HIDES ITS SECRETS THE WAY IT HIDES ITS DOTS.",
    ].join("\n"),
  );

  const realDay = randInt(rand, 3, DAYS - 2);
  const decoyDays = new Set<number>();
  while (decoyDays.size < DECOYS.length) {
    const d = randInt(rand, 1, DAYS);
    if (d !== realDay) decoyDays.add(d);
  }
  const decoys = [...DECOYS];
  for (let day = 1; day <= DAYS; day++) {
    const lines = Array.from(
      { length: randInt(rand, 10, 16) },
      () => `${time(rand)} ${pick(rand, CHATTER)}`,
    );
    if (day === realDay)
      lines.splice(
        randInt(rand, 0, lines.length),
        0,
        `${time(rand)} MAINTENANCE: SHIFT CODE SET TO ${shift}`,
      );
    if (decoyDays.has(day))
      lines.splice(
        randInt(rand, 0, lines.length),
        0,
        `${time(rand)} ${decoys.pop()}`,
      );
    files.set(`logs/day${String(day).padStart(2, "0")}.log`, lines.join("\n"));
  }

  files.set(
    ".vault/note.txt",
    "LOCK.ENC IS SHIFTED. MOVE EVERY LETTER BACK BY THE SHIFT CODE.\nOLD_LOCK.ENC IS FROM LAST YEAR. IGNORE IT.",
  );
  files.set(".vault/lock.enc", caesar(`OVERRIDE PHRASE: ${phrase}`, shift));
  files.set(
    ".vault/old_lock.enc",
    caesar("NICE TRY. THIS LOCK EXPIRED.", ((shift + 5) % 25) + 1),
  );

  return {
    files,
    dirs: new Set(["", "logs", ".vault"]),
    phrase,
    shift,
  };
}

// ── Commands ─────────────────────────────────────────────────────────────────

export const HELP = [
  "COMMANDS:",
  "  ls [-a] [dir]      LIST FILES (-a ALSO SHOWS HIDDEN ONES)",
  "  cd <dir>           CHANGE FOLDER (cd .. GOES BACK)",
  "  pwd                SHOW THIS FOLDER",
  "  cat <file>         SHOW A FILE",
  "  grep <word> <path> FIND LINES WITH A WORD (IN A FILE OR A FOLDER)",
  "  whoami             WHO YOU ARE",
  "  unlock <phrase>    TRY THE OVERRIDE PHRASE",
  "  clear              CLEAR THE SCREEN",
].join("\n");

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
