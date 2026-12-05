import { MORSE_CHART } from "@/lib/qualifier-morse";

/** Lock 3: the team's broadcast and a Morse chart for beginners. */
export function RadioLock() {
  return (
    <div className="flex flex-col gap-4">
      {/* biome-ignore lint/a11y/useMediaCaption: the beeps are the puzzle */}
      <audio
        controls
        preload="none"
        src="/api/ctf/qualifier/radio"
        className="w-full"
      />
      <a
        href="/api/ctf/qualifier/radio"
        download="channel-9.wav"
        className="retro w-fit text-[9px] text-brand-light underline underline-offset-4"
      >
        DOWNLOAD THE RECORDING
      </a>
      <details className="border-2 border-white/10 p-4">
        <summary className="retro cursor-pointer text-[9px] text-muted-foreground">
          MORSE CHART
        </summary>
        <dl className="mt-4 grid grid-cols-3 gap-x-4 gap-y-1 font-mono text-xs text-white/80 sm:grid-cols-6">
          {MORSE_CHART.map(([ch, code]) => (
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
