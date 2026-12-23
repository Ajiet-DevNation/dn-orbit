import type { Metadata } from "next";
import Link from "next/link";
import { PixelArrow } from "@/components/ui/PixelIcons";
import { WAITLIST_SIZE } from "@/lib/qualifier";
import {
  FREEZE_MS,
  HINT_SHARE,
  LOCKS,
  TRIES_PER_HOUR,
  TRIES_PER_MINUTE,
  teamWindow,
  teamWindowState,
} from "@/lib/qualifier-locks";
import {
  boardAdminId,
  currentPlayer,
  currentQualifier,
  type QualifierInfo,
} from "@/lib/qualifier-player";
import { boardFor } from "@/lib/qualifier-results";
import { Countdown } from "./Countdown";
import { HubClient } from "./HubClient";
import { PlayLinkForm } from "./PlayLinkForm";
import { Panel, QualifierShell, VaultLine } from "./QualifierShell";
import { TeamPassForm } from "./TeamPassForm";

export const metadata: Metadata = {
  title: "Pre-Flight Clearance · CTF 2.0 qualifier",
  robots: { index: false },
};

// The window is a real instant, shown in IST (the club's clock). Not
// formatEventDateTime: event times are stored as wall clock in UTC.
const IST = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

// Every number comes from the qualifier row or the constants the API
// enforces, so the rules can't drift from what actually happens.
function rules(q: QualifierInfo) {
  return [
    "Play as a team. Any member can capture a lock for the whole team.",
    "Flags look like DN{...}. Some locks want a word or a number instead: the lock says which.",
    "Your puzzles and flags are made for your team only. Another team's answer won't work for you.",
    "Any tool is allowed: Google, calculators, online decoders, AI.",
    "Don't attack this website. No lock needs it, and a team that does is out.",
    `Each lock has one hint. It costs ${HINT_SHARE * 100}% of that lock's points.`,
    `Wrong answers cost nothing, up to ${TRIES_PER_MINUTE} tries a minute and ${TRIES_PER_HOUR} an hour per lock.`,
    "Hints and tries are shared by your whole team. A hint one member takes costs the team, and every member's tries count toward the same limits.",
    `The board freezes for the last ${FREEZE_MS / 60_000} minutes. Your own score stays live.`,
    "Ties go to the team that reached its score first.",
    `The top ${q.seats} teams on the final board are picked, and the next ${WAITLIST_SIZE} go on a waiting list. Year of study doesn't matter.`,
    `To be picked or waitlisted, a team needs ${q.teamConfig.minSize} members and more than 0 points. A team without both is skipped.`,
    "After the qualifier closes, picked and waitlisted teams get an email, and this board marks the picked teams.",
  ];
}

export default async function QualifierHub({
  searchParams,
}: {
  searchParams: Promise<{ link?: string }>;
}) {
  const { link } = await searchParams;
  const q = await currentQualifier();
  if (!q)
    return (
      <QualifierShell title="THE PERIMETER IS DOWN">
        <Panel>
          <VaultLine>NO QUALIFIER IS RUNNING. VAULT IS NAPPING.</VaultLine>
        </Panel>
      </QualifierShell>
    );

  const player = await currentPlayer(q.eventId);
  // Admins spectate the board even without a team/password (see HubClient).
  const isAdmin = (await boardAdminId()) !== null;
  // A test team sees the window open from now until the real end.
  const isTest = !!player?.team?.isTest;
  const state = teamWindowState(q, isTest);
  // The countdowns follow the team's own window.
  const win = teamWindow(q, isTest);
  const locks = LOCKS.filter((l) => q.locks.includes(l.n));
  const windowLabel = `${IST.format(q.startsAt)} to ${IST.format(q.endsAt)} IST`;
  const registerHref = `/events/${q.eventId}/register`;
  const list = rules(q);

  const intro = (
    <>
      VAULT&apos;s outer firewall is up. Break its {locks.length} locks to earn
      one of the {q.seats} launch slots at {q.eventTitle}. Open {windowLabel}.
    </>
  );

  if (!player?.team && !isAdmin)
    return (
      <QualifierShell title="REGISTERED TEAMS ONLY" subtitle={intro}>
        {link === "expired" && (
          <p
            role="alert"
            className="border-2 border-red-500/40 bg-red-500/[0.06] p-3 text-xs text-red-300"
          >
            That play link is used up or expired. Ask for a new one below.
          </p>
        )}
        <Panel>
          <VaultLine>
            {player
              ? "YOU HAVE NO CREW. VAULT DOES NOT TALK TO LONE PILOTS."
              : "UNKNOWN DEVICE. STATE YOUR BUSINESS."}
          </VaultLine>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {player
              ? "You're registered but not in a team yet. Create or join one first."
              : "The qualifier is for teams registered for CTF 2.0. Open this page on the device you registered with."}{" "}
            <Link href={registerHref} className="text-brand-light underline">
              Go to registration
            </Link>
          </p>
          {!player && state !== "closed" && <PlayLinkForm />}
        </Panel>
      </QualifierShell>
    );

  // Before the window the sealed page shows nothing secret, so no password.
  // Admins skip both gates: they spectate read-only, team or not.
  if (player?.team && !player.unlocked && !isAdmin && state !== "before")
    return (
      <QualifierShell title="CREW PASSWORD" subtitle={intro}>
        <Panel>
          <VaultLine>CREW {player.team.name}. STATE YOUR PASSWORD.</VaultLine>
          <TeamPassForm />
        </Panel>
      </QualifierShell>
    );

  const team = player?.team ?? null;
  const subtitle = (
    <div className="flex flex-col gap-3">
      <p>{intro}</p>
      <div className="flex flex-wrap items-center gap-2">
        {team ? (
          <>
            <Chip>
              CREW <span className="text-white">{team.name}</span>
            </Chip>
            <Chip>
              {team.size} MEMBER{team.size === 1 ? "" : "S"}
            </Chip>
          </>
        ) : (
          <Chip>
            ADMIN <span className="text-white">SPECTATING</span>
          </Chip>
        )}
        {state === "before" && (
          <Chip>
            <Countdown
              to={(win.startsAt ?? q.startsAt).toISOString()}
              label="OPENS IN"
            />
          </Chip>
        )}
        {state === "open" && (
          <Chip>
            <Countdown to={win.endsAt.toISOString()} label="CLOSES IN" />
          </Chip>
        )}
      </div>
      {team?.isTest && (
        <p className="border-2 border-[#facc15]/40 bg-[#facc15]/[0.06] p-3 text-xs leading-relaxed text-[#facc15]">
          TEST TEAM.{" "}
          {win.startsAt
            ? `Your test window is ${IST.format(win.startsAt)} to ${IST.format(win.endsAt)} IST.`
            : "You can play any time until the real window ends."}{" "}
          Other teams don&apos;t see you on the board, and you are never picked.
        </p>
      )}
      {team && team.size < q.teamConfig.minSize && !team.isTest && (
        <p className="text-xs text-[#facc15]">
          Your team has {team.size} of the {q.teamConfig.minSize} members it
          needs to be picked. You can still play; bring teammates in before
          registration closes.
        </p>
      )}
    </div>
  );

  // Admins preview the hub (locks stay unlinked) even before the window.
  if (state === "before" && !isAdmin)
    return (
      <QualifierShell title="THE PERIMETER IS SEALED" subtitle={subtitle}>
        <Panel label="RULES">
          <Rules list={list} />
        </Panel>
        <Panel
          label={`THE LOCKS · ${locks.reduce((s, l) => s + l.points, 0)} PTS`}
        >
          {locks.map((l) => (
            <p
              key={l.n}
              className="retro flex justify-between gap-4 text-[10px] leading-relaxed text-white/80"
            >
              <span>
                {String(l.n).padStart(2, "0")} · {l.title}
              </span>
              <span className="shrink-0 whitespace-nowrap">{l.points} PTS</span>
            </p>
          ))}
          <VaultLine>
            PERIMETER SEALED. COME BACK WHEN THE CLOCK SAYS SO.
          </VaultLine>
        </Panel>
      </QualifierShell>
    );

  const board = await boardFor(q, team?.id ?? null);
  return (
    <QualifierShell
      wide
      title={
        team && state === "open"
          ? "BREAK THE PERIMETER"
          : team && state === "closed"
            ? "PERIMETER RESEALED"
            : "ADMIN BOARD PREVIEW"
      }
      subtitle={subtitle}
    >
      {state === "closed" && (
        <Panel>
          <VaultLine>
            {board.announced
              ? "THE LAUNCH LIST IS OUT. CHECK THE BOARD."
              : "PERIMETER RESEALED. VAULT WILL REVIEW YOUR FILE."}
          </VaultLine>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {board.announced
              ? "The qualifier is over. Shortlisted teams are marked on the board below, and every member of a picked or waitlisted team has an email."
              : "The qualifier is over. Picked and waitlisted teams get an email, and this board marks the picked teams."}
          </p>
          {board.announced && (
            <Link
              href="/ctf/shortlisted"
              className="retro relative flex w-fit items-center gap-2 text-[9px] text-brand-light transition-colors before:absolute before:-inset-x-2 before:-inset-y-[15px] before:content-[''] hover:text-white"
            >
              SEE THE LAUNCH LIST <PixelArrow dir="right" />
            </Link>
          )}
        </Panel>
      )}
      <HubClient
        locks={locks}
        initial={board}
        open={state === "open" && !!team}
      />
      <details className="group border-2 border-white/10 bg-[#0a0a0a] p-5 sm:p-6">
        <summary className="retro flex cursor-pointer list-none items-center justify-between gap-3 text-[9px] tracking-widest text-muted-foreground hover:text-white">
          RULES · {list.length}
          <PixelArrow
            dir="down"
            className="transition-transform group-open:rotate-[270deg]"
          />
        </summary>
        <Rules list={list} className="mt-4" />
      </details>
    </QualifierShell>
  );
}

function Rules({
  list,
  className = "",
}: {
  list: string[];
  className?: string;
}) {
  return (
    <ol
      className={`flex list-decimal flex-col gap-2 pl-5 text-xs leading-relaxed text-muted-foreground ${className}`}
    >
      {list.map((r) => (
        <li key={r}>{r}</li>
      ))}
    </ol>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="retro inline-flex items-center gap-2 border-2 border-white/10 px-3 py-2 text-[9px] tracking-widest text-brand-light">
      {children}
    </span>
  );
}
