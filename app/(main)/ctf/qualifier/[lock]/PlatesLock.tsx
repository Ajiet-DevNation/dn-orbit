"use client";

import { useEffect, useState } from "react";

type Mode = "a" | "b" | "blink" | "fade";

const BTN =
  "retro border-2 px-3 py-2 text-[9px] transition-colors hover:border-brand";

/** Lock 4: the team's two plates, a blink comparator and a fade slider, with
 *  the lettered grid drawn on top. */
export function PlatesLock({
  letters,
  cols,
}: {
  /** Corner letter of each cell, row by row. */
  letters: string[];
  cols: number;
}) {
  const [mode, setMode] = useState<Mode>("blink");
  const [showB, setShowB] = useState(false);
  const [fade, setFade] = useState(50);
  const [grid, setGrid] = useState(true);

  useEffect(() => {
    if (mode !== "blink") return;
    const id = setInterval(() => setShowB((v) => !v), 500);
    return () => clearInterval(id);
  }, [mode]);

  const bOpacity =
    mode === "a"
      ? 0
      : mode === "b"
        ? 1
        : mode === "blink"
          ? showB
            ? 1
            : 0
          : fade / 100;
  const rows = letters.length / cols;

  return (
    <div className="flex flex-col gap-4">
      <div className="relative w-full overflow-hidden border-2 border-white/10 bg-black [aspect-ratio:3/2]">
        {/* biome-ignore lint/performance/noImgElement: generated per team, not optimizable */}
        <img
          src="/api/ctf/qualifier/plates/a.png"
          alt="Star plate A"
          className="absolute inset-0 size-full select-none"
          draggable={false}
        />
        {/* biome-ignore lint/performance/noImgElement: generated per team, not optimizable */}
        <img
          src="/api/ctf/qualifier/plates/b.png"
          alt="Star plate B"
          style={{ opacity: bOpacity }}
          className="absolute inset-0 size-full select-none"
          draggable={false}
        />
        {grid && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 grid"
            style={{
              gridTemplateColumns: `repeat(${cols}, 1fr)`,
              gridTemplateRows: `repeat(${rows}, 1fr)`,
            }}
          >
            {letters.map((l, i) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed grid cells
                key={i}
                className="border border-[#a78bfa]/20 p-1 font-mono text-[10px] leading-none text-[#a78bfa]/70"
              >
                {l}
              </div>
            ))}
          </div>
        )}
        <span className="retro absolute right-2 bottom-2 bg-black/70 px-2 py-1 text-[9px] text-white">
          {mode === "blink"
            ? showB
              ? "PLATE B"
              : "PLATE A"
            : mode === "fade"
              ? "FADE"
              : `PLATE ${mode.toUpperCase()}`}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {(["blink", "a", "b", "fade"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
            className={`${BTN} ${mode === m ? "border-brand text-brand-light" : "border-white/15 text-white/70"}`}
          >
            {m === "blink"
              ? "BLINK"
              : m === "fade"
                ? "FADE"
                : `PLATE ${m.toUpperCase()}`}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={grid}
          onClick={() => setGrid((g) => !g)}
          className={`${BTN} border-white/15 text-white/70`}
        >
          {grid ? "HIDE GRID" : "SHOW GRID"}
        </button>
      </div>
      {mode === "fade" && (
        <label className="flex items-center gap-3 text-xs text-muted-foreground">
          A
          <input
            type="range"
            min={0}
            max={100}
            value={fade}
            onChange={(e) => setFade(Number(e.target.value))}
            className="flex-1 accent-[#a78bfa]"
          />
          B
        </label>
      )}
    </div>
  );
}
