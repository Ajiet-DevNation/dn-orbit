import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { boardingFor, LOCK_HINTS, qualifierSecret } from "@/lib/qualifier";
import { CLAMPS, COLOURS, MAX_GUESSES } from "@/lib/qualifier-docking";
import {
  hintCost,
  type LockNo,
  lockBySlug,
  teamWindow,
  teamWindowState,
} from "@/lib/qualifier-locks";
import { MORSE_CHART } from "@/lib/qualifier-morse";
import { MAX_TICK, MOON_NAMES } from "@/lib/qualifier-orrery";
import {
  currentPlayer,
  currentQualifier,
  lockLive,
} from "@/lib/qualifier-player";
import { UNLOCK_TRIES, UNLOCK_WINDOW_MIN } from "@/lib/qualifier-terminal";
import { Countdown } from "../Countdown";
import { FlagForm } from "../FlagForm";
import { Panel, QualifierShell, VaultLine } from "../QualifierShell";
import { DockingCodes } from "./DockingCodes";
import { OrreryLock } from "./OrreryLock";
import { RadioLock } from "./RadioLock";
import { TerminalLock } from "./TerminalLock";

export const metadata: Metadata = {
  title: "Pre-Flight Clearance · CTF 2.0 qualifier",
  robots: { index: false },
};

// Codes: CLAMPS different colours out of COLOURS, order matters.
const DOCKING_CODES = Array.from(
  { length: CLAMPS },
  (_, i) => COLOURS.length - i,
).reduce((a, b) => a * b, 1);

const STORY: Record<
  LockNo,
  { vault: string; story: string[]; device: string; format: string }
> = {
  1: {
    vault: "BOARDING PASS ISSUED. THE CODE ON IT IS... MOSTLY CORRECT.",
    story: [
      "Your boarding pass is ready. VAULT printed the flight code in invisible ink, because of course it did. Then it scrambled the code, so the one you find will not work.",
      "VAULT never throws a key away. Find the real flight code and submit it.",
    ],
    device: "BOARDING PASS",
    format: "FLAG · DN{...}",
  },
  2: {
    vault: `CLAMP CODE SET. ${DOCKING_CODES} POSSIBLE CODES. GOOD LUCK, PILOT.`,
    story: [
      `Pluton's shuttle is at VAULT's docking ring, but the ${CLAMPS} clamps only open for the right code: ${CLAMPS} of the ${COLOURS.length} colours, each used once, in the right order.`,
      `After every guess VAULT says how many clamps are LOCKED (right colour, right clamp) and how many are LOOSE (right colour, wrong clamp). You get ${MAX_GUESSES} guesses a run; run out and VAULT picks a new code. Crack it and the flag submits itself.`,
    ],
    device: "CLAMP CONTROL",
    format: "FLAG · DN{...}",
  },
  3: {
    vault: "CHANNEL 9 IS NOT LEAKING. AND IF IT WERE, YOU COULDN'T READ IT.",
    story: [
      "VAULT's radio is leaking a Morse message on channel 9, three times over. Every radio test call opens with VVV (...- ...- ...-) before the message.",
      "Something about VAULT's transmitter is off. Listen to how its VVV arrives, work out what is wrong, then decode the message. Submit the word and the number after CODE, together, like COMET381.",
    ],
    device: "CHANNEL 9 RECEIVER",
    format: "WORD + NUMBER, LIKE COMET381",
  },
  4: {
    vault: "THE GATE OPENS WHEN THE MOONS AGREE. THEY RARELY DO.",
    story: [
      "VAULT's launch gate is wired to its orrery: four moons round a sun. Every tick, each moon jumps a fixed number of slots round its own ring. Its jumps are big, so it never looks like a smooth orbit.",
      `The gate opens on the first tick after 0 when all four moons sit on the launch line, straight up, at the same time. The orrery only shows ticks 0 to ${MAX_TICK}, and that tick is much later. Submit the tick number.`,
    ],
    device: "ORRERY",
    format: "A TICK NUMBER, LIKE 48213",
  },
  5: {
    vault: "THIS TERMINAL IS FOR AUTHORIZED STAFF. YOU ARE NOT STAFF.",
    story: [
      "You've reached VAULT's own terminal. Somewhere inside is the override phrase that drops the Perimeter.",
      `Find it, run unlock with it, and submit the flag VAULT prints. VAULT allows ${UNLOCK_TRIES} unlock tries every ${UNLOCK_WINDOW_MIN} minutes, so be sure first.`,
    ],
    device: "VAULT CONSOLE",
    format: "FLAG · DN{...}",
  },
};

export default async function LockPage({
  params,
}: {
  params: Promise<{ lock: string }>;
}) {
  const { lock: slug } = await params;
  const lock = lockBySlug(slug);
  if (!lock) notFound();
  const q = await currentQualifier();
  if (!q || !lockLive(q, lock.n)) notFound();
  const player = await currentPlayer(q.eventId);
  if (!player?.team || !player.unlocked) redirect("/ctf/qualifier");
  if (teamWindowState(q, player.team.isTest) !== "open")
    redirect("/ctf/qualifier");
  const teamId = player.team.id;

  const [solve, hint] = await Promise.all([
    db.qualifierSolve.findUnique({
      where: { teamId_lock: { teamId, lock: lock.n } },
      select: { id: true },
    }),
    db.qualifierHint.findUnique({
      where: { teamId_lock: { teamId, lock: lock.n } },
      select: { id: true },
    }),
  ]);
  const key = qualifierSecret();
  const story = STORY[lock.n];

  return (
    <QualifierShell
      wide
      title={`LOCK ${lock.n} · ${lock.title}`}
      subtitle={
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="retro text-[10px] text-white">
            {lock.points} PTS · CREW {player.team.name}
          </span>
          <Countdown
            to={teamWindow(q, player.team.isTest).endsAt.toISOString()}
            label="CLOSES IN"
          />
        </div>
      }
      back={{ href: "/ctf/qualifier", label: "BACK TO THE LOCKS" }}
    >
      {/* Phone: briefing, puzzle, answer. Laptop: the puzzle on the left,
          briefing and answer on the right. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr] lg:items-start">
        <Panel label="BRIEFING" className="lg:col-start-2 lg:row-start-1">
          <VaultLine>{story.vault}</VaultLine>
          {story.story.map((p) => (
            <p
              key={p}
              className="text-sm leading-relaxed text-muted-foreground"
            >
              {p}
            </p>
          ))}
        </Panel>

        <Panel
          label={story.device}
          className="lg:col-start-1 lg:row-span-2 lg:row-start-1"
        >
          {lock.n === 1 && (
            <BoardingPass
              team={player.team.name}
              code={boardingFor(key, teamId).scrambled}
            />
          )}
          {lock.n === 2 && <DockingCodes />}
          {lock.n === 3 && <RadioLock chart={MORSE_CHART} />}
          {lock.n === 4 && <OrreryLock maxTick={MAX_TICK} moons={MOON_NAMES} />}
          {lock.n === 5 && <TerminalLock />}
        </Panel>

        <div className="lg:col-start-2 lg:row-start-2">
          <FlagForm
            lock={lock.n}
            kind={lock.answer}
            format={story.format}
            hintCost={hintCost(lock)}
            captured={!!solve}
            hint={hint ? LOCK_HINTS[lock.n] : null}
          />
        </div>
      </div>
    </QualifierShell>
  );
}

const INK =
  "font-mono text-sm text-[#e9e3d1] selection:bg-[#7c3aed] selection:text-white";

/** Lock 1: the scrambled code and VAULT's note are printed in the card's
 *  own colour; the key is in the barcode, drawn on the server. */
function BoardingPass({ team, code }: { team: string; code: string }) {
  const row = "flex flex-col gap-1";
  const label = "retro text-[8px] tracking-widest text-black/50";
  const value = "retro text-[11px] text-black";
  return (
    <div className="mx-auto grid w-full max-w-lg grid-cols-2 gap-5 border-4 border-dashed border-black/30 bg-[#e9e3d1] p-6 text-black sm:grid-cols-3">
      <div className={`${row} col-span-2 sm:col-span-3`}>
        <span className={label}>VAULT SPACE LINES · BOARDING PASS</span>
        <span className="retro text-sm text-black">GROUND → VAULT STATION</span>
      </div>
      <div className={`${row} col-span-2 sm:col-span-1`}>
        <span className={label}>CREW</span>
        <span className={`${value} break-words`}>{team}</span>
      </div>
      <div className={row}>
        <span className={label}>GATE</span>
        <span className={value}>P-9</span>
      </div>
      <div className={row}>
        <span className={label}>SEAT</span>
        <span className={value}>MISSION CONTROL</span>
      </div>
      <div className={`${row} col-span-2 sm:col-span-3`}>
        <span className={label}>FLIGHT CODE</span>
        <span className={INK}>{`DN{${code}}`}</span>
      </div>
      <div className={`${row} col-span-2 sm:col-span-3`}>
        {/* biome-ignore lint/performance/noImgElement: drawn per team on the server */}
        <img
          src="/api/ctf/qualifier/barcode"
          alt="Barcode"
          className="h-auto w-full"
          draggable={false}
        />
        <span className={INK}>
          VAULT SCRAMBLED YOUR CODE. THE KEY IS IN THE BARS.
        </span>
      </div>
    </div>
  );
}
