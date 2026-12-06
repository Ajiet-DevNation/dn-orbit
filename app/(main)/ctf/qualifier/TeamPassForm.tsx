"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/8bit-button";
import { Input } from "@/components/ui/8bit-input";

/** The team password from the invite email, once per device. */
export function TeamPassForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/ctf/qualifier/pass", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        router.refresh();
        return;
      }
      const data = await res.json().catch(() => ({}));
      setNote(data.error ?? "Something went wrong. Try again.");
    } catch {
      setNote("Network error · try again");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={send} className="flex flex-col gap-3">
      <label
        htmlFor="team-pass"
        className="text-xs leading-relaxed text-muted-foreground"
      >
        Your team password is in the invite email, for example K7QF-X3TM-9WRA.
        Each device asks for it once. Lost it? A teammate has the same one, or
        ask the DevNation team.
      </label>
      <Input
        id="team-pass"
        required
        value={password}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={64}
        placeholder="XXXX-XXXX-XXXX"
        onChange={(e) => setPassword(e.target.value)}
        className="uppercase tracking-widest"
      />
      <Button
        type="submit"
        disabled={busy || !password.trim()}
        className="self-start text-[10px] !bg-brand hover:!bg-brand-light !text-black"
      >
        {busy ? "CHECKING…" : "UNLOCK"}
      </Button>
      {note && (
        <p role="alert" className="text-xs leading-relaxed text-red-300">
          {note}
        </p>
      )}
    </form>
  );
}
