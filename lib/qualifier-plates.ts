// Lock 4, Tombaugh's Plates: two photos of the same sky, six objects moved
// between them. Read left to right, the cells holding them spell a made-up
// code word (codeWord). Five
// variable stars flicker between the plates without moving: decoys for anyone
// who counts every blinking dot. The server draws both PNGs per team; the
// page draws the lettered grid on top.

import { deflateSync } from "node:zlib";
import { pick, randInt } from "./qualifier-locks";

export const PLATE_W = 960;
export const PLATE_H = 640;
export const GRID_COLS = 8;
export const GRID_ROWS = 6;
const CELL_W = PLATE_W / GRID_COLS;
const CELL_H = PLATE_H / GRID_ROWS;
const STARS = 450;
const FLICKERS = 5;
/** Movers keep this far from cell edges, so none sits on a grid line. */
const CELL_MARGIN = 16;

// Consonant, vowel, three times: BOKETA, MURIVA. Sayable, so a team knows
// when it has read the right cells, and 512,000 of them, so a public list
// can't be guessed through. No C, Q, W, X or Y: they read badly.
const CONSONANTS = "BDFGHJKLMNPRSTVZ";
const VOWELS = "AEIOU";

// Rude in English or Hindi: a team never gets one of these inside its word.
// ponytail: substring blocklist, not exhaustive; add to it if one slips by.
const RUDE =
  /NIG|FAG|PENI|RAPE|KIKE|HOMO|SEMEN|PUSI|DIKE|NAZI|LODA|LODU|BOSADI|HARAMI|KAMINA|KUTA|KUTI|TATI|SALA|GADA|MADAR|BEHEN|SUAR|PILU/;

export function codeWord(rand: () => number): string {
  for (;;) {
    let w = "";
    for (let i = 0; i < 3; i++)
      w += pick(rand, [...CONSONANTS]) + pick(rand, [...VOWELS]);
    if (!RUDE.test(w)) return w;
  }
}

interface Star {
  x: number;
  y: number;
  /** Peak brightness, 0–255. */
  b: number;
  r: number;
  /** Colour tint as RGB multipliers. */
  tint: [number, number, number];
}

export interface Mover {
  col: number;
  row: number;
  a: { x: number; y: number };
  b: { x: number; y: number };
}

/** A variable star: same spot on both plates, very different brightness. */
export interface Flicker {
  col: number;
  row: number;
  x: number;
  y: number;
  /** Peak brightness on plate A and on plate B. */
  a: number;
  b: number;
}

export interface Plates {
  word: string;
  /** Corner letter of each cell, row by row (GRID_COLS per row). */
  letters: string[];
  /** Left to right; their cells' letters spell `word`. */
  movers: Mover[];
  /** Decoys: they blink in place, so their cells spell nothing. */
  flickers: Flicker[];
  stars: Star[];
  /** Seeds for each plate's own jitter and noise. */
  noise: { a: number; b: number };
}

const TINTS: [number, number, number][] = [
  [1, 1, 1],
  [0.8, 0.9, 1],
  [1, 0.95, 0.8],
  [1, 0.85, 0.75],
];

function star(rand: () => number, x: number, y: number): Star {
  // Mostly faint, a few bright: like a real exposure.
  const b = 70 + Math.round(185 * rand() ** 2.2);
  return { x, y, b, r: 0.7 + (b / 255) * 1.6, tint: pick(rand, TINTS) };
}

const far = (p: { x: number; y: number }, stars: Star[], d: number) =>
  stars.every((s) => (s.x - p.x) ** 2 + (s.y - p.y) ** 2 >= d * d);

function inCell(rand: () => number, col: number, row: number) {
  return {
    x: col * CELL_W + CELL_MARGIN + rand() * (CELL_W - 2 * CELL_MARGIN),
    y: row * CELL_H + CELL_MARGIN + rand() * (CELL_H - 2 * CELL_MARGIN),
  };
}

export function makePlates(rand: () => number): Plates {
  const word = codeWord(rand);
  const stars: Star[] = [];
  for (let i = 0; i < STARS; i++)
    stars.push(star(rand, rand() * PLATE_W, rand() * PLATE_H));

  // Six distinct columns, so "left to right" is never in doubt.
  const cols = [...Array(GRID_COLS).keys()];
  for (let i = cols.length - 1; i > 0; i--) {
    const j = randInt(rand, 0, i);
    [cols[i], cols[j]] = [cols[j], cols[i]];
  }
  const chosen = cols.slice(0, word.length).sort((x, y) => x - y);

  const movers: Mover[] = chosen.map((col) => {
    const row = randInt(rand, 0, GRID_ROWS - 1);
    for (;;) {
      const a = inCell(rand, col, row);
      const angle = rand() * 2 * Math.PI;
      const dist = 7 + rand() * 5;
      const b = {
        x: a.x + Math.cos(angle) * dist,
        y: a.y + Math.sin(angle) * dist,
      };
      const inside =
        b.x > col * CELL_W + CELL_MARGIN / 2 &&
        b.x < (col + 1) * CELL_W - CELL_MARGIN / 2 &&
        b.y > row * CELL_H + CELL_MARGIN / 2 &&
        b.y < (row + 1) * CELL_H - CELL_MARGIN / 2;
      if (inside && far(a, stars, 8) && far(b, stars, 8))
        return { col, row, a, b };
    }
  });

  // Half vowels, from the code word's own letters: otherwise a script could
  // keep only cells that fit consonant-vowel and guess through what's left.
  const letters = Array.from({ length: GRID_COLS * GRID_ROWS }, () =>
    pick(rand, [...(rand() < 0.5 ? VOWELS : CONSONANTS)]),
  );
  movers.forEach((m, i) => {
    letters[m.row * GRID_COLS + m.col] = word[i];
  });

  const used = new Set(movers.map((m) => m.row * GRID_COLS + m.col));
  const flickers: Flicker[] = [];
  while (flickers.length < FLICKERS) {
    const cell = randInt(rand, 0, GRID_COLS * GRID_ROWS - 1);
    if (used.has(cell)) continue;
    const col = cell % GRID_COLS;
    const row = Math.floor(cell / GRID_COLS);
    const p = inCell(rand, col, row);
    const nearMover = movers.some((m) =>
      [m.a, m.b].some((q) => (q.x - p.x) ** 2 + (q.y - p.y) ** 2 < 24 ** 2),
    );
    if (nearMover || !far(p, stars, 8)) continue;
    used.add(cell);
    const bright = randInt(rand, 190, 230);
    const dim = randInt(rand, 40, 60);
    const brightOnA = rand() < 0.5;
    flickers.push({
      col,
      row,
      ...p,
      a: brightOnA ? bright : dim,
      b: brightOnA ? dim : bright,
    });
  }

  return {
    word,
    letters,
    movers,
    flickers,
    stars,
    noise: {
      a: Math.floor(rand() * 2 ** 32),
      b: Math.floor(rand() * 2 ** 32),
    },
  };
}

// ── Drawing ──────────────────────────────────────────────────────────────────

function drawStar(px: Uint8Array, s: Star, brightness: number) {
  const sigma = s.r * 0.6;
  const reach = Math.ceil(s.r + 2);
  for (let y = Math.floor(s.y) - reach; y <= Math.ceil(s.y) + reach; y++) {
    if (y < 0 || y >= PLATE_H) continue;
    for (let x = Math.floor(s.x) - reach; x <= Math.ceil(s.x) + reach; x++) {
      if (x < 0 || x >= PLATE_W) continue;
      const d2 = (x - s.x) ** 2 + (y - s.y) ** 2;
      const v = brightness * Math.exp(-d2 / (2 * sigma * sigma));
      const i = (y * PLATE_W + x) * 3;
      for (let c = 0; c < 3; c++)
        px[i + c] = Math.min(255, px[i + c] + Math.round(v * s.tint[c]));
    }
  }
}

/** Raw RGB pixels of plate A or B: same stars, each plate with its own small
 *  brightness jitter and grain (real plates never match exactly). */
export function platePixels(
  plates: Plates,
  which: "a" | "b",
  noise: () => number,
): Uint8Array {
  const px = new Uint8Array(PLATE_W * PLATE_H * 3);
  for (let i = 0; i < px.length; i += 3) {
    px[i] = 6;
    px[i + 1] = 8;
    px[i + 2] = 18;
  }
  for (const s of plates.stars) drawStar(px, s, s.b * (0.85 + noise() * 0.3));
  for (const m of plates.movers) {
    const p = which === "a" ? m.a : m.b;
    drawStar(
      px,
      { x: p.x, y: p.y, b: 150, r: 1.5, tint: [1, 1, 1] },
      150 * (0.85 + noise() * 0.3),
    );
  }
  for (const f of plates.flickers) {
    const b = which === "a" ? f.a : f.b;
    drawStar(
      px,
      { x: f.x, y: f.y, b, r: 1.6, tint: [1, 1, 1] },
      b * (0.9 + noise() * 0.2),
    );
  }
  for (let k = 0; k < 2500; k++) {
    const i = Math.floor(noise() * PLATE_W * PLATE_H) * 3;
    const v = 8 + Math.floor(noise() * 22);
    for (let c = 0; c < 3; c++) px[i + c] = Math.min(255, px[i + c] + v);
  }
  return px;
}

// ── PNG ──────────────────────────────────────────────────────────────────────

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** 8-bit RGB PNG from raw pixels. */
export function encodePng(px: Uint8Array, w: number, h: number): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0; // filter: none
    Buffer.from(px.buffer, px.byteOffset + y * w * 3, w * 3).copy(
      raw,
      y * (w * 3 + 1) + 1,
    );
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
