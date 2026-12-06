// Lock 3, Static on Channel 9: a per-team message in Morse, served as a WAV so
// the text never reaches the page. VAULT's key is wired backwards: every dot
// goes out as a dash and every dash as a dot, so a plain decoder reads
// nonsense until the player works that out from the known VVV opening. The server picks the message
// (lib/qualifier.ts); this file turns text into tones.

const MORSE: Record<string, string> = {
  A: ".-",
  B: "-...",
  C: "-.-.",
  D: "-..",
  E: ".",
  F: "..-.",
  G: "--.",
  H: "....",
  I: "..",
  J: ".---",
  K: "-.-",
  L: ".-..",
  M: "--",
  N: "-.",
  O: "---",
  P: ".--.",
  Q: "--.-",
  R: ".-.",
  S: "...",
  T: "-",
  U: "..-",
  V: "...-",
  W: ".--",
  X: "-..-",
  Y: "-.--",
  Z: "--..",
  "0": "-----",
  "1": ".----",
  "2": "..---",
  "3": "...--",
  "4": "....-",
  "5": ".....",
  "6": "-....",
  "7": "--...",
  "8": "---..",
  "9": "----.",
};

/** The chart shown on the lock page: A–Z, then 0–9. (Object.entries puts
 *  number-like keys first.) */
const isDigit = (c: string) => (/\d/.test(c) ? 1 : 0);
export const MORSE_CHART = Object.entries(MORSE).sort(
  ([a], [b]) => isDigit(a) - isDigit(b) || a.localeCompare(b),
);

export function toMorse(text: string): string {
  return text
    .toUpperCase()
    .split(" ")
    .filter(Boolean)
    .map((w) =>
      [...w]
        .map((c) => {
          const code = MORSE[c];
          if (!code) throw new Error(`No Morse for "${c}"`);
          return code;
        })
        .join(" "),
    )
    .join(" / ");
}

export function fromMorse(code: string): string {
  const back = new Map(Object.entries(MORSE).map(([k, v]) => [v, k]));
  return code
    .split(" / ")
    .map((w) =>
      w
        .split(" ")
        .map((c) => back.get(c) ?? "?")
        .join(""),
    )
    .join(" ");
}

// Farnsworth-style timing: letters sent at ~17 WPM, with wide gaps between
// letters and words so a beginner can write each one down.
const DOT_MS = 70;
const LETTER_GAP_MS = DOT_MS * 3 * 2.5;
const WORD_GAP_MS = DOT_MS * 7 * 2.5;
const REPEAT_GAP_MS = 2500;

/** [toneOn, durationMs] steps for the whole broadcast. `backwards` sends a
 *  dash for every dot and a dot for every dash (lock 3's wiring fault). */
export function morseSteps(
  text: string,
  repeats = 3,
  backwards = false,
): [boolean, number][] {
  const steps: [boolean, number][] = [[false, 600]];
  for (let r = 0; r < repeats; r++) {
    const words = text.toUpperCase().split(" ").filter(Boolean);
    words.forEach((word, wi) => {
      [...word].forEach((ch, ci) => {
        [...MORSE[ch]].forEach((sym, si) => {
          if (si > 0) steps.push([false, DOT_MS]);
          steps.push([true, (sym === ".") !== backwards ? DOT_MS : DOT_MS * 3]);
        });
        if (ci < word.length - 1) steps.push([false, LETTER_GAP_MS]);
      });
      if (wi < words.length - 1) steps.push([false, WORD_GAP_MS]);
    });
    steps.push([false, REPEAT_GAP_MS]);
  }
  return steps;
}

const RATE = 11025;
const TONE_HZ = 620;
/** Soft edges so each beep doesn't click. */
const RAMP_S = 0.005;

/** 8-bit mono PCM WAV of the broadcast. */
export function morseWav(text: string, repeats = 3, backwards = false): Buffer {
  const steps = morseSteps(text, repeats, backwards);
  const total = steps.reduce(
    (n, [, ms]) => n + Math.round((ms / 1000) * RATE),
    0,
  );
  const wav = Buffer.alloc(44 + total);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + total, 4);
  wav.write("WAVE", 8);
  wav.write("fmt ", 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE, 28); // bytes per second
  wav.writeUInt16LE(1, 32); // block align
  wav.writeUInt16LE(8, 34); // bits per sample
  wav.write("data", 36);
  wav.writeUInt32LE(total, 40);

  let at = 44;
  for (const [on, ms] of steps) {
    const n = Math.round((ms / 1000) * RATE);
    for (let i = 0; i < n; i++) {
      let v = 128;
      if (on) {
        const t = i / RATE;
        const edge = Math.min(1, t / RAMP_S, (n / RATE - t) / RAMP_S);
        v = 128 + Math.round(90 * edge * Math.sin(2 * Math.PI * TONE_HZ * t));
      }
      wav[at++] = v;
    }
  }
  return wav;
}
