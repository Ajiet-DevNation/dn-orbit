"use client";

import { useState } from "react";
import { Button } from "@/components/ui/8bit-button";
import { Input } from "@/components/ui/8bit-input";

/** "We don't know this device": email yourself a play link. */
export function PlayLinkForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/ctf/qualifier/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      setNote(data.message ?? data.error ?? "Something went wrong. Try again.");
    } catch {
      setNote("Network error · try again");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={send} className="flex flex-col gap-3">
      <label
        htmlFor="play-email"
        className="text-xs leading-relaxed text-muted-foreground"
      >
        Registered on another device? Enter the email you registered with and
        we&apos;ll send a link that lets you play here.
      </label>
      <Input
        id="play-email"
        type="email"
        required
        value={email}
        autoComplete="email"
        placeholder="you@example.com"
        onChange={(e) => setEmail(e.target.value)}
      />
      <Button
        type="submit"
        disabled={busy || !email}
        className="self-start text-[10px] !bg-brand hover:!bg-brand-light !text-black"
      >
        {busy ? "SENDING…" : "EMAIL ME A PLAY LINK"}
      </Button>
      {note && (
        <p role="status" className="text-xs leading-relaxed text-brand-light">
          {note}
        </p>
      )}
    </form>
  );
}
