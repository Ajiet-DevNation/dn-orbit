// Lock 1, the Boarding Pass: three steps, each clue hidden in the last.
// 1. The flight code is printed in invisible ink, but it's scrambled: a
//    second invisible line says the key is in the bars.
// 2. The barcode is a drawn image: wide bar 1, thin bar 0, five bars per
//    letter, A = 1. It spells a sayable key word, so a team knows it read it
//    right.
// 3. Undo a Vigenère cipher with that key; DN{plain} is the flag.

import { pick, randInt } from "./qualifier-locks";
import { canvas, type Rgb, rect } from "./qualifier-png";

const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
// No C, Q, W, X or Y: they read badly in a made-up word.
const CONSONANTS = "BDFGHJKLMNPRSTVZ";
const VOWELS = "AEIOU";
// Rude in English or Hindi: a team never gets one of these inside a word.
// ponytail: substring blocklist, not exhaustive; add to it if one slips by.
const RUDE =
  /NIG|FAG|PENI|RAPE|KIKE|HOMO|SEMEN|PUSI|DIKE|NAZI|LODA|LODU|BOSADI|HARAMI|KAMINA|KUTA|KUTI|TATI|SALA|GADA|MADAR|BEHEN|SUAR|PILU/;

/** Consonant, vowel, consonant…: MIRAK, BOKETA. Sayable, never rude. */
export function sayable(rand: () => number, length: number): string {
  for (;;) {
    let w = "";
    for (let i = 0; i < length; i++)
      w += pick(rand, [...(i % 2 ? VOWELS : CONSONANTS)]);
    if (!RUDE.test(w)) return w;
  }
}

export const KEY_LENGTH = 5;
const CODE_LENGTH = 12;

/** Vigenère over A–Z, A = shift 0; `dir` -1 undoes it. */
export function vigenere(text: string, key: string, dir: 1 | -1 = 1): string {
  return [...text]
    .map((ch, i) => {
      const k = ABC.indexOf(key[i % key.length]);
      return ABC[(ABC.indexOf(ch) + dir * k + 26) % 26];
    })
    .join("");
}

export interface Boarding {
  /** The real flight code: the flag is DN{plain}. */
  plain: string;
  /** In the barcode. */
  key: string;
  /** What the invisible ink shows. */
  scrambled: string;
}

export function makeBoarding(rand: () => number): Boarding {
  const key = sayable(rand, KEY_LENGTH);
  for (;;) {
    const plain = Array.from(
      { length: CODE_LENGTH },
      () => ABC[randInt(rand, 0, 25)],
    ).join("");
    const scrambled = vigenere(plain, key);
    if (scrambled !== plain) return { plain, key, scrambled };
  }
}

/** Five bits per letter, A = 1, most significant first. */
export function barcodeBits(key: string): number[] {
  return [...key].flatMap((ch) => {
    const n = ABC.indexOf(ch) + 1;
    return [4, 3, 2, 1, 0].map((b) => (n >> b) & 1);
  });
}

const NARROW = 8;
const WIDE = 24;
const GAP = 12;
const MARGIN = 32;
export const BARCODE_H = 140;
const PAPER: Rgb = [233, 227, 209];
const INK: Rgb = [20, 20, 20];

export function barcodeWidth(bits: number[]): number {
  return (
    2 * MARGIN +
    bits.reduce((s, b) => s + (b ? WIDE : NARROW), 0) +
    GAP * (bits.length - 1)
  );
}

/** Even gaps, so only the bars' widths carry the key. */
export function barcodePixels(bits: number[]): Uint8Array {
  const w = barcodeWidth(bits);
  const px = canvas(w, BARCODE_H, PAPER);
  let x = MARGIN;
  for (const b of bits) {
    const bw = b ? WIDE : NARROW;
    rect(px, w, x, 16, bw, BARCODE_H - 32, INK);
    x += bw + GAP;
  }
  return px;
}
