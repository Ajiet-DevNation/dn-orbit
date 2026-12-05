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
import { GRID_COLS } from "@/lib/qualifier-plates";
import {
  currentPlayer,
  currentQualifier,
  lockLive,
} from "@/lib/qualifier-player";
import { FlagForm } from "../FlagForm";
import { Panel, QualifierShell, VaultLine } from "../QualifierShell";
import { DockingGame } from "./DockingGame";
import { PlatesLock } from "./PlatesLock";
import { RadioLock } from "./RadioLock";
import { TerminalLock } from "./TerminalLock";

export const metadata: Metadata = {
  title: "Pre-Flight Clearance · CTF 2.0 qualifier",
  robots: { index: false },
};

const STORY: Record<LockNo, { vault: string; story: string[] }> = {
  1: {
    vault: "BOARDING PASS ISSUED. TRY NOT TO LOSE IT.",
    story: [
      "Your boarding pass is ready. VAULT printed the flight code in invisible ink, because of course it did.",
      "Find the flight code and submit it.",
    ],
  },
  2: {
    vault: "DOCKING PORT ROTATING. GOOD LUCK, PILOT.",
    story: [
      "Pluton's shuttle must dock with VAULT station. The docking port spins around the ring.",
      "Fire the clamps the moment the green port passes under the shuttle. Five docks in a row win; a miss starts the streak over. Each dock spins the ring faster, and later ones may turn it the other way.",
    ],
  },
  3: {
    vault: "CHANNEL 9 IS NOT LEAKING. STOP LISTENING.",
    story: [
      "VAULT's radio is leaking. Something repeats on channel 9, in beeps: Morse code.",
      "Decode the message. Submit the word and the number after CODE, together, like COMET381.",
    ],
  },
  4: {
    vault: "THOSE ARE JUST STARS. NOTHING TO SEE.",
    story: [
      "In 1930, Clyde Tombaugh found Pluto by blinking between two photos of the same sky taken days apart. Stars stay still. Anything that moves is not a star.",
      "VAULT hid 6 moving objects on your plates. Find them, read the letter in each one's cell from left to right, and submit the 6-letter word.",
    ],
  },
  5: {
    vault: "THIS TERMINAL IS FOR AUTHORIZED STAFF. YOU ARE NOT STAFF.",
    story: [
      "You've reached VAULT's own terminal. Somewhere inside is the override phrase that drops the Perimeter.",
      'Find it, run unlock with it, and submit the flag VAULT gives you. Type "help" to start.',
    ],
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
  if (!player?.team) redirect("/ctf/qualifier");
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
      title={`LOCK ${lock.n} · ${lock.title}`}
      subtitle={`${lock.points} PTS · CREW ${player.team.name}`}
      back={{ href: "/ctf/qualifier", label: "BACK TO THE LOCKS" }}
    >
      <Panel>
        <VaultLine>{story.vault}</VaultLine>
        {story.story.map((p) => (
          <p key={p} className="text-sm leading-relaxed text-muted-foreground">
            {p}
          </p>
        ))}
      </Panel>

      <Panel>
        {lock.n === 1 && (
          <BoardingPass
            team={player.team.name}
            flag={flagFor(key, teamId, 1)}
          />
        )}
        {lock.n === 2 && <DockingGame />}
        {lock.n === 3 && <RadioLock />}
        {lock.n === 4 && (
          <PlatesLock
            letters={platesFor(key, teamId).letters}
            cols={GRID_COLS}
          />
        )}
        {lock.n === 5 && <TerminalLock />}
      </Panel>

      <FlagForm
        lock={lock.n}
        kind={lock.answer}
        hintCost={hintCost(lock)}
        captured={!!solve}
        hint={hint ? LOCK_HINTS[lock.n] : null}
      />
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
