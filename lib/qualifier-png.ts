// Tiny PNG writer and drawing helpers for the qualifier's server-drawn images
// (lock 1's barcode, lock 4's orrery). Drawn on the server, so the numbers
// behind a picture never reach the page.

import { deflateSync } from "node:zlib";

export type Rgb = [number, number, number];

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

/** A w×h RGB canvas filled with one colour. */
export function canvas(w: number, h: number, bg: Rgb): Uint8Array {
  const px = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) px.set(bg, i * 3);
  return px;
}

/** Blends `c` into one pixel by `a` (0–1); off-canvas is ignored. */
export function plot(
  px: Uint8Array,
  w: number,
  x: number,
  y: number,
  c: Rgb,
  a = 1,
) {
  if (x < 0 || y < 0 || x >= w || y * w * 3 >= px.length) return;
  const i = (y * w + x) * 3;
  for (let k = 0; k < 3; k++)
    px[i + k] = Math.round(px[i + k] * (1 - a) + c[k] * a);
}

export function rect(
  px: Uint8Array,
  w: number,
  x0: number,
  y0: number,
  rw: number,
  rh: number,
  c: Rgb,
) {
  for (let y = y0; y < y0 + rh; y++)
    for (let x = x0; x < x0 + rw; x++) plot(px, w, x, y, c);
}

/** Filled disc with a soft one-pixel edge. */
export function disc(
  px: Uint8Array,
  w: number,
  cx: number,
  cy: number,
  r: number,
  c: Rgb,
) {
  for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++)
    for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
      const a = Math.min(1, Math.max(0, r + 0.5 - Math.hypot(x - cx, y - cy)));
      if (a > 0) plot(px, w, x, y, c, a);
    }
}

/** Circle outline `t` pixels thick. */
export function ring(
  px: Uint8Array,
  w: number,
  cx: number,
  cy: number,
  r: number,
  t: number,
  c: Rgb,
) {
  for (let y = Math.floor(cy - r - t); y <= Math.ceil(cy + r + t); y++)
    for (let x = Math.floor(cx - r - t); x <= Math.ceil(cx + r + t); x++) {
      const d = Math.abs(Math.hypot(x - cx, y - cy) - r);
      const a = Math.min(1, Math.max(0, t / 2 + 0.5 - d));
      if (a > 0) plot(px, w, x, y, c, a);
    }
}
