"use client";

import { useCallback, useEffect, useState } from "react";

const PLAY_MS = 800;
const frame = (t: number) => `/api/ctf/qualifier/orrery/${t}`;

const BTN =
  "retro whitespace-nowrap border-2 border-white/15 px-3 py-2 text-[9px] max-sm:min-h-11 max-sm:px-0 text-white/80 transition-colors hover:border-brand disabled:opacity-40";

/** Lock 4: the orrery, one server-drawn frame per tick, with step and play
 *  controls. Keys: ← → step one tick, Shift for ten. */
export function OrreryLock({
  maxTick,
  moons,
}: {
  maxTick: number;
  /** Moon colours, inner ring first. */
  moons: readonly string[];
}) {
  const [tick, setTick] = useState(0);
  const [playing, setPlaying] = useState(false);
  const go = useCallback(
    (t: number) => setTick(Math.min(maxTick, Math.max(0, t))),
    [maxTick],
  );

  useEffect(() => {
    if (!playing) return;
    if (tick >= maxTick) {
      setPlaying(false);
      return;
    }
    const id = setTimeout(() => setTick((t) => t + 1), PLAY_MS);
    return () => clearTimeout(id);
  }, [playing, tick, maxTick]);

  // Fetch the next frame early, so stepping forward doesn't flash.
  useEffect(() => {
    if (tick < maxTick) new Image().src = frame(tick + 1);
  }, [tick, maxTick]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target;
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (el instanceof Element &&
          el.closest("input, textarea, select, [contenteditable]"))
      )
        return;
      const step = e.shiftKey ? 10 : 1;
      if (e.key === "ArrowRight") go(tick + step);
      else if (e.key === "ArrowLeft") go(tick - step);
      else return;
      e.preventDefault();
      setPlaying(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tick, go]);

  const step = (d: number) => {
    setPlaying(false);
    go(tick + d);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Labels sit outside the frame so they never cover a moon. */}
      <div className="mx-auto flex w-full max-w-[480px] flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="retro text-[9px] text-brand-light">
            ↑ LAUNCH LINE
          </span>
          <span className="retro text-[11px] text-white tabular-nums">
            TICK {String(tick).padStart(2, "0")} / {maxTick}
          </span>
        </div>
        <div className="relative aspect-square w-full border-2 border-white/10 bg-[#060710]">
          {/* biome-ignore lint/performance/noImgElement: drawn per team and tick on the server */}
          <img
            src={frame(tick)}
            alt={`VAULT's orrery at tick ${tick}`}
            className="absolute inset-0 size-full select-none"
            draggable={false}
          />
        </div>
      </div>

      {/* Phones: PLAY across the top, the five steps in one row below it. */}
      <div className="grid grid-cols-5 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-center">
        <button
          type="button"
          className={BTN}
          onClick={() => step(-tick)}
          disabled={tick === 0}
        >
          |◀ 0
        </button>
        <button
          type="button"
          className={BTN}
          onClick={() => step(-10)}
          disabled={tick === 0}
        >
          −10
        </button>
        <button
          type="button"
          className={BTN}
          onClick={() => step(-1)}
          disabled={tick === 0}
        >
          −1
        </button>
        <button
          type="button"
          aria-pressed={playing}
          onClick={() => setPlaying((p) => !p)}
          disabled={tick >= maxTick}
          className={`${BTN} order-first col-span-5 border-brand sm:order-none sm:min-w-20 text-brand-light`}
        >
          {playing ? "PAUSE" : "▶ PLAY"}
        </button>
        <button
          type="button"
          className={BTN}
          onClick={() => step(1)}
          disabled={tick >= maxTick}
        >
          +1
        </button>
        <button
          type="button"
          className={BTN}
          onClick={() => step(10)}
          disabled={tick >= maxTick}
        >
          +10
        </button>
      </div>

      <label className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="retro text-[9px]">TICK</span>
        <input
          type="range"
          min={0}
          max={maxTick}
          value={tick}
          onChange={(e) => {
            setPlaying(false);
            go(Number(e.target.value));
          }}
          className="flex-1 accent-[#a78bfa]"
        />
      </label>

      <p className="text-xs leading-relaxed text-muted-foreground">
        Moons from the inside out: {moons.join(", ").toLowerCase()}. The orrery
        only shows ticks 0 to {maxTick}, so keep notes.
        <span className="hidden sm:inline">
          {" "}
          Keys: ← → step one tick, with Shift ten.
        </span>
      </p>
    </div>
  );
}
