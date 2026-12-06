"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/8bit-button";
import { toast } from "@/components/ui/8bit-toast";
import { CLAMPS, COLOURS, MAX_GUESSES } from "@/lib/qualifier-docking";
import { submitAnswer } from "../FlagForm";

// Same order as COLOURS. Full class names, so Tailwind sees them.
const SWATCH = [
  "bg-[#f87171]",
  "bg-[#fb923c]",
  "bg-[#facc15]",
  "bg-[#4ade80]",
  "bg-[#60a5fa]",
  "bg-[#a78bfa]",
];

type Row = { guess: number[]; locked: number; loose: number };

const EMPTY: (number | null)[] = Array(CLAMPS).fill(null);
type Status = "idle" | "starting" | "playing" | "checking" | "won" | "out";

const post = async (body: object) => {
  const res = await fetch("/api/ctf/qualifier/docking", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { res, data: await res.json().catch(() => ({})) };
};

/** A sample row before the first run, so the clues mean something. */
function Example() {
  return (
    <div className="flex w-full flex-col gap-3 border-2 border-dashed border-white/10 p-4">
      <span className="retro text-[9px] tracking-widest text-muted-foreground">
        HOW A CLUE READS
      </span>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex gap-1">
          {[0, 1, 2, 3].map((id) => (
            <Chip key={id} id={id} size="size-7" />
          ))}
        </span>
        <Pegs locked={1} loose={2} />
        <span className="retro text-[9px] text-white/80">
          <span className="text-[#4ade80]">1 LOCKED</span> ·{" "}
          <span className="text-[#facc15]">2 LOOSE</span>
        </span>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        3 of these colours are in the code: one is on the right clamp, two are
        on the wrong ones. VAULT never says which, so that part is up to you.
        The fourth colour is not in the code at all.
      </p>
    </div>
  );
}

function Pegs({ locked, loose }: { locked: number; loose: number }) {
  return (
    <span className="flex gap-1" aria-hidden>
      {Array.from({ length: CLAMPS }, (_, k) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed peg slots
          key={k}
          className={`size-3 border-2 ${k < locked ? "border-[#4ade80] bg-[#4ade80]" : k < locked + loose ? "border-[#facc15]" : "border-white/10"}`}
        />
      ))}
    </span>
  );
}

function Chip({ id, size = "size-10" }: { id: number; size?: string }) {
  return (
    <span
      title={COLOURS[id].name}
      className={`${size} ${SWATCH[id]} retro flex items-center justify-center border-2 border-black/40 text-[10px] text-black`}
    >
      {COLOURS[id].key}
    </span>
  );
}

/** Lock 2: crack the 4-colour clamp code. The server scores each guess; a
 *  win returns the flag, which is submitted straight away. */
export function DockingCodes() {
  const router = useRouter();
  const [status, setStatus] = useState<Status>("idle");
  const [token, setToken] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  // One entry per clamp; null is an empty clamp.
  const [slots, setSlots] = useState<(number | null)[]>(EMPTY);
  const guess = slots.filter((c): c is number => c != null);
  const [left, setLeft] = useState(MAX_GUESSES);
  const [message, setMessage] = useState<string | null>(null);
  const [reveal, setReveal] = useState<number[] | null>(null);

  const start = async () => {
    setStatus("starting");
    setMessage(null);
    try {
      const { res, data } = await post({ action: "start" });
      if (!res.ok || typeof data.token !== "string") {
        setStatus("idle");
        setMessage(data.error ?? "Couldn't start. Try again.");
        return;
      }
      setToken(data.token);
      setRows([]);
      setSlots(EMPTY);
      setReveal(null);
      setLeft(data.guesses ?? MAX_GUESSES);
      setStatus("playing");
    } catch {
      setStatus("idle");
      setMessage("Network error · try again");
    }
  };

  const add = useCallback(
    (id: number) =>
      setSlots((s) => {
        const at = s.indexOf(null);
        return at < 0 || s.includes(id)
          ? s
          : s.map((c, i) => (i === at ? id : c));
      }),
    [],
  );
  const clear = (at: number) =>
    setSlots((s) => s.map((c, i) => (i === at ? null : c)));
  const back = useCallback(
    () =>
      setSlots((s) => {
        const at = s.findLastIndex((c) => c != null);
        return at < 0 ? s : s.map((c, i) => (i === at ? null : c));
      }),
    [],
  );

  const submit = useCallback(async () => {
    if (status !== "playing" || !token || guess.length !== CLAMPS) return;
    setStatus("checking");
    try {
      const { res, data } = await post({ action: "guess", token, guess });
      if (!res.ok) {
        // Expired or used up: this run is over.
        setStatus(res.status === 409 ? "out" : "playing");
        setMessage(data.error ?? "Couldn't check that. Try again.");
        return;
      }
      setRows((r) => [...r, { guess, locked: data.locked, loose: data.loose }]);
      setSlots(EMPTY);
      setLeft(data.left);
      if (data.flag) {
        setStatus("won");
        setMessage(`CLAMPS LOCKED. FLAG: ${data.flag}`);
        const err = await submitAnswer(2, data.flag);
        if (err) toast.error(err);
        else {
          toast.success("Lock disengaged!");
          router.refresh();
        }
      } else if (data.left === 0) {
        setStatus("out");
        setReveal(Array.isArray(data.code) ? data.code : null);
        setMessage("VAULT: OUT OF GUESSES. IT HAS ALREADY CHANGED THE CODE.");
      } else setStatus("playing");
    } catch {
      setStatus("playing");
      setMessage("Network error · try again");
    }
  }, [status, token, guess, router]);

  // Keys: R O Y G B V (or 1–6) place a colour, Backspace takes one back,
  // Enter locks the guess in. Never while typing in a text box.
  useEffect(() => {
    if (status !== "playing") return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target;
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (el instanceof Element &&
          el.closest("input, textarea, select, [contenteditable]")) ||
        // Enter on a focused button is that button's own click.
        (e.key === "Enter" && el instanceof HTMLButtonElement)
      )
        return;
      const k = e.key.toUpperCase();
      const id = COLOURS.findIndex(
        (c, i) => c.key === k || String(i + 1) === k,
      );
      if (id >= 0) add(id);
      else if (e.key === "Backspace") back();
      else if (e.key === "Enter") void submit();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [status, add, submit, back]);

  const playing = status === "playing" || status === "checking";

  return (
    <div className="flex flex-col gap-5">
      {!playing && status !== "won" && (
        <div className="flex flex-col items-start gap-4">
          {rows.length === 0 && !reveal && <Example />}
          {reveal && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="retro text-[9px] text-muted-foreground">
                THE CODE WAS
              </span>
              {reveal.map((id) => (
                <Chip key={id} id={id} size="size-7" />
              ))}
            </div>
          )}
          <Button
            type="button"
            onClick={start}
            disabled={status === "starting"}
            className="text-[10px] !bg-brand hover:!bg-brand-light !text-black"
          >
            {status === "starting"
              ? "POWERING CLAMPS…"
              : rows.length
                ? "NEW RUN"
                : "START A RUN"}
          </Button>
        </div>
      )}

      {playing && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="retro text-[9px] tracking-widest text-muted-foreground">
              GUESS {rows.length + 1} OF {MAX_GUESSES}
            </span>
            <span className="retro text-[9px] text-brand-light">
              {left} LEFT
            </span>
          </div>
          <div className="flex gap-2">
            {Array.from({ length: CLAMPS }, (_, i) => {
              const id = slots[i];
              return (
                <button
                  // biome-ignore lint/suspicious/noArrayIndexKey: fixed clamp slots
                  key={i}
                  type="button"
                  disabled={id == null || status !== "playing"}
                  onClick={() => clear(i)}
                  aria-label={
                    id == null
                      ? `Clamp ${i + 1}: empty`
                      : `Clamp ${i + 1}: ${COLOURS[id].name}. Click to clear.`
                  }
                  className={`retro flex size-12 items-center justify-center border-2 text-[11px] sm:size-14 ${id == null ? "border-dashed border-white/20 text-white/30" : `${SWATCH[id]} border-black/40 text-black`}`}
                >
                  {id == null ? i + 1 : COLOURS[id].key}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {COLOURS.map((c, id) => (
              <button
                key={c.key}
                type="button"
                onClick={() => add(id)}
                disabled={
                  status !== "playing" ||
                  guess.includes(id) ||
                  guess.length >= CLAMPS
                }
                className={`${SWATCH[id]} retro flex h-11 items-center justify-center gap-1 border-2 border-black/40 text-[8px] text-black transition-opacity disabled:opacity-30`}
              >
                <span className="text-[11px]">{c.key}</span> {c.name}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              onClick={() => void submit()}
              disabled={status !== "playing" || guess.length !== CLAMPS}
              className="text-[10px] !bg-brand hover:!bg-brand-light !text-black"
            >
              {status === "checking" ? "CHECKING…" : "LOCK IN GUESS"}
            </Button>
            <button
              type="button"
              onClick={() => setSlots(EMPTY)}
              disabled={guess.length === 0 || status !== "playing"}
              className="retro text-[9px] text-muted-foreground underline underline-offset-4 hover:text-white disabled:opacity-40"
            >
              CLEAR
            </button>
          </div>
          <p className="hidden text-xs text-muted-foreground sm:block">
            Keys: R O Y G B V (or 1–6) place a colour, Backspace takes one back,
            Enter locks the guess in.
          </p>
        </div>
      )}

      {rows.length > 0 && (
        <ol className="flex flex-col gap-2 border-t-2 border-white/10 pt-4">
          {rows.map((r, i) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: an append-only log
              key={i}
              className="flex flex-wrap items-center gap-x-4 gap-y-2"
            >
              <span className="retro w-5 text-[9px] text-muted-foreground">
                {i + 1}
              </span>
              <span className="flex gap-1">
                {r.guess.map((id) => (
                  <Chip key={id} id={id} size="size-7" />
                ))}
              </span>
              <Pegs locked={r.locked} loose={r.loose} />
              <span className="retro text-[9px] text-white/80">
                <span className="text-[#4ade80]">{r.locked} LOCKED</span> ·{" "}
                <span className="text-[#facc15]">{r.loose} LOOSE</span>
              </span>
            </li>
          ))}
        </ol>
      )}

      <p role="status" className="retro min-h-4 text-[10px] text-white">
        {message}
      </p>
    </div>
  );
}
