"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PixelArrow, PixelCheck } from "@/components/ui/PixelIcons";
import type { BoardYearGroup } from "@/lib/qualifier";
import type { LockMeta } from "@/lib/qualifier-locks";
import type { Board } from "@/lib/qualifier-results";
import { Panel } from "./QualifierShell";

const POLL_MS = 15_000;
const pad = (n: number) => String(n).padStart(2, "0");

/** Board scopes: the global list plus one tab per year (4th separate). */
type BoardTab = "all" | BoardYearGroup;
const TABS: BoardTab[] = ["all", "1st", "2nd", "3rd", "4th"];

/** The lock list beside the team's score and the live board, refreshed every
 *  15 s so a teammate's capture shows up without a reload. */
export function HubClient({
  locks,
  initial,
  open,
}: {
  locks: LockMeta[];
  initial: Board;
  /** False after the window: locks stop linking. */
  open: boolean;
}) {
  const [board, setBoard] = useState(initial);
  // Opens on ALL: seats go by the overall board, so a year tab alone would
  // mislead. Polling refreshes rows only, so it never resets the tab picked.
  const [tab, setTab] = useState<BoardTab>("all");
  useEffect(() => {
    const tick = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch("/api/ctf/qualifier/board", {
          cache: "no-store",
        });
        if (res.ok) setBoard(await res.json());
      } catch {
        // Offline for a moment: keep the last board.
      }
    };
    const id = setInterval(tick, POLL_MS);
    // Back on the tab: catch up now, not up to 15 s later.
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const mine = board.mine;
  const total = locks.reduce((s, l) => s + l.points, 0);
  const visible =
    tab === "all"
      ? board.rows
      : board.rows
          .filter((r) => r.group === tab)
          .sort(
            (a, b) =>
              (a.groupRank ?? Number.POSITIVE_INFINITY) -
              (b.groupRank ?? Number.POSITIVE_INFINITY),
          );

  return (
    // Phone: team, locks, board. Laptop: locks left, team and board right.
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:grid-rows-[auto_1fr] lg:items-start">
      <Panel
        label={mine ? "YOUR TEAM" : "ADMIN SPECTATOR"}
        className="lg:col-start-2 lg:row-start-1"
      >
        {mine ? (
          <>
            <div className="flex items-end justify-between gap-3">
              <span className="retro text-3xl text-white">
                {mine.score}
                <span className="ml-2 text-[10px] text-muted-foreground">
                  PTS
                </span>
              </span>
              <span className="retro text-[10px] text-brand-light">
                {mine.solved.length} / {locks.length} LOCKS
              </span>
            </div>
            <div className="flex gap-1.5" aria-hidden>
              {locks.map((l) => (
                <span
                  key={l.n}
                  className={`h-3 flex-1 border-2 ${mine.solved.includes(l.n) ? "border-brand bg-brand" : "border-white/15"}`}
                />
              ))}
            </div>
            {mine.hints.length > 0 && (
              <span className="text-[11px] text-muted-foreground">
                {mine.hints.length} hint{mine.hints.length === 1 ? "" : "s"}{" "}
                taken
              </span>
            )}
          </>
        ) : (
          <p className="text-xs leading-relaxed text-muted-foreground">
            Spectating the board as an admin. You have no team score here — use
            the year tabs on the board.
          </p>
        )}
      </Panel>
      <Panel
        label={`THE LOCKS · ${total} PTS`}
        className="lg:col-start-1 lg:row-span-2 lg:row-start-1"
      >
        <ol className="flex flex-col gap-3">
          {locks.map((l) => {
            const done = mine?.solved.includes(l.n) ?? false;
            const hinted = mine?.hints.includes(l.n) ?? false;
            const body = (
              <>
                <span
                  className={`retro hidden size-10 shrink-0 items-center justify-center border-2 text-[10px] sm:flex ${done ? "border-brand bg-brand text-black" : "border-white/15 text-brand-light"}`}
                >
                  {done ? <PixelCheck className="text-base" /> : pad(l.n)}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <span className="retro text-[11px] leading-relaxed text-white">
                    <span className="text-brand-light sm:hidden">
                      {pad(l.n)}{" "}
                    </span>
                    {l.title}
                  </span>
                  <span className="text-xs leading-relaxed text-muted-foreground">
                    {l.teaser}
                  </span>
                  <span className="flex flex-wrap gap-2">
                    <Tag>{l.answer.toUpperCase()}</Tag>
                    {hinted && <Tag tone="hint">HINT TAKEN</Tag>}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-2">
                  {done ? (
                    <span className="retro text-[9px] text-brand-light">
                      CAPTURED
                    </span>
                  ) : (
                    <span className="retro text-[10px] text-white">
                      {l.points}
                      <span className="ml-1 text-[8px] text-muted-foreground">
                        PTS
                      </span>
                    </span>
                  )}
                  {open && (
                    <PixelArrow
                      dir="right"
                      className="text-muted-foreground transition-colors group-hover:text-brand-light"
                    />
                  )}
                </span>
              </>
            );
            const cls = `group flex items-center gap-3 border-2 px-3 py-4 sm:gap-4 sm:px-4 ${done ? "border-brand/50 bg-brand/[0.06]" : "border-white/10"}`;
            return (
              <li key={l.n}>
                {open ? (
                  <Link
                    href={`/ctf/qualifier/${l.slug}`}
                    className={`${cls} transition-colors hover:border-brand focus-visible:border-brand`}
                  >
                    {body}
                  </Link>
                ) : (
                  <div className={cls}>{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      </Panel>

      <Panel
        label={
          board.announced
            ? "FINAL BOARD"
            : board.frozen
              ? "BOARD · FROZEN"
              : "LIVE BOARD"
        }
        className="lg:col-start-2 lg:row-start-2"
      >
        {board.frozen && (
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Frozen for the final minutes. Your own score above stays live.
          </p>
        )}
        <fieldset className="m-0 flex flex-wrap gap-1.5 border-0 p-0">
          <legend className="sr-only">Filter board by year</legend>
          {TABS.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tab === t}
              onClick={() => setTab(t)}
              className={`retro border-2 px-2 py-1 text-[8px] tracking-widest transition-colors max-sm:min-h-11 max-sm:min-w-11 ${tab === t ? "border-brand bg-brand/10 text-brand-light" : "border-white/15 text-muted-foreground hover:text-white"}`}
            >
              {t === "all"
                ? "ALL"
                : `${t.toUpperCase()}${mine?.group === t ? " ★" : ""}`}
            </button>
          ))}
        </fieldset>
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {tab === "all"
            ? "Global board — every team, ranked overall."
            : `Ranked within ${tab}-year teams only. Picks go by the ALL board.`}
        </p>
        {visible.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {tab === "all" ? "No teams yet." : "No teams in this year yet."}
          </p>
        ) : (
          <div className="max-h-[26rem] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[#0a0a0a]">
                <tr className="retro text-[8px] tracking-widest text-muted-foreground">
                  <th className="py-2 pr-2 font-normal">#</th>
                  <th className="py-2 pr-2 font-normal">TEAM</th>
                  <th className="py-2 pr-2 text-right font-normal">LOCKS</th>
                  <th className="py-2 text-right font-normal">PTS</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  // Nothing captured, no hint: no place on the board yet.
                  const unranked = r.locks === 0 && r.score === 0;
                  const shownRank = unranked
                    ? "–"
                    : tab === "all"
                      ? r.rank
                      : (r.groupRank ?? "–");
                  return (
                    <tr
                      key={`${r.rank}-${r.name}`}
                      className={`border-t border-white/10 ${r.you ? "bg-brand/[0.08] text-brand-light" : unranked ? "text-white/40" : "text-white/80"}`}
                    >
                      <td className="py-2 pr-2 tabular-nums">{shownRank}</td>
                      <td className="py-2 pr-2">
                        <span className="block wrap-anywhere">
                          {r.name}
                          {r.you && " (you)"}
                          {tab === "all" && r.group && (
                            <span className="text-muted-foreground">
                              {" "}
                              · {r.group.toUpperCase()}
                            </span>
                          )}
                        </span>
                        {r.picked && (
                          <span className="retro mt-1 inline-block border border-brand px-1 py-0.5 text-[7px] text-brand-light">
                            PICKED
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-2 text-right tabular-nums">
                        {r.locks}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {r.score}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

function Tag({
  children,
  tone = "plain",
}: {
  children: React.ReactNode;
  tone?: "plain" | "hint";
}) {
  return (
    <span
      className={`retro border px-1.5 py-0.5 text-[7px] tracking-widest ${tone === "hint" ? "border-[#facc15]/40 text-[#facc15]" : "border-white/15 text-muted-foreground"}`}
    >
      {children}
    </span>
  );
}
