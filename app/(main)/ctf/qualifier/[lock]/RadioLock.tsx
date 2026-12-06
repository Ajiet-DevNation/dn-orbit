"use client";

import { useRef, useState } from "react";

const SPEEDS = [0.5, 0.75, 1];

/** Lock 3: the team's broadcast, a speed control and a Morse chart. The
 *  chart comes from the page, so the WAV code stays off the browser. */
export function RadioLock({ chart }: { chart: [string, string][] }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [speed, setSpeed] = useState(1);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 border-2 border-white/10 bg-black p-4">
        <span className="retro text-[9px] tracking-widest text-[#4ade80]">
          CH 09 · RECEIVING
        </span>
        {/* biome-ignore lint/a11y/useMediaCaption: the beeps are the puzzle */}
        <audio
          ref={audio}
          controls
          preload="none"
          src="/api/ctf/qualifier/radio"
          className="w-full"
          onPlay={() => {
            if (audio.current) audio.current.playbackRate = speed;
          }}
        />
        <div className="flex flex-wrap items-center gap-2">
          <span className="retro text-[9px] text-muted-foreground">SPEED</span>
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={speed === s}
              onClick={() => {
                setSpeed(s);
                if (audio.current) audio.current.playbackRate = s;
              }}
              className={`retro border-2 px-3 py-2 text-[9px] transition-colors hover:border-brand ${speed === s ? "border-brand text-brand-light" : "border-white/15 text-white/70"}`}
            >
              {s}×
            </button>
          ))}
          <a
            href="/api/ctf/qualifier/radio"
            download="channel-9.wav"
            className="retro ml-auto text-[9px] text-brand-light underline underline-offset-4"
          >
            DOWNLOAD .WAV
          </a>
        </div>
      </div>
      <details open className="border-2 border-white/10 p-4">
        <summary className="retro cursor-pointer text-[9px] text-muted-foreground">
          MORSE CHART · . SHORT BEEP · - LONG BEEP
        </summary>
        <dl className="mt-4 grid grid-cols-3 gap-x-4 gap-y-1 font-mono text-xs text-white/80 sm:grid-cols-4 xl:grid-cols-6">
          {chart.map(([ch, code]) => (
            <div key={ch} className="flex gap-2">
              <dt className="text-brand-light">{ch}</dt>
              <dd>{code}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
