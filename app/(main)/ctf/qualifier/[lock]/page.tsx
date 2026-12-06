import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import {
  flagFor,
  LOCK_HINTS,
  platesFor,
  qualifierSecret,
} from "@/lib/qualifier";
import {
  hintCost,
  type LockNo,
  lockBySlug,
  windowState,
} from "@/lib/qualifier-locks";
import { MORSE_CHART } from "@/lib/qualifier-morse";
import { GRID_COLS } from "@/lib/qualifier-plates";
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
import { PlatesLock } from "./PlatesLock";
import { RadioLock } from "./RadioLock";
import { TerminalLock } from "./TerminalLock";

export const metadata: Metadata = {
  title: "Pre-Flight Clearance · CTF 2.0 qualifier",
  robots: { index: false },
};

const STORY: Record<
  LockNo,
  { vault: string; story: string[]; device: string; format: string }
> = {
  1: {
    vault: "BOARDING PASS ISSUED. TRY NOT TO LOSE IT.",
    story: [
      "Your boarding pass is ready. VAULT printed the flight code in invisible ink, because of course it did.",
      "Find the flight code and submit it.",
    ],
    device: "BOARDING PASS",
    format: "FLAG · DN{...}",
  },
  2: {
    vault: "CLAMP CODE SET. 360 POSSIBLE CODES. GOOD LUCK, PILOT.",
    story: [
      "Pluton's shuttle is at VAULT's docking ring, but the 4 clamps only open for the right code: 4 of the 6 colours, each used once, in the right order.",
      "After every guess VAULT says how many clamps are LOCKED (right colour, right clamp) and how many are LOOSE (right colour, wrong clamp). You get 8 guesses a run; run out and VAULT picks a new code. Crack it and the flag submits itself.",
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
    vault: "THOSE ARE JUST STARS. SOME TWINKLE. NOTHING TO SEE.",
    story: [
      "In 1930, Clyde Tombaugh found Pluto by blinking between two photos of the same sky taken days apart. Stars stay still. Anything that moves is not a star.",
      "VAULT hid 6 moving objects on your plates, plus a few variable stars that brighten and dim but never move. Find the 6 that move, read the letter in each one's cell from left to right, and submit the 6 letters. VAULT's code words are made up, but you can say them out loud, like BOKETA.",
    ],
    device: "PLATE VIEWER",
    format: "6-LETTER CODE WORD, LIKE BOKETA",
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
  if (windowState(q) !== "open") redirect("/ctf/qualifier");
  const player = await currentPlayer(q.eventId);
  if (!player?.team || !player.unlocked) redirect("/ctf/qualifier");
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
          <Countdown to={q.endsAt.toISOString()} label="CLOSES IN" />
        </div>
      }
      back={{ href: "/ctf/qualifier", label: "BACK TO THE LOCKS" }}
    >
      {/* Phone: briefing, puzzle, answer. Laptop: the puzzle on the left,
          briefing and answer on the right. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr] lg:items-start">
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
              flag={flagFor(key, teamId, 1)}
            />
          )}
          {lock.n === 2 && <DockingCodes />}
          {lock.n === 3 && <RadioLock chart={MORSE_CHART} />}
          {lock.n === 4 && (
            <PlatesLock
              letters={platesFor(key, teamId).letters}
              cols={GRID_COLS}
            />
          )}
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

/** Lock 1: the flight code is printed in the card's own colour. */
function BoardingPass({ team, flag }: { team: string; flag: string }) {
  const row = "flex flex-col gap-1";
  const label = "retro text-[8px] tracking-widest text-black/50";
  const value = "retro text-[11px] text-black";
  return (
    <div className="mx-auto grid w-full max-w-lg grid-cols-2 gap-5 border-4 border-dashed border-black/30 bg-[#e9e3d1] p-6 text-black sm:grid-cols-3">
      <div className={`${row} col-span-2 sm:col-span-3`}>
        <span className={label}>VAULT SPACE LINES · BOARDING PASS</span>
        <span className="retro text-sm text-black">GROUND → VAULT STATION</span>
      </div>
      <div className={row}>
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
        <span className="font-mono text-sm text-[#e9e3d1] selection:bg-[#7c3aed] selection:text-white">
          {flag}
        </span>
      </div>
    </div>
  );
}
