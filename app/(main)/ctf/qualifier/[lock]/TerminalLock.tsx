"use client";

import { useEffect, useRef, useState } from "react";

type Line = { kind: "in" | "out"; text: string };

const BANNER = 'VAULT OS 1.9 · PERIMETER CONSOLE\nTYPE "help" FOR COMMANDS.';

/** Lock 5: a terminal whose every command runs on the server. */
export function TerminalLock() {
  const [lines, setLines] = useState<Line[]>([{ kind: "out", text: BANNER }]);
  const [cwd, setCwd] = useState("~");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [at, setAt] = useState(-1);
  const end = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on each new line
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [lines]);

  const prompt = `guest@vault:${cwd}$`;

  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const line = input;
    setInput("");
    setAt(-1);
    if (line.trim()) setHistory((h) => [line, ...h].slice(0, 50));
    setLines((l) => [...l, { kind: "in", text: `${prompt} ${line}` }]);
    if (!line.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/ctf/qualifier/terminal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cwd, line }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLines((l) => [
          ...l,
          { kind: "out", text: data.error ?? "CONNECTION LOST. TRY AGAIN." },
        ]);
        return;
      }
      setCwd(data.cwd);
      if (data.clear) setLines([]);
      else if (data.output)
        setLines((l) => [...l, { kind: "out", text: data.output }]);
    } catch {
      setLines((l) => [
        ...l,
        { kind: "out", text: "CONNECTION LOST. TRY AGAIN." },
      ]);
    } finally {
      setBusy(false);
      field.current?.focus();
    }
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const next =
      e.key === "ArrowUp"
        ? Math.min(at + 1, history.length - 1)
        : Math.max(at - 1, -1);
    setAt(next);
    setInput(next === -1 ? "" : history[next]);
  };

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: clicking focuses the input, which handles the keys
    // biome-ignore lint/a11y/noStaticElementInteractions: same: a convenience on top of the real input
    <div
      onClick={() => field.current?.focus()}
      className="flex h-[26rem] flex-col overflow-y-auto border-2 border-white/10 bg-black p-4 font-mono text-xs leading-relaxed text-[#4ade80]"
    >
      {lines.map((l, i) => (
        <pre
          // biome-ignore lint/suspicious/noArrayIndexKey: an append-only log
          key={i}
          className={`whitespace-pre-wrap break-words ${l.kind === "in" ? "text-white" : ""}`}
        >
          {l.text}
        </pre>
      ))}
      <form onSubmit={run} className="flex items-center gap-2">
        <label htmlFor="vault-input" className="shrink-0 text-white">
          {prompt}
        </label>
        <input
          id="vault-input"
          ref={field}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKey}
          maxLength={200}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          className="min-w-0 flex-1 bg-transparent text-white caret-[#4ade80] outline-none"
        />
      </form>
      <div ref={end} />
    </div>
  );
}
