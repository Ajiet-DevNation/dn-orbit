"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "@/components/ui/8bit-toast";
import { useConfirm } from "@/components/ui/PixelConfirm";
import { PixelModal } from "@/components/ui/PixelModal";
import { LOCKS } from "@/lib/qualifier-locks";
import type { TeamDecision } from "@/lib/teams";
import { errorMessage } from "@/lib/utils";

export interface QualifierRow {
  teamId: string;
  name: string;
  /** "1st", "2nd", "3rd" (4th counts as 3rd), or null with no year answers. */
  group: string | null;
  rank: number;
  score: number;
  solved: number[];
  hints: number;
  /** ISO time the team reached its score. */
  lastAt: string | null;
  size: number;
  proposal: "shortlisted" | "waitlisted";
  decision: TeamDecision | null;
}

const badge = "retro inline-block border-2 px-2 py-1 text-[8px]";
const btn =
  "retro border-2 px-3 py-2 text-[8px] transition-colors disabled:opacity-50";

const IST = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});

/** Qualifier results on the roster: ranking per year group, the proposed
 *  shortlist, one-click apply, and each team's answers. Admins only. */
export function QualifierPanel({
  eventId,
  rows,
  seats,
  windowLabel,
  state,
}: {
  eventId: string;
  rows: QualifierRow[];
  seats: number;
  windowLabel: string;
  state: "before" | "open" | "closed";
}) {
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  const [applying, setApplying] = useState<string | null>(null);
  const [answersFor, setAnswersFor] = useState<QualifierRow | null>(null);

  const groups = [
    ...["1st", "2nd", "3rd"].map((g) => ({
      label: `${g.toUpperCase()} YEAR${g === "3rd" ? " (+4TH)" : ""}`,
      rows: rows.filter((r) => r.group === g),
    })),
    { label: "NO YEAR GIVEN", rows: rows.filter((r) => r.group == null) },
  ].filter((g) => g.rows.length > 0);

  const changes = rows.filter((r) => r.decision !== r.proposal);
  const picked = rows.filter((r) => r.proposal === "shortlisted").length;

  const apply = async () => {
    const ok = await confirm({
      title: "APPLY PROPOSAL?",
      message: `${changes.length} team(s) get a new decision: ${picked} shortlisted in total, the rest on the waiting list. Every member of a changed team is emailed. ${state !== "closed" ? "The qualifier is still running: scores can still change." : ""}`,
      confirmLabel: "APPLY & EMAIL",
    });
    if (!ok) return;
    let failed = 0;
    for (const [i, r] of changes.entries()) {
      setApplying(`${i + 1} / ${changes.length} · ${r.name}`);
      try {
        const res = await fetch(`/api/events/${eventId}/teams/${r.teamId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ decision: r.proposal, current: r.decision }),
        });
        if (!res.ok) {
          failed++;
          toast.error(`${r.name}: ${await errorMessage(res)}`);
        }
      } catch {
        failed++;
        toast.error(`${r.name}: network error`);
      }
    }
    setApplying(null);
    if (failed === 0) toast.success("Proposal applied");
    router.refresh();
  };

  return (
    <div className="space-y-4 border-2 border-brand/30 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="retro text-[9px] tracking-widest text-brand-light">
          QUALIFIER · {state.toUpperCase()} · {windowLabel} · {seats} SEATS
        </span>
        <button
          type="button"
          onClick={apply}
          disabled={!!applying || changes.length === 0}
          className={`${btn} border-brand text-brand-light hover:bg-brand/10`}
        >
          {applying
            ? `APPLYING ${applying}`
            : changes.length === 0
              ? "PROPOSAL APPLIED"
              : `APPLY PROPOSAL (${changes.length} CHANGES)`}
        </button>
      </div>
      {groups.map((g) => (
        <div key={g.label} className="space-y-2">
          <span className="retro block text-[8px] tracking-widest text-zinc-500">
            {g.label} · {g.rows.length} TEAMS
          </span>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left font-mono text-xs">
              <thead>
                <tr className="retro text-[7px] tracking-widest text-zinc-500">
                  <th className="py-2 pr-3 font-normal">RANK</th>
                  <th className="py-2 pr-3 font-normal">TEAM</th>
                  <th className="py-2 pr-3 font-normal">PTS</th>
                  <th className="py-2 pr-3 font-normal">LOCKS</th>
                  <th className="py-2 pr-3 font-normal">HINTS</th>
                  <th className="py-2 pr-3 font-normal">REACHED</th>
                  <th className="py-2 pr-3 font-normal">PROPOSAL</th>
                  <th className="py-2 font-normal" />
                </tr>
              </thead>
              <tbody>
                {g.rows.map((r) => (
                  <tr
                    key={r.teamId}
                    className="border-t border-white/10 text-white/80"
                  >
                    <td className="py-2 pr-3">{r.rank}</td>
                    <td className="py-2 pr-3 text-white">
                      {r.name}
                      <span className="ml-2 text-zinc-500">({r.size})</span>
                    </td>
                    <td className="py-2 pr-3">{r.score}</td>
                    <td className="py-2 pr-3">
                      {LOCKS.map((l) =>
                        r.solved.includes(l.n) ? l.n : "·",
                      ).join(" ")}
                    </td>
                    <td className="py-2 pr-3">{r.hints}</td>
                    <td className="py-2 pr-3 text-zinc-400">
                      {r.lastAt ? IST.format(new Date(r.lastAt)) : "—"}
                    </td>
                    <td className="py-2 pr-3">
                      <span
                        className={`${badge} ${r.proposal === "shortlisted" ? "border-brand text-brand-light" : "border-[#eab308]/60 text-[#facc15]"}`}
                      >
                        {r.proposal === "shortlisted" ? "SHORTLIST" : "WAITING"}
                      </span>
                      {r.decision && r.decision !== r.proposal && (
                        <span className="ml-2 text-[10px] text-zinc-500">
                          now {r.decision}
                        </span>
                      )}
                    </td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => setAnswersFor(r)}
                        className={`${btn} border-white/15 text-white/70 hover:border-brand`}
                      >
                        ANSWERS
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      <AnswersModal
        row={answersFor}
        onClose={() => setAnswersFor(null)}
        onGranted={() => router.refresh()}
      />
      {dialog}
    </div>
  );
}

type Answers = {
  answers: { lock: number; title: string; answer: string }[];
  notes: string[];
};

function AnswersModal({
  row,
  onClose,
  onGranted,
}: {
  row: QualifierRow | null;
  onClose: () => void;
  onGranted: () => void;
}) {
  const { confirm, dialog } = useConfirm();
  const [data, setData] = useState<Answers | null>(null);
  const [granted, setGranted] = useState<number[]>([]);
  const teamId = row?.teamId;

  useEffect(() => {
    setData(null);
    setGranted([]);
    if (!teamId) return;
    let live = true;
    fetch(`/api/admin/qualifier/answers?teamId=${encodeURIComponent(teamId)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((a: Answers) => {
        if (live) setData(a);
      })
      .catch(() => toast.error("Couldn't load answers"));
    return () => {
      live = false;
    };
  }, [teamId]);

  const grant = async (lock: number, title: string) => {
    if (!row) return;
    const ok = await confirm({
      title: "GRANT LOCK?",
      message: `Give "${row.name}" lock ${lock} (${title}) without solving it? Use this only for a puzzle bug. It's logged.`,
      confirmLabel: "GRANT",
    });
    if (!ok) return;
    const res = await fetch("/api/admin/qualifier/grant", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ teamId: row.teamId, lock }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(body.error ?? "Couldn't grant");
      return;
    }
    setGranted((g) => [...g, lock]);
    toast.success("Lock granted");
    onGranted();
  };

  return (
    <PixelModal
      open={!!row}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={row ? `ANSWERS · ${row.name}` : "ANSWERS"}
      description="Only admins see this. Don't share answers with teams."
    >
      <div className="space-y-4 font-mono text-xs">
        {data?.answers.map((a) => {
          const solved =
            row?.solved.includes(a.lock) || granted.includes(a.lock);
          return (
            <div
              key={a.lock}
              className="flex flex-wrap items-center justify-between gap-3 border-2 border-white/10 p-3"
            >
              <span className="flex flex-col gap-1">
                <span className="retro text-[8px] text-zinc-500">
                  LOCK {a.lock} · {a.title}
                </span>
                <span className="select-all text-white">{a.answer}</span>
              </span>
              {solved ? (
                <span className="retro text-[8px] text-brand-light">
                  CAPTURED
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => grant(a.lock, a.title)}
                  className={`${btn} border-red-500/40 text-red-400 hover:bg-red-500/10`}
                >
                  GRANT
                </button>
              )}
            </div>
          );
        })}
        {data?.notes.map((n) => (
          <p key={n} className="text-zinc-400">
            {n}
          </p>
        ))}
      </div>
      {dialog}
    </PixelModal>
  );
}
