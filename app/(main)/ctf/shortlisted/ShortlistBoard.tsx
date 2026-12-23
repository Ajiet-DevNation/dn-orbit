import type { BoardYearGroup } from "@/lib/qualifier";
import { Panel, QualifierShell, VaultLine } from "../qualifier/QualifierShell";

export interface ShortlistRow {
  id: string;
  rank: number;
  name: string;
  score: number;
  year: BoardYearGroup | null;
  solved: number[];
}

/** The announced launch list: the top three as cards, the rest as a list. */
export function ShortlistBoard({
  rows,
  locks,
  seats,
  eventTitle,
  when,
  location,
  back,
}: {
  rows: ShortlistRow[];
  /** The live locks, in order. */
  locks: number[];
  seats: number;
  eventTitle: string;
  /** "DEC 11, 2026 · 11:00 AM", or null without an event row. */
  when: string | null;
  location: string | null;
  back: { href: string; label: string };
}) {
  const podium = rows.slice(0, 3);
  const rest = rows.slice(3);
  return (
    <QualifierShell
      wide
      title="CLEARED FOR LAUNCH"
      subtitle={`${rows.length} ${rows.length === 1 ? "team" : "teams"} broke through VAULT's perimeter and earned a launch slot at ${eventTitle}. Ranked by the final qualifier board.`}
      back={back}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="SLOTS FILLED" value={`${rows.length} / ${seats}`} />
        <Stat label="EVENT" value={when ?? "—"} />
        <Stat label="VENUE" value={location ?? "To be announced"} />
      </div>

      <Panel label="TOP OF THE BOARD">
        <VaultLine>CLEARANCE GRANTED. ENGINES WARM.</VaultLine>
        <ol className="grid gap-3 md:grid-cols-3">
          {podium.map((r) => (
            <li
              key={r.id}
              className={`flex min-w-0 flex-col gap-4 border-2 border-t-[6px] p-4 ${r.rank === 1 ? "border-brand border-t-brand bg-brand/[0.06]" : "border-white/10 border-t-brand/60 bg-black"}`}
            >
              <div className="flex items-start justify-between gap-3">
                <span
                  className={`retro text-2xl tabular-nums ${r.rank === 1 ? "text-brand-light" : "text-white"}`}
                >
                  #{String(r.rank).padStart(2, "0")}
                </span>
                {r.year && <YearTag year={r.year} />}
              </div>
              <p
                className="wrap-anywhere text-base font-semibold text-white"
                title={r.name}
              >
                {r.name}
              </p>
              <div className="flex items-end justify-between gap-3">
                <LockPips locks={locks} solved={r.solved} />
                <span className="font-mono text-sm tabular-nums text-white">
                  {r.score}
                  <span className="ml-1 text-[10px] text-muted-foreground">
                    PTS
                  </span>
                </span>
              </div>
            </li>
          ))}
        </ol>
      </Panel>

      {rest.length > 0 && (
        <Panel label={`THE REST OF THE CREW · ${rest.length}`}>
          <ol className="flex flex-col">
            {rest.map((r) => (
              <li
                key={r.id}
                className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-3 border-t border-white/10 py-3 first:border-t-0 sm:grid-cols-[3.5rem_minmax(0,1fr)_auto_4.5rem]"
              >
                <span className="retro text-xs tabular-nums text-brand-light">
                  #{String(r.rank).padStart(2, "0")}
                </span>
                <span className="flex min-w-0 flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:gap-2">
                  <span
                    className="max-w-full wrap-anywhere text-sm text-white"
                    title={r.name}
                  >
                    {r.name}
                  </span>
                  {r.year && <YearTag year={r.year} />}
                </span>
                <span className="hidden sm:block">
                  <LockPips locks={locks} solved={r.solved} />
                </span>
                <span className="text-right font-mono text-sm tabular-nums text-white">
                  {r.score}
                  <span className="ml-1 text-[10px] text-muted-foreground">
                    PTS
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </Panel>
      )}

      <p className="text-xs leading-relaxed text-muted-foreground">
        Every member of a shortlisted team has an email with the event details.
        Thank you to every team that took on VAULT.
      </p>
    </QualifierShell>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-2 border-2 border-white/10 bg-[#0a0a0a] p-4">
      <span className="retro text-[8px] tracking-widest text-muted-foreground">
        {label}
      </span>
      <span className="text-sm text-white">{value}</span>
    </div>
  );
}

function YearTag({ year }: { year: BoardYearGroup }) {
  return (
    <span className="retro shrink-0 border border-white/15 px-1.5 py-0.5 text-[7px] tracking-widest text-muted-foreground">
      {year.toUpperCase()} YR
    </span>
  );
}

/** One square per live lock, filled where the team broke it. */
function LockPips({ locks, solved }: { locks: number[]; solved: number[] }) {
  const broken = locks.filter((n) => solved.includes(n)).length;
  return (
    <span
      role="img"
      aria-label={`${broken} of ${locks.length} locks broken`}
      className="flex gap-1"
    >
      {locks.map((n) => (
        <span
          key={n}
          className={`size-2.5 border ${solved.includes(n) ? "border-brand bg-brand" : "border-white/20"}`}
        />
      ))}
    </span>
  );
}
