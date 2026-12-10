"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/ui/8bit-toast";
import { useConfirm } from "@/components/ui/PixelConfirm";
import { PixelModal } from "@/components/ui/PixelModal";
import {
  fromIstParts,
  fromPicker,
  istLabel,
  maskDate,
  maskTime,
  spanLabel,
  toIstParts,
  toPicker,
  windowProblem,
} from "@/lib/ist-time";
import { LOCKS } from "@/lib/qualifier-locks";
import type { TeamDecision } from "@/lib/teams";
import { errorMessage } from "@/lib/utils";

export interface QualifierRow {
  teamId: string;
  name: string;
  /** A club test team: ranked apart, never picked or emailed for real. */
  isTest: boolean;
  /** Majority year, "1st" to "4th", or null with no year answers. */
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
  "retro border-2 px-3 py-2 text-[8px] transition-colors disabled:opacity-40";
const testBtn = `${btn} border-white/20 text-white/80 hover:border-brand`;
const realBtn = `${btn} border-brand text-brand-light hover:bg-brand/10`;
const field =
  "border-2 border-white/15 bg-black px-2 py-1.5 font-mono text-base text-white outline-none focus:border-brand sm:text-xs";

async function post(url: string, body: unknown, method = "POST") {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await errorMessage(res));
  return res.json();
}

// The clock for "opens in 2h" lines. Null on the server and the first paint,
// so the server's HTML and the browser's agree.
function useNow() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

const byNumber = (a: number, b: number) => a - b;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "S"}`;

type SendResult = { sent: number; failed: number; remaining: number };

type Windows = {
  startsAt: string;
  endsAt: string;
  locks: number[];
  /** Test teams' own window; null: any time before the real end. */
  testStartsAt: string | null;
  testEndsAt: string | null;
};

type Run = (label: string, job: () => Promise<void>) => Promise<void>;
type Confirm = ReturnType<typeof useConfirm>["confirm"];

/** Qualifier controls and results on the roster: the real and test windows,
 *  the emails (each with a test send to test teams), the leaderboard with
 *  the proposed shortlist, and each team's answers. Admins only. */
type SendKind = "invite" | "results" | "not-selected";
const SEND_NAME: Record<SendKind, string> = {
  invite: "Test invite",
  results: "Test results",
  "not-selected": "Test not-picked email",
};

export function QualifierPanel({
  eventId,
  rows,
  seats,
  window: w,
  invites,
  notPicked,
  announced,
  state,
}: {
  eventId: string;
  rows: QualifierRow[];
  seats: number;
  window: Windows;
  /** Real team members, and how many have their invite. */
  invites: { total: number; sent: number };
  /** Members of teams the results left out, and how many have that email. */
  notPicked: { total: number; sent: number };
  /** The real results are out (lib/qualifier-results.ts resultsOut). */
  announced: boolean;
  state: "before" | "open" | "closed";
}) {
  const router = useRouter();
  const now = useNow();
  const { confirm, dialog } = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const [answersFor, setAnswersFor] = useState<QualifierRow | null>(null);

  const real = rows.filter((r) => !r.isTest);
  const tests = rows.filter((r) => r.isTest);
  const groups = [
    {
      label: "TEST TEAMS · HIDDEN FROM PLAYERS, NEVER PICKED",
      rows: tests,
    },
    // Already in rank order (page.tsx ranks them with rankTeams).
    { label: "LEADERBOARD", rows: real },
  ].filter((g) => g.rows.length > 0);

  // Every real team whose decision differs from the proposal, including an
  // old decision on a team now outside it: that one is undone, no email.
  // After the send, exactly the proposed teams hold a decision.
  const changes = real.filter((r) => r.decision !== r.proposal);
  const undo = changes.filter((r) => !r.proposal).length;
  const picked = real.filter((r) => r.proposal === "shortlisted").length;
  const waiting = real.filter((r) => r.proposal === "waitlisted").length;
  const testMembers = tests.reduce((s, r) => s + r.size, 0);
  const left = invites.total - invites.sent;
  const notPickedLeft = notPicked.total - notPicked.sent;
  const realLabel = `${istLabel(w.startsAt)} → ${istLabel(w.endsAt)} IST`;
  const until = (iso: string) =>
    now == null ? "" : spanLabel(Date.parse(iso) - now).toUpperCase();
  const phase =
    state === "before"
      ? `NOT OPEN YET${now ? ` · OPENS IN ${until(w.startsAt)}` : ""}`
      : state === "open"
        ? `OPEN NOW${now ? ` · CLOSES IN ${until(w.endsAt)}` : ""}`
        : "OVER";

  // One action at a time; the label shows progress.
  const run: Run = async (label, job) => {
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

  const testSend = (kind: SendKind) =>
    run("SENDING TEST", async () => {
      if (testMembers === 0)
        throw new Error("No test team yet. Press MAKE TEST on a team first.");
      const r: SendResult = await post("/api/admin/qualifier/send", {
        eventId,
        kind,
        mode: "test",
      });
      reportSend(SEND_NAME[kind], r);
    });

  /** A real send in batches: the server mails a few per call, so call again
   *  until none remain or a batch gets nobody through. */
  const realBatches = (
    kind: "invite" | "not-selected",
    label: string,
    what: string,
  ) =>
    run(label, async () => {
      let sent = 0;
      let failed = 0;
      for (;;) {
        const r: SendResult = await post("/api/admin/qualifier/send", {
          eventId,
          kind,
          mode: "real",
        });
        sent += r.sent;
        failed = r.failed;
        setBusy(`${label} · ${sent} SENT · ${r.remaining} LEFT`);
        if (r.remaining === 0 || r.sent === 0) break;
      }
      reportSend(what, { sent, failed, remaining: 0 });
    });

  const realInvites = async () => {
    const ok = await confirm({
      title: "SEND REAL INVITES?",
      message: `${left} people get the invite with their team's password. The mail says the qualifier is open ${realLabel}: check that is right. Test teams are skipped, and nobody gets it twice.`,
      confirmLabel: "SEND",
      typeToConfirm: "SEND",
    });
    if (!ok) return;
    await realBatches("invite", "SENDING INVITES", "Invites");
  };

  const realNotPicked = async () => {
    const ok = await confirm({
      title: "SEND NOT-PICKED EMAILS?",
      message: `${notPickedLeft} people in teams that are neither shortlisted nor waitlisted get a thank-you with their team's final rank and a link to the shortlist page. Test teams are skipped, and nobody gets it twice.`,
      confirmLabel: "SEND",
      typeToConfirm: "SEND",
    });
    if (!ok) return;
    await realBatches(
      "not-selected",
      "SENDING NOT-PICKED",
      "Not-picked emails",
    );
  };

  const realResults = async () => {
    const ok = await confirm({
      title: "SEND REAL RESULTS?",
      message: `${changes.length - undo} team(s) get their decision: ${picked} shortlisted and ${waiting} on the waiting list in total. Every member of those teams is emailed, and the qualifier page shows the picked teams. Other teams get no email.${undo ? ` ${undo} team(s) outside the proposal lose an earlier decision, without an email.` : ""}`,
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
        ? `"${r.name}" then plays in the test window, is hidden from the public board, is never picked, and gets no real emails. Only do this for the club's own test team.`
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
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <span className="retro block text-[9px] tracking-widest text-brand-light">
            QUALIFIER · {phase}
          </span>
          <p className="font-mono text-xs text-zinc-300">
            Real window: {realLabel} · {seats} seats · locks{" "}
            {[...w.locks].sort(byNumber).join(", ")}
          </p>
        </div>
        {busy && (
          <span
            role="status"
            className="retro text-[8px] tracking-widest text-[#facc15]"
          >
            {busy}
          </span>
        )}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <WindowCard
          eventId={eventId}
          seats={seats}
          window={w}
          state={state}
          now={now}
          disabled={!!busy}
          confirm={confirm}
          run={run}
        />
        <TestWindowCard
          eventId={eventId}
          window={w}
          tests={tests}
          now={now}
          disabled={!!busy}
          confirm={confirm}
          run={run}
        />
      </div>

      <section className="space-y-3 border-2 border-white/10 p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="retro text-[8px] tracking-widest text-zinc-400">
            EMAILS
          </span>
          <span className="text-[11px] text-zinc-500">
            SEND TEST mails only test-team members ({testMembers}), with [TEST]
            in the subject.
          </span>
        </div>
        <EmailRow
          title="INVITES"
          note={`${invites.sent} of ${invites.total} members invited. Each mail has the team's password. People who join while the qualifier is open are emailed automatically; press again for anyone missed, or to send before it opens.`}
        >
          <button
            type="button"
            onClick={() => testSend("invite")}
            disabled={!!busy}
            className={testBtn}
          >
            SEND TEST
          </button>
          <button
            type="button"
            onClick={realInvites}
            disabled={!!busy || left === 0 || state === "closed"}
            className={realBtn}
          >
            {left === 0 ? "ALL INVITED" : `SEND REAL (${left})`}
          </button>
        </EmailRow>
        <EmailRow
          title="RESULTS"
          note={
            state === "closed"
              ? `Proposal: ${picked} shortlisted, ${waiting} waiting list, the rest no email.`
              : `Real results unlock when the real window closes, ${istLabel(w.endsAt)} IST. The test send works now.`
          }
        >
          <button
            type="button"
            onClick={() => testSend("results")}
            disabled={!!busy}
            className={testBtn}
          >
            SEND TEST
          </button>
          <button
            type="button"
            onClick={realResults}
            disabled={!!busy || state !== "closed" || changes.length === 0}
            className={realBtn}
          >
            {state !== "closed"
              ? "SEND REAL · LOCKED"
              : changes.length === 0
                ? "RESULTS SENT"
                : `SEND REAL (${plural(changes.length, "TEAM")})`}
          </button>
        </EmailRow>
        <EmailRow
          title="NOT PICKED"
          note={
            announced
              ? `${notPicked.sent} of ${notPicked.total} members of teams with no decision emailed: a thank-you with their team's rank and a link to /ctf/shortlisted.`
              : "Unlocks once the real results are sent. Then every member of a team with no decision gets a thank-you with the team's rank. The test send works now."
          }
        >
          <button
            type="button"
            onClick={() => testSend("not-selected")}
            disabled={!!busy}
            className={testBtn}
          >
            SEND TEST
          </button>
          <button
            type="button"
            onClick={realNotPicked}
            disabled={!!busy || !announced || notPickedLeft === 0}
            className={realBtn}
          >
            {!announced
              ? "SEND REAL · LOCKED"
              : notPickedLeft === 0
                ? "ALL SENT"
                : `SEND REAL (${notPickedLeft})`}
          </button>
        </EmailRow>
      </section>

      {groups.map((g) => (
        <div key={g.label} className="space-y-2">
          <span
            className={`retro block text-[8px] tracking-widest ${g.rows === tests ? "text-[#facc15]" : "text-zinc-500"}`}
          >
            {g.label} · {plural(g.rows.length, "TEAM")}
          </span>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[48rem] text-left font-mono text-xs">
              <thead>
                <tr className="retro text-[7px] tracking-widest text-zinc-500">
                  <th className="py-2 pr-3 font-normal">RANK</th>
                  <th className="py-2 pr-3 font-normal">TEAM</th>
                  <th className="py-2 pr-3 font-normal">YEAR</th>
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
                    {/* Teams that haven't started all tie: a column of 1s
                        says nothing. */}
                    <td className="py-2 pr-3">
                      {r.solved.length || r.hints ? r.rank : "—"}
                    </td>
                    <td className="py-2 pr-3 text-white">
                      {r.name}
                      <span className="ml-2 text-zinc-500">({r.size})</span>
                    </td>
                    <td className="py-2 pr-3 text-zinc-400">
                      {r.group ?? "—"}
                    </td>
                    <td className="py-2 pr-3">{r.score}</td>
                    <td className="py-2 pr-3">
                      {LOCKS.map((l) =>
                        r.solved.includes(l.n) ? l.n : "·",
                      ).join(" ")}
                    </td>
                    <td className="py-2 pr-3">{r.hints}</td>
                    <td className="py-2 pr-3 text-zinc-400">
                      {r.lastAt ? istLabel(r.lastAt) : "—"}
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
  note: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 border-2 border-white/10 p-3">
      <span className="retro text-[8px] tracking-widest text-zinc-400">
        {title}
      </span>
      <p className="text-[11px] leading-relaxed text-zinc-400">{note}</p>
      <div className="flex flex-wrap items-start gap-2">{children}</div>
    </section>
  );
}

function EmailRow({
  title,
  note,
  children,
}: {
  title: string;
  note: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-2 border-t border-white/10 pt-3 sm:grid-cols-[6rem_1fr_auto] sm:items-center">
      <span className="retro text-[8px] tracking-widest text-white/80">
        {title}
      </span>
      <p className="text-[11px] leading-relaxed text-zinc-400">{note}</p>
      <div className="flex flex-wrap gap-2 sm:justify-end">{children}</div>
    </div>
  );
}

type Parts = { date: string; time: string };
const EMPTY: Parts = { date: "", time: "" };
const same = (a: Parts, b: Parts) => a.date === b.date && a.time === b.time;

/** A DD-MM-YYYY date and 24-hour time in IST, with a calendar button and the
 *  time read back in words with AM/PM. */
function DateTimeField({
  label,
  value,
  onChange,
  now,
}: {
  label: string;
  value: Parts;
  onChange: (v: Parts) => void;
  now: number | null;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const iso = fromIstParts(value.date, value.time);
  const empty = !value.date && !value.time;
  const when =
    iso && now != null
      ? Date.parse(iso) > now
        ? ` · in ${spanLabel(Date.parse(iso) - now)}`
        : ` · ${spanLabel(now - Date.parse(iso))} ago`
      : "";

  return (
    <div className="flex w-full flex-col gap-1 font-mono text-[11px] text-zinc-400">
      {label}
      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-label={`${label} date, DD-MM-YYYY`}
          placeholder="DD-MM-YYYY"
          inputMode="numeric"
          maxLength={10}
          value={value.date}
          onChange={(e) =>
            onChange({ ...value, date: maskDate(e.target.value) })
          }
          className={`${field} w-32`}
        />
        <input
          aria-label={`${label} time, 24-hour HH:MM`}
          placeholder="HH:MM"
          inputMode="numeric"
          maxLength={5}
          value={value.time}
          onChange={(e) =>
            onChange({ ...value, time: maskTime(e.target.value) })
          }
          className={`${field} w-20`}
        />
        <span className="relative">
          <button
            type="button"
            aria-label={`Pick ${label.toLowerCase()} on a calendar`}
            onClick={() => picker.current?.showPicker?.()}
            className={`${btn} border-white/15 text-white/70 hover:border-brand`}
          >
            CALENDAR
          </button>
          {/* The browser's own calendar; the typed boxes above stay the
              source of truth. */}
          <input
            ref={picker}
            type="datetime-local"
            tabIndex={-1}
            aria-hidden
            value={toPicker(value.date, value.time)}
            onChange={(e) => {
              if (e.target.value) onChange(fromPicker(e.target.value));
            }}
            className="pointer-events-none absolute bottom-0 left-0 size-px opacity-0"
          />
        </span>
      </div>
      {!empty && (
        <span className={iso ? "text-white" : "text-red-400"}>
          {iso
            ? `${istLabel(iso)} IST${when}`
            : "Type the date as DD-MM-YYYY and the time as HH:MM (24-hour, 21:00 is 9 PM)."}
        </span>
      )}
    </div>
  );
}

/** The window's length, or what is wrong with it. */
function WindowCheck({
  start,
  end,
  now,
}: {
  start: string;
  end: string;
  now: number | null;
}) {
  const p = windowProblem(start, end, now ?? 0);
  if (p.error) return <p className="text-[11px] text-red-400">{p.error}</p>;
  if (p.warn) return <p className="text-[11px] text-[#facc15]">{p.warn}</p>;
  return (
    <p className="text-[11px] text-zinc-400">
      Open for {spanLabel(Date.parse(end) - Date.parse(start))}.
    </p>
  );
}

function WindowCard({
  eventId,
  seats,
  window: w,
  state,
  now,
  disabled,
  confirm,
  run,
}: {
  eventId: string;
  seats: number;
  window: Windows;
  state: "before" | "open" | "closed";
  now: number | null;
  disabled: boolean;
  confirm: Confirm;
  run: Run;
}) {
  const [start, setStart] = useState(() => toIstParts(w.startsAt));
  const [end, setEnd] = useState(() => toIstParts(w.endsAt));
  const [seatCount, setSeatCount] = useState(String(seats));
  const [locks, setLocks] = useState(w.locks);

  const startIso = fromIstParts(start.date, start.time);
  const endIso = fromIstParts(end.date, end.time);
  const seatsOk =
    /^\d+$/.test(seatCount) && +seatCount >= 1 && +seatCount <= 100;
  const lockKey = (ls: number[]) => [...ls].sort(byNumber).join(", ");
  // Any edit, even a half-typed one, shows SAVE and UNDO.
  const dirty =
    !same(start, toIstParts(w.startsAt)) ||
    !same(end, toIstParts(w.endsAt)) ||
    seatCount !== String(seats) ||
    lockKey(locks) !== lockKey(w.locks);
  const problem = startIso && endIso ? windowProblem(startIso, endIso, 0) : {};
  const canSave =
    dirty &&
    !!startIso &&
    !!endIso &&
    seatsOk &&
    locks.length > 0 &&
    !problem.error &&
    !disabled;

  const undo = () => {
    setStart(toIstParts(w.startsAt));
    setEnd(toIstParts(w.endsAt));
    setSeatCount(String(seats));
    setLocks(w.locks);
  };

  const save = async () => {
    if (!startIso || !endIso) return;
    const warn = windowProblem(startIso, endIso, Date.now()).warn;
    const ok = await confirm({
      title: "CHANGE THE REAL WINDOW?",
      message: `Open ${istLabel(startIso)} to ${istLabel(endIso)} IST, ${seatCount} seats, locks ${lockKey(locks)}.${warn ? ` ${warn}` : ""} ${state === "open" ? "The qualifier is live: every team sees this at once." : "Invites already sent still show the old times."}`,
      confirmLabel: "SAVE",
      danger: state === "open" || !!warn,
    });
    if (!ok) return;
    await run("SAVING", async () => {
      await post(
        "/api/admin/qualifier/window",
        {
          eventId,
          startsAt: startIso,
          endsAt: endIso,
          seats: Number(seatCount),
          locks,
        },
        "PUT",
      );
      toast.success("Real window saved");
    });
  };

  return (
    <Card
      title="REAL WINDOW · IST"
      note="When real teams can play. The invite email states it. Time is 24-hour: 21:00 is 9 PM."
    >
      <div className="grid w-full gap-3">
        <DateTimeField
          label="OPENS"
          value={start}
          onChange={setStart}
          now={now}
        />
        <DateTimeField label="CLOSES" value={end} onChange={setEnd} now={now} />
        {startIso && endIso && (
          <WindowCheck start={startIso} end={endIso} now={now} />
        )}
        <div className="flex flex-wrap items-end gap-4 font-mono text-[11px] text-zinc-400">
          <label className="flex flex-col gap-1">
            SEATS
            <input
              inputMode="numeric"
              value={seatCount}
              onChange={(e) =>
                setSeatCount(e.target.value.replace(/\D/g, "").slice(0, 3))
              }
              className={`${field} w-20`}
            />
          </label>
          <fieldset className="flex flex-wrap items-center gap-3">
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
        {!seatsOk && (
          <p className="text-[11px] text-red-400">Seats: 1 to 100.</p>
        )}
        {locks.length === 0 && (
          <p className="text-[11px] text-red-400">Pick at least one lock.</p>
        )}
      </div>
      <button
        type="button"
        onClick={save}
        disabled={!canSave}
        className={realBtn}
      >
        {dirty ? "SAVE REAL WINDOW" : "SAVED"}
      </button>
      {dirty && (
        <button type="button" onClick={undo} className={testBtn}>
          UNDO
        </button>
      )}
    </Card>
  );
}

function TestWindowCard({
  eventId,
  window: w,
  tests,
  now,
  disabled,
  confirm,
  run,
}: {
  eventId: string;
  window: Windows;
  tests: QualifierRow[];
  now: number | null;
  disabled: boolean;
  confirm: Confirm;
  run: Run;
}) {
  const saved = {
    start: w.testStartsAt ? toIstParts(w.testStartsAt) : EMPTY,
    end: w.testEndsAt ? toIstParts(w.testEndsAt) : EMPTY,
  };
  const [start, setStart] = useState(saved.start);
  const [end, setEnd] = useState(saved.end);
  const set = w.testStartsAt != null && w.testEndsAt != null;

  const startIso = fromIstParts(start.date, start.time);
  const endIso = fromIstParts(end.date, end.time);
  const dirty = !same(start, saved.start) || !same(end, saved.end);
  const problem = startIso && endIso ? windowProblem(startIso, endIso, 0) : {};
  const canSave =
    dirty && !!startIso && !!endIso && !problem.error && !disabled;

  // What the saved test window means right now.
  const status = (() => {
    if (!set || !w.testStartsAt || !w.testEndsAt)
      return "NOT SET: test teams can play any time until the real window closes.";
    if (now == null) return "";
    const s = Date.parse(w.testStartsAt);
    const e = Date.parse(w.testEndsAt);
    if (now < s) return `STARTS IN ${spanLabel(s - now).toUpperCase()}.`;
    if (now < e) return `OPEN NOW · closes in ${spanLabel(e - now)}.`;
    return "OVER: test teams can't play until you set a new window or clear it.";
  })();

  const save = async (clear: boolean) => {
    if (!clear && (!startIso || !endIso)) return;
    const ok = await confirm({
      title: clear ? "CLEAR THE TEST WINDOW?" : "SET THE TEST WINDOW?",
      message:
        clear || !startIso || !endIso
          ? "Test teams can then play any time before the real window ends."
          : `Test teams can play only from ${istLabel(startIso)} to ${istLabel(endIso)} IST. Real teams are not affected.`,
      confirmLabel: "SAVE",
      danger: false,
    });
    if (!ok) return;
    await run("SAVING", async () => {
      await post(
        "/api/admin/qualifier/test-window",
        {
          eventId,
          startsAt: clear ? null : startIso,
          endsAt: clear ? null : endIso,
        },
        "PUT",
      );
      if (clear) {
        setStart(EMPTY);
        setEnd(EMPTY);
      }
      toast.success(clear ? "Test window cleared" : "Test window saved");
    });
  };

  return (
    <Card
      title="TEST WINDOW · IST"
      note={
        <>
          <span className="text-white">{status}</span>{" "}
          {tests.length
            ? `Test team${tests.length === 1 ? "" : "s"}: ${tests.map((t) => `${t.name} (${t.size})`).join(", ")}.`
            : "No test team yet: press MAKE TEST on your team below."}{" "}
          Real teams are not affected.
        </>
      }
    >
      <div className="grid w-full gap-3">
        <DateTimeField
          label="OPENS"
          value={start}
          onChange={setStart}
          now={now}
        />
        <DateTimeField label="CLOSES" value={end} onChange={setEnd} now={now} />
        {startIso && endIso && (
          <WindowCheck start={startIso} end={endIso} now={now} />
        )}
      </div>
      <button
        type="button"
        onClick={() => save(false)}
        disabled={!canSave}
        className={testBtn}
      >
        {dirty || !set ? "SAVE TEST WINDOW" : "SAVED"}
      </button>
      {dirty && (
        <button
          type="button"
          onClick={() => {
            setStart(saved.start);
            setEnd(saved.end);
          }}
          className={testBtn}
        >
          UNDO
        </button>
      )}
      {set && !dirty && (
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
