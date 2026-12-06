"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/8bit-button";
import { Input } from "@/components/ui/8bit-input";
import { toast } from "@/components/ui/8bit-toast";
import { useConfirm } from "@/components/ui/PixelConfirm";
import { PixelCheck } from "@/components/ui/PixelIcons";

/** POSTs an answer; the error text when VAULT says no, else null. */
export async function submitAnswer(
  lock: number,
  answer: string,
): Promise<string | null> {
  try {
    const res = await fetch("/api/ctf/qualifier/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lock, answer }),
    });
    if (res.ok) return null;
    const data = await res.json().catch(() => ({}));
    return data.error ?? "Couldn't check that. Try again.";
  } catch {
    return "Network error · try again";
  }
}

/** The answer box and the hint button under every lock. */
export function FlagForm({
  lock,
  kind,
  format,
  hintCost,
  captured,
  hint: takenHint,
}: {
  lock: number;
  kind: "flag" | "word" | "number";
  /** What to type, e.g. "6-LETTER WORD". */
  format: string;
  hintCost: number;
  captured: boolean;
  /** The hint text when the team already took it. */
  hint: string | null;
}) {
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState(takenHint);

  if (captured)
    return (
      <div className="flex items-center gap-3 border-2 border-brand/50 bg-brand/[0.06] p-5">
        <PixelCheck className="text-2xl text-brand-light" />
        <span className="retro text-[11px] text-white">
          LOCK DISENGAGED · CAPTURED BY YOUR TEAM
        </span>
      </div>
    );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!answer.trim()) return;
    setBusy(true);
    const err = await submitAnswer(lock, answer);
    setBusy(false);
    if (err) {
      setError(err);
      return;
    }
    toast.success("Lock disengaged!");
    router.refresh();
  };

  const takeHint = async () => {
    const ok = await confirm({
      title: "TAKE THE HINT?",
      message: `It costs your team ${hintCost} points, even if you don't capture this lock. Teammates see it too.`,
      confirmLabel: `TAKE HINT (−${hintCost})`,
      danger: false,
    });
    if (!ok) return;
    try {
      const res = await fetch("/api/ctf/qualifier/hint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lock }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setHint(data.hint);
      else toast.error(data.error ?? "Couldn't get the hint");
    } catch {
      toast.error("Network error · try again");
    }
  };

  return (
    <div className="flex flex-col gap-4 border-2 border-white/10 bg-[#0a0a0a] p-5">
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <label
          htmlFor="lock-answer"
          className="retro text-[9px] tracking-widest text-muted-foreground"
        >
          YOUR ANSWER · {format}
        </label>
        <Input
          id="lock-answer"
          value={answer}
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          placeholder={kind === "flag" ? "DN{...}" : "Type the answer"}
          inputMode={kind === "number" ? "numeric" : undefined}
          aria-invalid={!!error}
          onChange={(e) => {
            setAnswer(e.target.value);
            setError(null);
          }}
          className="font-mono uppercase tracking-wider"
        />
        {error && (
          <p role="alert" className="font-mono text-xs text-[#f87171]">
            {error}
          </p>
        )}
        <Button
          type="submit"
          disabled={busy || !answer.trim()}
          className="self-start text-[10px] !bg-brand hover:!bg-brand-light !text-black"
        >
          {busy ? "CHECKING…" : "SUBMIT"}
        </Button>
      </form>
      <div className="border-t-2 border-white/10 pt-4">
        {hint ? (
          <p className="text-xs leading-relaxed text-[#facc15]">HINT: {hint}</p>
        ) : (
          <button
            type="button"
            onClick={takeHint}
            className="retro text-[9px] text-muted-foreground underline decoration-white/20 underline-offset-4 hover:text-white"
          >
            STUCK? TAKE THE HINT (−{hintCost} PTS)
          </button>
        )}
      </div>
      {dialog}
    </div>
  );
}
