"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

function parts(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d > 0 ? `${d}D ` : ""}${pad(h)}:${pad(m)}:${pad(s % 60)}`;
}

// Past zero, refresh every few seconds until the server agrees: a device
// clock that runs fast would otherwise sit at 00:00:00.
const RETRY_MS = 3000;
const MAX_RETRIES = 20;

/** Ticks down to `to`; at zero the page reloads to its next state. */
export function Countdown({ to, label }: { to: string; label: string }) {
  const router = useRouter();
  const end = new Date(to).getTime();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    let tries = 0;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      // First refresh a beat after zero, so the server agrees.
      if (t >= end + 1500 + tries * RETRY_MS) {
        tries++;
        router.refresh();
        if (tries >= MAX_RETRIES) clearInterval(id);
      }
    }, 1000);
    return () => clearInterval(id);
  }, [end, router]);
  return (
    <span className="retro text-[10px] tracking-widest text-brand-light">
      {label} {now == null ? "··:··:··" : parts(end - now)}
    </span>
  );
}
