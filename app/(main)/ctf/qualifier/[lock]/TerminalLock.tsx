"use client";

import { memo, useEffect, useRef, useState } from "react";
import { HELP, TERMINAL_COMMANDS } from "@/lib/qualifier-terminal";

type Line = { kind: "in" | "out"; text: string };

const BANNER =
  'VAULT OS 1.9 · PERIMETER CONSOLE\nTYPE "help" OR PICK A COMMAND BELOW.';
const LOST = "CONNECTION LOST. TRY AGAIN.";
// Old lines drop off the top, like a real scrollback.
const MAX_LINES = 400;
const append = (l: Line[], line: Line) => [...l, line].slice(-MAX_LINES);

type Reply = { output: string; cwd: string };
// The team's filesystem never changes, so the same line in the same folder
// always prints the same thing: replay it without the trip to the server.
// unlock is the exception: it counts tries and can print the flag.
const cacheable = (line: string) => !/^\s*unlock\b/i.test(line);

async function run(cwd: string, line: string) {
  const res = await fetch("/api/ctf/qualifier/terminal", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cwd, line }),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

/** Lock 5: a terminal whose commands run on the server, with the command
 *  list beside it. */
export function TerminalLock() {
  const [lines, setLines] = useState<Line[]>([{ kind: "out", text: BANNER }]);
  const [cwd, setCwd] = useState("~");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [at, setAt] = useState(-1);
  const screen = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const seen = useRef(new Map<string, Reply>());

  // Wakes the server while the player reads the screen, so the first real
  // command doesn't pay for a cold start. help is answered from the cache.
  useEffect(() => {
    run("~", "help")
      .then(({ ok, data }) => {
        if (ok) seen.current.set("~\nhelp", data);
      })
      .catch(() => {});
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on each new line
  useEffect(() => {
    const el = screen.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  const prompt = `guest@vault:${cwd}$`;
  const say = (text: string) =>
    setLines((l) => append(l, { kind: "out", text }));

  const exec = async (line: string) => {
    if (busy) return;
    setInput("");
    setAt(-1);
    if (line.trim()) setHistory((h) => [line, ...h].slice(0, 50));
    setLines((l) => append(l, { kind: "in", text: `${prompt} ${line}` }));
    if (!line.trim()) return;
    // Nothing secret in a clear: skip the round trip.
    if (line.trim() === "clear") {
      setLines([]);
      return;
    }
    const key = `${cwd}\n${line.trim()}`;
    const hit = cacheable(line) && seen.current.get(key);
    if (hit) {
      setCwd(hit.cwd);
      if (hit.output) say(hit.output);
      return;
    }
    setBusy(true);
    try {
      const { ok, data } = await run(cwd, line);
      if (!ok) {
        say(data.error ?? LOST);
        return;
      }
      setCwd(data.cwd);
      if (data.clear) setLines([]);
      else if (data.output) say(data.output);
      if (cacheable(line) && !data.clear)
        seen.current.set(key, { output: data.output, cwd: data.cwd });
    } catch {
      say(LOST);
    } finally {
      setBusy(false);
      field.current?.focus({ preventScroll: true });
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

  // A command with an argument waits in the prompt; one without runs.
  const pick = (fill: string) => {
    if (fill.endsWith(" ")) {
      setInput(fill);
      field.current?.focus({ preventScroll: true });
    } else void exec(fill);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: clicking focuses the input, which handles the keys */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: same: a convenience on top of the real input */}
      <div
        ref={screen}
        onClick={() => field.current?.focus({ preventScroll: true })}
        className="flex h-[24rem] flex-col overflow-y-auto border-2 border-white/10 bg-black p-4 font-mono text-xs leading-relaxed text-[#4ade80] sm:h-[28rem]"
      >
        <Log lines={lines} />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void exec(input);
          }}
          className="flex items-center gap-2"
        >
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
            className="min-w-0 flex-1 bg-transparent text-base text-white caret-[#4ade80] outline-none sm:text-xs"
          />
          {busy && (
            <span className="shrink-0 text-white/40" aria-live="polite">
              …
            </span>
          )}
        </form>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="retro text-[9px] tracking-widest text-muted-foreground">
            COMMANDS
          </span>
          <span className="text-[11px] text-muted-foreground">
            <span className="pointer-coarse:hidden">
              Click to use · ↑ ↓ for history
            </span>
            <span className="hidden pointer-coarse:inline">Tap to use</span>
          </span>
        </div>
        <ul className="grid gap-2 sm:grid-cols-2">
          {TERMINAL_COMMANDS.map((c) => (
            <li key={c.usage}>
              <button
                type="button"
                onClick={() => pick(c.fill)}
                disabled={busy}
                className="flex w-full flex-col items-start gap-1 border-2 border-white/10 px-3 py-2 text-left transition-colors hover:border-brand disabled:opacity-50"
              >
                <code className="font-mono text-xs text-[#4ade80]">
                  {c.usage}
                </code>
                <span className="text-[11px] leading-snug text-muted-foreground">
                  {c.does.charAt(0) + c.does.slice(1).toLowerCase()}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// The scrollback, redrawn only when a line lands: typing in the prompt
// would otherwise re-render every line on each key.
const Log = memo(function Log({ lines }: { lines: Line[] }) {
  return (
    <div role="log" aria-live="polite">
      {lines.map((l, i) =>
        l.text === HELP ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: an append-only log
          <HelpText key={i} />
        ) : (
          <pre
            // biome-ignore lint/suspicious/noArrayIndexKey: an append-only log
            key={i}
            className={`whitespace-pre-wrap break-words ${l.kind === "in" ? "text-white" : ""}`}
          >
            {l.text}
          </pre>
        ),
      )}
    </div>
  );
});

// `help` prints two space-padded columns, which wrap into each other on a
// phone. Same words, laid out: stacked there, two columns from sm up.
function HelpText() {
  return (
    <div>
      COMMANDS:
      <dl className="pl-[2ch]">
        {TERMINAL_COMMANDS.map((c) => (
          <div
            key={c.usage}
            className="max-sm:mt-1.5 sm:grid sm:grid-cols-[20ch_1fr]"
          >
            <dt className="max-sm:text-white">{c.usage}</dt>
            <dd className="max-sm:pl-[2ch]">{c.does}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
