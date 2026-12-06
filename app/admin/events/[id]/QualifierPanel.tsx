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
  /** A club test team: ranked apart, never picked or emailed for real. */
  isTest: boolean;
  /** "1st", "2nd", "3rd" (4th counts as 3rd), or null with no year answers. */
  group: string | null;
  rank: number;
  score: number;
  solved: number[];
  hints: number;
  /** ISO time the team reached its score. */
  lastAt: string | null;
  size: number;
  /** Null: no decision and no email. */
  proposal: "shortlisted" | "waitlisted" | null;
  decision: TeamDecision | null;
}

const badge = "retro inline-block border-2 px-2 py-1 text-[8px]";
const btn =
  "retro border-2 px-3 py-2 text-[8px] transition-colors disabled:opacity-50";
const testBtn = `${btn} border-white/20 text-white/80 hover:border-brand`;
const realBtn = `${btn} border-brand text-brand-light hover:bg-brand/10`;
const field =
  "border-2 border-white/15 bg-black px-2 py-1.5 font-mono text-base text-white outline-none focus:border-brand sm:text-xs";

const IST = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});

// <input type="datetime-local"> speaks IST wall clock; the API takes instants.
const IST_MS = 330 * 60_000;
const toIstInput = (iso: string) =>
  new Date(new Date(iso).getTime() + IST_MS).toISOString().slice(0, 16);
const fromIstInput = (v: string) => `${v}:00+05:30`;

async function post(url: string, body: unknown, method = "POST") {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await errorMessage(res));
  return res.json();
}

type SendResult = { sent: number; failed: number; remaining: number };

type Windows = {
  startsAt: string;
  endsAt: string;
  locks: number[];
  /** Test teams' own window; null: any time before the real end. */
  testStartsAt: string | null;
  testEndsAt: string | null;
};

/** Qualifier controls and results on the roster: the window, invites and
 *  results (each with a test send to test teams), the ranking per year group
 *  with the proposed shortlist, and each team's answers. Admins only. */
export function QualifierPanel({
  eventId,
  rows,
  seats,
  window: w,
  invites,
  windowLabel,
  state,
}: {
  eventId: string;
  rows: QualifierRow[];
  seats: number;
  window: Windows;
  /** Real team members, and how many have their invite. */
  invites: { total: number; sent: number };
  windowLabel: string;
  state: "before" | "open" | "closed";
}) {
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const [answersFor, setAnswersFor] = useState<QualifierRow | null>(null);

  const real = rows.filter((r) => !r.isTest);
  const tests = rows.filter((r) => r.isTest);
  const groups = [
    ...["1st", "2nd", "3rd"].map((g) => ({
      label: `${g.toUpperCase()} YEAR${g === "3rd" ? " (+4TH)" : ""}`,
      rows: real.filter((r) => r.group === g),
    })),
    { label: "NO YEAR GIVEN", rows: real.filter((r) => r.group == null) },
    {
      label: "TEST TEAMS · HIDDEN FROM PLAYERS, NEVER PICKED",
      rows: tests,
    },
  ].filter((g) => g.rows.length > 0);

  const changes = real.filter((r) => r.proposal && r.decision !== r.proposal);
  const picked = real.filter((r) => r.proposal === "shortlisted").length;
  const waiting = real.filter((r) => r.proposal === "waitlisted").length;
  const testMembers = tests.reduce((s, r) => s + r.size, 0);
  const left = invites.total - invites.sent;

  // One action at a time; the label shows progress.
  const run = async (label: string, job: () => Promise<void>) => {
    setBusy(label);
    try {
      await job();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(null);
      router.refresh();
    }
  };

  const reportSend = (what: string, r: SendResult) => {
    const note = `${what}: ${r.sent} email(s) sent${r.failed ? `, ${r.failed} not sent` : ""}.`;
    if (r.failed) toast.error(`${note} Press again to retry.`);
    else toast.success(note);
  };

  const testSend = (kind: "invite" | "results") =>
    run("SENDING TEST", async () => {
      if (testMembers === 0)
        throw new Error("No test team yet. Mark a team TEST first.");
      const r: SendResult = await post("/api/admin/qualifier/send", {
        eventId,
        kind,
        mode: "test",
      });
      reportSend(`Test ${kind === "invite" ? "invite" : "results"}`, r);
    });

  const realInvites = async () => {
    const ok = await confirm({
      title: "SEND REAL INVITES?",
      message: `${left} people get the invite with their team's password. The mail says the qualifier is open ${windowLabel}: check that is the real window. Test teams are skipped, and nobody gets it twice.`,
      confirmLabel: "SEND",
      typeToConfirm: "SEND",
    });
    if (!ok) return;
    await run("SENDING INVITES", async () => {
      let sent = 0;
      let failed = 0;
      for (;;) {
        const r: SendResult = await post("/api/admin/qualifier/send", {
          eventId,
          kind: "invite",
          mode: "real",
        });
        sent += r.sent;
        failed = r.failed;
        setBusy(`SENDING INVITES · ${sent} SENT · ${r.remaining} LEFT`);
        // Stop when done, or when a batch got nobody through.
        if (r.remaining === 0 || r.sent === 0) break;
      }
      reportSend("Invites", { sent, failed, remaining: 0 });
    });
  };

  const realResults = async () => {
    const ok = await confirm({
      title: "SEND REAL RESULTS?",
      message: `${changes.length} team(s) get their decision: ${picked} shortlisted and ${waiting} on the waiting list in total. Every member of those teams is emailed, and the qualifier page shows the picked teams. Other teams get no email.`,
      confirmLabel: "SEND",
      typeToConfirm: "SEND",
    });
    if (!ok) return;
    await run("SENDING RESULTS", async () => {
      let failed = 0;
      for (const [i, r] of changes.entries()) {
        setBusy(`SENDING RESULTS · ${i + 1} / ${changes.length} · ${r.name}`);
        try {
          await post(
            `/api/events/${eventId}/teams/${r.teamId}`,
            { decision: r.proposal, current: r.decision },
            "PATCH",
          );
        } catch (e) {
          failed++;
          toast.error(`${r.name}: ${e instanceof Error ? e.message : e}`);
        }
      }
      if (failed === 0) toast.success("Results sent");
    });
  };

  const setTest = async (r: QualifierRow, isTest: boolean) => {
    const ok = await confirm({
      title: isTest ? "MAKE TEST TEAM?" : "MAKE REAL TEAM?",
      message: isTest
        ? `"${r.name}" can then play any time, is hidden from the public board, is never picked, and gets no real emails. Only do this for the club's own test team.`
        : `"${r.name}" goes back to a normal team. Only possible while it has no captures or hints.`,
      confirmLabel: isTest ? "MAKE TEST" : "MAKE REAL",
    });
    if (!ok) return;
    await run("SAVING", async () => {
      await post("/api/admin/qualifier/test-team", {
        teamId: r.teamId,
        isTest,
      });
      toast.success(isTest ? "Marked as a test team" : "Now a real team");
    });
  };

  return (
    <div className="space-y-4 border-2 border-brand/30 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="retro text-[9px] tracking-widest text-brand-light">
          QUALIFIER · {state.toUpperCase()} · {windowLabel} · {seats} SEATS
        </span>
        {busy && (
          <span
            role="status"
            className="retro text-[8px] tracking-widest text-[#facc15]"
          >
            {busy}
          </span>
        )}
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <WindowCard
          eventId={eventId}
          seats={seats}
          window={w}
          state={state}
          disabled={!!busy}
          confirm={confirm}
          run={run}
        />
        <TestWindowCard
          eventId={eventId}
          window={w}
          disabled={!!busy}
          confirm={confirm}
          run={run}
        />
        <Card
          title="INVITES"
          note={`${invites.sent} of ${invites.total} members invited. Each mail has the team's password. New members join until registration closes: press again then to invite them. Test: ${testMembers} test-team member(s) only.`}
        >
          <button
            type="button"
            onClick={() => testSend("invite")}
            disabled={!!busy}
            className={testBtn}
          >
            TEST INVITE
          </button>
          <button
            type="button"
            onClick={realInvites}
            disabled={!!busy || left === 0 || state === "closed"}
            className={realBtn}
          >
            {left === 0 ? "ALL INVITED" : `SEND REAL INVITES (${left})`}
          </button>
        </Card>
        <Card
          title="RESULTS"
          note={
            state === "closed"
              ? `Proposal: ${picked} shortlisted, ${waiting} waiting list, the rest no email. Test: both result emails to test teams only.`
              : "Real results unlock when the window closes. Test: both result emails to test teams only."
          }
        >
          <button
            type="button"
            onClick={() => testSend("results")}
            disabled={!!busy}
            className={testBtn}
          >
            TEST RESULTS
          </button>
          <button
            type="button"
            onClick={realResults}
            disabled={!!busy || state !== "closed" || changes.length === 0}
            className={realBtn}
          >
            {state !== "closed"
              ? "REAL RESULTS (AFTER CLOSE)"
              : changes.length === 0
                ? "RESULTS SENT"
                : `SEND REAL RESULTS (${changes.length} TEAMS)`}
          </button>
        </Card>
      </div>

      {groups.map((g) => (
        <div key={g.label} className="space-y-2">
          <span className="retro block text-[8px] tracking-widest text-zinc-500">
            {g.label} · {g.rows.length} TEAMS
          </span>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[48rem] text-left font-mono text-xs">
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
                      <ProposalBadge row={r} />
                    </td>
                    <td className="py-2 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setTest(r, !r.isTest)}
                        disabled={!!busy}
                        className={`${btn} mr-2 border-white/15 text-white/50 hover:border-[#facc15] hover:text-[#facc15]`}
                      >
                        {r.isTest ? "MAKE REAL" : "MAKE TEST"}
                      </button>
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

function ProposalBadge({ row: r }: { row: QualifierRow }) {
  if (r.isTest)
    return (
      <span className={`${badge} border-[#facc15]/60 text-[#facc15]`}>
        TEST
      </span>
    );
  return (
    <>
      {r.proposal === "shortlisted" ? (
        <span className={`${badge} border-brand text-brand-light`}>
          SHORTLIST
        </span>
      ) : r.proposal === "waitlisted" ? (
        <span className={`${badge} border-[#eab308]/60 text-[#facc15]`}>
          WAITING
        </span>
      ) : (
        <span className="text-zinc-600">no email</span>
      )}
      {r.decision && r.decision !== r.proposal && (
        <span className="ml-2 text-[10px] text-zinc-500">now {r.decision}</span>
      )}
    </>
  );
}

function Card({
  title,
  note,
  children,
}: {
  title: string;
  note: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 border-2 border-white/10 p-3">
      <span className="retro text-[8px] tracking-widest text-zinc-400">
        {title}
      </span>
      <p className="text-[11px] leading-relaxed text-zinc-500">{note}</p>
      <div className="mt-auto flex flex-wrap gap-2">{children}</div>
    </section>
  );
}

function WindowCard({
  eventId,
  seats,
  window: w,
  state,
  disabled,
  confirm,
  run,
}: {
  eventId: string;
  seats: number;
  window: Windows;
  state: "before" | "open" | "closed";
  disabled: boolean;
  confirm: ReturnType<typeof useConfirm>["confirm"];
  run: (label: string, job: () => Promise<void>) => Promise<void>;
}) {
  const [start, setStart] = useState(() => toIstInput(w.startsAt));
  const [end, setEnd] = useState(() => toIstInput(w.endsAt));
  const [seatCount, setSeatCount] = useState(String(seats));
  const [locks, setLocks] = useState(w.locks);

  const save = async () => {
    const ok = await confirm({
      title: "CHANGE THE WINDOW?",
      message: `Open ${start.replace("T", " ")} to ${end.replace("T", " ")} IST, ${seatCount} seats, locks ${[...locks].sort().join(", ")}. ${state === "open" ? "The qualifier is live: every team sees this at once." : "Invites already sent still show the old times."}`,
      confirmLabel: "SAVE",
      danger: state === "open",
    });
    if (!ok) return;
    await run("SAVING", async () => {
      await post(
        "/api/admin/qualifier/window",
        {
          eventId,
          startsAt: fromIstInput(start),
          endsAt: fromIstInput(end),
          seats: Number(seatCount),
          locks,
        },
        "PUT",
      );
      toast.success("Window saved");
    });
  };

  return (
    <Card
      title="REAL WINDOW (IST)"
      note="When real teams can play. The invite email states it."
    >
      <div className="grid w-full gap-2 font-mono text-[11px] text-zinc-400">
        <label className="flex flex-col gap-1">
          OPENS
          <input
            type="datetime-local"
            value={start}
            onChange={(e) => setStart(e.target.value)}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1">
          CLOSES
          <input
            type="datetime-local"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            className={field}
          />
        </label>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            SEATS
            <input
              type="number"
              min={1}
              max={100}
              value={seatCount}
              onChange={(e) => setSeatCount(e.target.value)}
              className={`${field} w-20`}
            />
          </label>
          <fieldset className="flex flex-wrap items-center gap-2">
            <legend className="mb-1">LOCKS</legend>
            {LOCKS.map((l) => (
              <label key={l.n} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={locks.includes(l.n)}
                  onChange={(e) =>
                    setLocks((ls) =>
                      e.target.checked
                        ? [...ls, l.n]
                        : ls.filter((n) => n !== l.n),
                    )
                  }
                  className="accent-[#a78bfa]"
                />
                {l.n}
              </label>
            ))}
          </fieldset>
        </div>
      </div>
      <button
        type="button"
        onClick={save}
        disabled={disabled || !start || !end || locks.length === 0}
        className={realBtn}
      >
        SAVE WINDOW
      </button>
    </Card>
  );
}

function TestWindowCard({
  eventId,
  window: w,
  disabled,
  confirm,
  run,
}: {
  eventId: string;
  window: Windows;
  disabled: boolean;
  confirm: ReturnType<typeof useConfirm>["confirm"];
  run: (label: string, job: () => Promise<void>) => Promise<void>;
}) {
  const [start, setStart] = useState(() =>
    w.testStartsAt ? toIstInput(w.testStartsAt) : "",
  );
  const [end, setEnd] = useState(() =>
    w.testEndsAt ? toIstInput(w.testEndsAt) : "",
  );
  const set = w.testStartsAt != null;

  const save = async (clear: boolean) => {
    const ok = await confirm({
      title: clear ? "CLEAR THE TEST WINDOW?" : "SET THE TEST WINDOW?",
      message: clear
        ? "Test teams can then play any time before the real window ends."
        : `Test teams can play only from ${start.replace("T", " ")} to ${end.replace("T", " ")} IST. Real teams are not affected.`,
      confirmLabel: "SAVE",
      danger: false,
    });
    if (!ok) return;
    await run("SAVING", async () => {
      await post(
        "/api/admin/qualifier/test-window",
        {
          eventId,
          startsAt: clear ? null : fromIstInput(start),
          endsAt: clear ? null : fromIstInput(end),
        },
        "PUT",
      );
      if (clear) {
        setStart("");
        setEnd("");
      }
      toast.success(clear ? "Test window cleared" : "Test window saved");
    });
  };

  return (
    <Card
      title="TEST WINDOW (IST)"
      note={
        set
          ? "When test teams can play: a rehearsal. Real teams are not affected."
          : "Not set: test teams can play any time before the real window ends. Set one to rehearse a real start and close."
      }
    >
      <div className="grid w-full gap-2 font-mono text-[11px] text-zinc-400">
        <label className="flex flex-col gap-1">
          OPENS
          <input
            type="datetime-local"
            value={start}
            onChange={(e) => setStart(e.target.value)}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1">
          CLOSES
          <input
            type="datetime-local"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            className={field}
          />
        </label>
      </div>
      <button
        type="button"
        onClick={() => save(false)}
        disabled={disabled || !start || !end}
        className={testBtn}
      >
        SAVE TEST WINDOW
      </button>
      {set && (
        <button
          type="button"
          onClick={() => save(true)}
          disabled={disabled}
          className={testBtn}
        >
          CLEAR
        </button>
      )}
    </Card>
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
  // Grants and take-backs made in this dialog, until the page refreshes.
  const [changed, setChanged] = useState<Record<number, boolean>>({});
  const teamId = row?.teamId;

  useEffect(() => {
    setData(null);
    setChanged({});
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
    await change(lock, true);
  };

  const takeBack = async (lock: number, title: string) => {
    if (!row) return;
    const ok = await confirm({
      title: "TAKE LOCK BACK?",
      message: `Remove lock ${lock} (${title}) from "${row.name}"? Its points go at once, whether it was captured or granted. The team can capture it again. It's logged.`,
      confirmLabel: "TAKE BACK",
    });
    if (!ok) return;
    await change(lock, false);
  };

  const change = async (lock: number, give: boolean) => {
    if (!row) return;
    try {
      await post(
        "/api/admin/qualifier/grant",
        { teamId: row.teamId, lock },
        give ? "POST" : "DELETE",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
      return;
    }
    setChanged((c) => ({ ...c, [lock]: give }));
    toast.success(give ? "Lock granted" : "Lock taken back");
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
            changed[a.lock] ?? row?.solved.includes(a.lock) ?? false;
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
                <span className="flex items-center gap-3">
                  <span className="retro text-[8px] text-brand-light">
                    CAPTURED
                  </span>
                  <button
                    type="button"
                    onClick={() => takeBack(a.lock, a.title)}
                    className={`${btn} border-white/15 text-white/60 hover:border-red-500/60 hover:text-red-400`}
                  >
                    TAKE BACK
                  </button>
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
