"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PixelCheck } from "@/components/ui/PixelIcons";
import type { LockMeta } from "@/lib/qualifier-locks";
import type { Board } from "@/lib/qualifier-results";
import { Panel } from "./QualifierShell";

const POLL_MS = 15_000;

/** The lock list, the team's score and the live board, refreshed every 15 s
 *  so a teammate's capture shows up without a reload. */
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
    return () => clearInterval(id);
  }, []);

  const mine = board.mine;
  return (
    <>
      <Panel label="YOUR TEAM">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <span className="retro text-2xl text-white">
            {mine?.score ?? 0}
            <span className="ml-2 text-[10px] text-muted-foreground">PTS</span>
          </span>
          <span className="retro text-[10px] text-brand-light">
            {mine?.solved.length ?? 0} / {locks.length} LOCKS
          </span>
        </div>
      </Panel>

      <Panel label="THE LOCKS">
        <ol className="flex flex-col gap-2">
          {locks.map((l) => {
            const done = mine?.solved.includes(l.n);
            const body = (
              <>
                <span className="retro text-[9px] text-brand-light">
                  {String(l.n).padStart(2, "0")}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="retro text-[11px] text-white">
                    {l.title}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {l.teaser}
                  </span>
                </span>
                <span className="retro shrink-0 text-[9px] text-muted-foreground">
                  {done ? (
                    <span className="flex items-center gap-1 text-brand-light">
                      <PixelCheck /> CAPTURED
                    </span>
                  ) : (
                    `${l.points} PTS`
                  )}
                </span>
              </>
            );
            const cls = `flex items-center gap-4 border-2 px-4 py-3 ${done ? "border-brand/50 bg-brand/[0.06]" : "border-white/10"}`;
            return (
              <li key={l.n}>
                {open ? (
                  <Link
                    href={`/ctf/qualifier/${l.slug}`}
                    className={`${cls} transition-colors hover:border-brand`}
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
          board.frozen ? "BOARD · FROZEN FOR THE FINAL MINUTES" : "LIVE BOARD"
        }
      >
        {board.rows.length === 0 ? (
          <p className="text-xs text-muted-foreground">No teams yet.</p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="retro text-[8px] tracking-widest text-muted-foreground">
                <th className="py-2 pr-3 font-normal">#</th>
                <th className="py-2 pr-3 font-normal">TEAM</th>
                <th className="py-2 pr-3 text-right font-normal">LOCKS</th>
                <th className="py-2 text-right font-normal">PTS</th>
              </tr>
            </thead>
            <tbody>
              {board.rows.map((r) => (
                <tr
                  key={`${r.rank}-${r.name}`}
                  className={`border-t border-white/10 ${r.you ? "text-brand-light" : "text-white/80"}`}
                >
                  <td className="py-2 pr-3">{r.rank}</td>
                  <td className="max-w-[12rem] truncate py-2 pr-3">
                    {r.name}
                    {r.you && " (you)"}
                  </td>
                  <td className="py-2 pr-3 text-right">{r.locks}</td>
                  <td className="py-2 text-right">{r.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
