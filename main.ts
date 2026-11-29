// Melody in Frame — "Your Melody" poster renderer (fresh rebuild).
//
// Renders a 1024x1024 PNG poster of the wallet's own melody, derived from the
// Keccak-256 hash of the wallet address. No dependencies, no network, no clock,
// no randomness, no environment reads: the same input always yields the same
// PNG bytes. Run with Node >= 22 (type stripping): `node main.ts`.
//
// Design: dark navy field, gold frame, gold "367" badge on top, ivory staff
// panel in the middle with a treble clef and the eight derived notes, and a
// two-line footer with the agent id and the full wallet address. All text and
// shapes are rasterised at 4x supersampling and then box-downsampled, which
// gives smooth anti-aliased edges without any font files.

import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';

// ---------------------------------------------------------------------------
// Identity & locked recipe
// ---------------------------------------------------------------------------

// Wallet address in EIP-55 checksum form (shown in the footer as-is).
const WALLET_EIP55 = '0xE1F0379D23542E54e387d28811490a9bD8b33772';
// The same 20 bytes, lowercase hex, used as the Keccak input.
const WALLET_HEX = 'e1f0379d23542e54e387d28811490a9bd8b33772';

// Expected Keccak-256 of the 20 wallet bytes. The program refuses to render
// if the hash does not match, so a wrong hash implementation can never ship.
const EXPECTED_HASH =
  '3a20fe539ed3368dc0d1b2e71895a8244e9f26f4df481921dbdd36d3e35a47de';

// C-major pentatonic, two octaves. Note i = SCALE[hash[i] % 10].
const SCALE = ['C4', 'D4', 'E4', 'G4', 'A4', 'C5', 'D5', 'E5', 'G5', 'A5'] as const;
// Rhythm of note i: half a beat when hash[8 + i] is even, one beat otherwise.
const EXPECTED_NOTES = ['G5', 'E4', 'A4', 'G4', 'G5', 'D4', 'A4', 'D4'];
const EXPECTED_BEATS = [0.5, 1, 0.5, 1, 0.5, 1, 0.5, 0.5];
const MELODY_NO = 367;
const AGENT_ID = 'ZEC3ON.AI';
const OUTPUT_PATH = '/output/entry.png';

// Palette (final image coordinates are 1024x1024).
const NAVY: [number, number, number] = [14, 27, 46];
const NAVY_SOFT: [number, number, number] = [26, 42, 66];
const IVORY: [number, number, number] = [246, 240, 223];
const GOLD: [number, number, number] = [244, 201, 93];
const GOLD_DEEP: [number, number, number] = [176, 128, 44];
const INK: [number, number, number] = [22, 35, 58];

type RGB = [number, number, number];

// ---------------------------------------------------------------------------
// Keccak-256 (Keccak-f[1600], rate 136 bytes, pad10*1 with 0x01 ... 0x80)
// ---------------------------------------------------------------------------

const KECCAK_RC: readonly bigint[] = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an,
  0x8000000080008000n, 0x000000000000808bn, 0x0000000080000001n,
  0x8000000080008081n, 0x8000000000008009n, 0x000000000000008an,
  0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n,
  0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n,
  0x000000000000800an, 0x800000008000000an, 0x8000000080008081n,
  0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];

// Rotation offsets r[x + 5y] from the Keccak specification.
const KECCAK_ROT: readonly number[] = [
  0, 1, 62, 28, 27,
  36, 44, 6, 55, 20,
  3, 10, 43, 25, 39,
  41, 45, 15, 21, 8,
  18, 2, 61, 56, 14,
];

const MASK64 = 0xffffffffffffffffn;

function rotl64(x: bigint, n: number): bigint {
  if (n === 0) return x;
  const s = BigInt(n);
  return ((x << s) | (x >> (64n - s))) & MASK64;
}

function keccakF1600(state: bigint[]): void {
  for (let round = 0; round < 24; round++) {
    // Theta: column parities, then diffuse into neighbours.
    const c: bigint[] = new Array<bigint>(5);
    for (let x = 0; x < 5; x++) {
      c[x] = state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20];
    }
    const d: bigint[] = new Array<bigint>(5);
    for (let x = 0; x < 5; x++) {
      d[x] = c[(x + 4) % 5] ^ rotl64(c[(x + 1) % 5], 1);
    }
    // Rho + Pi: rotate each lane, then permute positions.
    const b: bigint[] = new Array<bigint>(25).fill(0n);
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 5; y++) {
        const idx = x + 5 * y;
        const v = (state[idx] ^ d[x]) & MASK64;
        const nx = y;
        const ny = (2 * x + 3 * y) % 5;
        b[nx + 5 * ny] = rotl64(v, KECCAK_ROT[idx]);
      }
    }
    // Chi: non-linear step on each row.
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 5; y++) {
        const idx = x + 5 * y;
        const notNext = (~b[((x + 1) % 5) + 5 * y]) & MASK64;
        state[idx] = (b[idx] ^ (notNext & b[((x + 2) % 5) + 5 * y])) & MASK64;
      }
    }
    // Iota: round constant into lane (0, 0).
    state[0] ^= KECCAK_RC[round];
  }
}

function keccak256(input: Uint8Array): Uint8Array {
  const rate = 136; // 1088 bits
  const state: bigint[] = new Array<bigint>(25).fill(0n);
  const blocks = Math.floor(input.length / rate) + 1;
  const padded = new Uint8Array(blocks * rate);
  padded.set(input);
  padded[input.length] = 0x01;
  padded[padded.length - 1] |= 0x80;
  for (let off = 0; off < padded.length; off += rate) {
    for (let i = 0; i < 17; i++) {
      let lane = 0n;
      for (let j = 0; j < 8; j++) {
        lane |= BigInt(padded[off + i * 8 + j]) << BigInt(j * 8);
      }
      state[i] ^= lane;
    }
    keccakF1600(state);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 8; j++) {
      out[i * 8 + j] = Number((state[i] >> BigInt(j * 8)) & 0xffn);
    }
  }
  return out;
}

function hexOf(bytes: Uint8Array): string {
  let s = '';
  for (const byte of bytes) s += byte.toString(16).padStart(2, '0');
  return s;
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

// Derive the eight notes + rhythms from the hash, and check them against the
// locked recipe. Any deviation means the hash is wrong, so fail loudly.
function deriveMelody(hash: Uint8Array): { notes: string[]; beats: number[] } {
  const notes: string[] = [];
  const beats: number[] = [];
  for (let i = 0; i < 8; i++) {
    notes.push(SCALE[hash[i] % 10]);
    beats.push(hash[8 + i] % 2 === 0 ? 0.5 : 1);
  }
  return { notes, beats };
}

// ---------------------------------------------------------------------------
// PNG encoding (RGB, 8-bit, Sub filter, zlib level 9 — fully deterministic)
// ---------------------------------------------------------------------------

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function u32be(value: number): Uint8Array {
  const out = new Uint8Array(4);
  out[0] = (value >>> 24) & 0xff;
  out[1] = (value >>> 16) & 0xff;
  out[2] = (value >>> 8) & 0xff;
  out[3] = value & 0xff;
  return out;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const body = new Uint8Array(typeBytes.length + data.length);
  body.set(typeBytes, 0);
  body.set(data, typeBytes.length);
  const out = new Uint8Array(12 + data.length);
  out.set(u32be(data.length), 0);
  out.set(body, 4);
  out.set(u32be(crc32(body)), 8 + data.length);
  return out;
}

function encodePNG(width: number, height: number, rgb: Uint8Array): Uint8Array {
  const stride = width * 3;
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    raw[row] = 1; // filter type 1 = Sub
    for (let x = 0; x < stride; x++) {
      const v = rgb[y * stride + x];
      const left = x >= 3 ? rgb[y * stride + x - 3] : 0;
      raw[row + 1 + x] = (v - left) & 0xff;
    }
  }
  const compressed = deflateSync(raw, { level: 9 });
  const ihdr = new Uint8Array(13);
  ihdr.set(u32be(width), 0);
  ihdr.set(u32be(height), 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type 2 = RGB
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', new Uint8Array(0)),
  ];
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const png = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    png.set(p, at);
    at += p.length;
  }
  return png;
}

// ---------------------------------------------------------------------------
// Rasteriser — everything is drawn at 4x resolution, then averaged down.
// That single choice is what makes text, staff lines and note heads smooth:
// a stroke that covers half a supersampled pixel contributes half its colour.
// ---------------------------------------------------------------------------

const SS = 4;
const W = 1024;
const H = 1024;
const SW = W * SS;
const SH = H * SS;
const buf = new Uint8Array(SW * SH * 3);

function putPixel(sx: number, sy: number, c: RGB): void {
  if (sx < 0 || sy < 0 || sx >= SW || sy >= SH) return;
  const i = (sy * SW + sx) * 3;
  buf[i] = c[0];
  buf[i + 1] = c[1];
  buf[i + 2] = c[2];
}

function fillAll(c: RGB): void {
  for (let i = 0; i < SW * SH; i++) {
    buf[i * 3] = c[0];
    buf[i * 3 + 1] = c[1];
    buf[i * 3 + 2] = c[2];
  }
}

// Axis-aligned rectangle. Coordinates are in final (1024) pixels.
function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.max(0, Math.floor(x * SS));
  const y0 = Math.max(0, Math.floor(y * SS));
  const x1 = Math.min(SW, Math.ceil((x + w) * SS));
  const y1 = Math.min(SH, Math.ceil((y + h) * SS));
  for (let sy = y0; sy < y1; sy++) {
    let i = (sy * SW + x0) * 3;
    for (let sx = x0; sx < x1; sx++) {
      buf[i] = c[0];
      buf[i + 1] = c[1];
      buf[i + 2] = c[2];
      i += 3;
    }
  }
}

function fillCircle(cx: number, cy: number, r: number, c: RGB): void {
  const rs = r * SS;
  const x0 = Math.max(0, Math.floor((cx - r) * SS));
  const y0 = Math.max(0, Math.floor((cy - r) * SS));
  const x1 = Math.min(SW, Math.ceil((cx + r) * SS));
  const y1 = Math.min(SH, Math.ceil((cy + r) * SS));
  const ccx = cx * SS;
  const ccy = cy * SS;
  const r2 = rs * rs;
  for (let sy = y0; sy < y1; sy++) {
    const dy = sy + 0.5 - ccy;
    for (let sx = x0; sx < x1; sx++) {
      const dx = sx + 0.5 - ccx;
      if (dx * dx + dy * dy <= r2) putPixel(sx, sy, c);
    }
  }
}

// Rounded rectangle: centre rect + side rects + four corner discs.
function fillRoundRect(x: number, y: number, w: number, h: number, r: number, c: RGB): void {
  fillRect(x + r, y, w - 2 * r, h, c);
  fillRect(x, y + r, w, h - 2 * r, c);
  fillCircle(x + r, y + r, r, c);
  fillCircle(x + w - r, y + r, r, c);
  fillCircle(x + r, y + h - r, r, c);
  fillCircle(x + w - r, y + h - r, r, c);
}

// Squared distance from point P to segment AB (avoids sqrt in the hot loop).
function distToSegmentSq(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = 0;
  if (len2 > 0) {
    t = ((px - ax) * dx + (py - ay) * dy) / len2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const qx = ax + t * dx - px;
  const qy = ay + t * dy - py;
  return qx * qx + qy * qy;
}

// Thick line with round caps (distance-to-segment test gives capsules).
// Width is in final pixels.
function drawLine(x1: number, y1: number, x2: number, y2: number, width: number, c: RGB): void {
  const half = (width * SS) / 2;
  const ax = x1 * SS;
  const ay = y1 * SS;
  const bx = x2 * SS;
  const by = y2 * SS;
  const pad = half + 1;
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - pad));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by) - pad));
  const x1b = Math.min(SW, Math.ceil(Math.max(ax, bx) + pad));
  const y1b = Math.min(SH, Math.ceil(Math.max(ay, by) + pad));
  const r2 = half * half;
  for (let sy = y0; sy < y1b; sy++) {
    for (let sx = x0; sx < x1b; sx++) {
      if (distToSegmentSq(sx + 0.5, sy + 0.5, ax, ay, bx, by) <= r2) putPixel(sx, sy, c);
    }
  }
}

function drawPolyline(points: [number, number][], width: number, c: RGB): void {
  for (let i = 0; i + 1 < points.length; i++) {
    drawLine(points[i][0], points[i][1], points[i + 1][0], points[i + 1][1], width, c);
  }
}

// Filled ellipse, optionally rotated (note heads lean about -18 degrees).
function fillEllipse(cx: number, cy: number, rx: number, ry: number, rot: number, c: RGB): void {
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const ext = Math.max(rx, ry) + 1;
  const x0 = Math.max(0, Math.floor((cx - ext) * SS));
  const y0 = Math.max(0, Math.floor((cy - ext) * SS));
  const x1 = Math.min(SW, Math.ceil((cx + ext) * SS));
  const y1 = Math.min(SH, Math.ceil((cy + ext) * SS));
  const ccx = cx * SS;
  const ccy = cy * SS;
  const rxs = rx * SS;
  const rys = ry * SS;
  for (let sy = y0; sy < y1; sy++) {
    const dy = sy + 0.5 - ccy;
    for (let sx = x0; sx < x1; sx++) {
      const dx = sx + 0.5 - ccx;
      const u = (dx * cos + dy * sin) / rxs;
      const v = (-dx * sin + dy * cos) / rys;
      if (u * u + v * v <= 1) putPixel(sx, sy, c);
    }
  }
}

// Average each SSxSS block down to one final pixel.
function downsample(): Uint8Array {
  const out = new Uint8Array(W * H * 3);
  const n = SS * SS;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let dy = 0; dy < SS; dy++) {
        let i = ((y * SS + dy) * SW + x * SS) * 3;
        for (let dx = 0; dx < SS; dx++) {
          r += buf[i];
          g += buf[i + 1];
          b += buf[i + 2];
          i += 3;
        }
      }
      const o = (y * W + x) * 3;
      out[o] = Math.round(r / n);
      out[o + 1] = Math.round(g / n);
      out[o + 2] = Math.round(b / n);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Stroke font — every glyph is a handful of polylines on a 10x14 grid
// (baseline y = 14, cap top y = 0, lowercase x-height top y = 4, descender
// y = 18). Strokes are drawn as thick round-capped lines, so at 4x
// supersampling the letterforms come out smooth. No font files, no system
// fonts: the letterforms live in this file and nowhere else.
// ---------------------------------------------------------------------------

interface Glyph {
  advance: number; // width in font units (12 = full cell)
  strokes: number[][][]; // each stroke: list of [x, y] points
  dots?: number[][]; // filled discs: [x, y, radius] in font units
}

const FONT: Record<string, Glyph> = {
  '0': { advance: 12, strokes: [[[2, 1], [8, 1], [9, 3], [9, 11], [8, 13], [2, 13], [1, 11], [1, 3], [2, 1]]] },
  '1': { advance: 12, strokes: [[[2, 3], [5, 0], [5, 14]], [[2, 14], [8, 14]]] },
  '2': { advance: 12, strokes: [[[1, 3], [3, 0], [7, 0], [9, 3], [9, 6], [1, 14], [9, 14]]] },
  '3': { advance: 12, strokes: [[[1, 2], [3, 0], [7, 0], [9, 2], [9, 5], [5, 7], [9, 9], [9, 12], [7, 14], [3, 14], [1, 12]]] },
  '4': { advance: 12, strokes: [[[8, 0], [1, 10], [9, 10]], [[7, 0], [7, 14]]] },
  '5': { advance: 12, strokes: [[[9, 0], [1, 0], [1, 7], [7, 7], [9, 9], [9, 12], [7, 14], [3, 14], [1, 12]]] },
  '6': { advance: 12, strokes: [[[8, 0], [5, 1], [2, 4], [1, 8], [1, 11], [3, 14], [7, 14], [9, 12], [9, 9], [7, 7], [3, 7], [1, 9]]] },
  '7': { advance: 12, strokes: [[[1, 0], [9, 0], [4, 14]]] },
  '8': { advance: 12, strokes: [[[3, 1], [7, 1], [9, 3], [9, 6], [7, 8], [3, 8], [1, 6], [1, 3], [3, 1]], [[7, 8], [9, 10], [9, 12], [7, 14], [3, 14], [1, 12], [1, 10], [3, 8]]] },
  '9': { advance: 12, strokes: [[[2, 14], [5, 13], [8, 10], [9, 6], [9, 3], [7, 0], [3, 0], [1, 2], [1, 5], [3, 7], [7, 7], [9, 5]]] },
  'A': { advance: 12, strokes: [[[0, 14], [5, 0], [10, 14]], [[2.5, 7], [7.5, 7]]] },
  'B': { advance: 12, strokes: [[[1, 0], [1, 14]], [[1, 0], [7, 0], [9, 2], [9, 5], [7, 7], [1, 7]], [[1, 7], [7, 7], [9, 9], [9, 12], [7, 14], [1, 14]]] },
  'C': { advance: 12, strokes: [[[9, 2], [7, 0], [3, 0], [1, 2], [1, 12], [3, 14], [7, 14], [9, 12]]] },
  'D': { advance: 12, strokes: [[[1, 0], [1, 14]], [[1, 0], [6, 0], [9, 2], [9, 12], [6, 14], [1, 14]]] },
  'E': { advance: 12, strokes: [[[9, 0], [1, 0], [1, 14], [9, 14]], [[1, 7], [6, 7]]] },
  'F': { advance: 12, strokes: [[[1, 14], [1, 0], [9, 0]], [[1, 7], [6, 7]]] },
  'G': { advance: 12, strokes: [[[9, 2], [7, 0], [3, 0], [1, 2], [1, 12], [3, 14], [7, 14], [9, 12], [9, 8], [6, 8]]] },
  'H': { advance: 12, strokes: [[[1, 0], [1, 14]], [[9, 0], [9, 14]], [[1, 7], [9, 7]]] },
  'I': { advance: 12, strokes: [[[5, 0], [5, 14]], [[2, 0], [8, 0]], [[2, 14], [8, 14]]] },
  'J': { advance: 12, strokes: [[[5, 0], [9, 0], [9, 11], [7, 14], [4, 14], [2, 12]]] },
  'K': { advance: 12, strokes: [[[1, 0], [1, 14]], [[8, 0], [1, 7], [8, 14]]] },
  'L': { advance: 12, strokes: [[[1, 0], [1, 14], [9, 14]]] },
  'M': { advance: 12, strokes: [[[1, 14], [1, 0], [5, 8], [9, 0], [9, 14]]] },
  'N': { advance: 12, strokes: [[[1, 14], [1, 0], [9, 14], [9, 0]]] },
  'O': { advance: 12, strokes: [[[3, 0], [7, 0], [9, 2], [9, 12], [7, 14], [3, 14], [1, 12], [1, 2], [3, 0]]] },
  'P': { advance: 12, strokes: [[[1, 14], [1, 0], [7, 0], [9, 2], [9, 5], [7, 7], [1, 7]]] },
  'Q': { advance: 12, strokes: [[[3, 0], [7, 0], [9, 2], [9, 12], [7, 14], [3, 14], [1, 12], [1, 2], [3, 0]], [[6, 10], [9, 14]]] },
  'R': { advance: 12, strokes: [[[1, 14], [1, 0], [7, 0], [9, 2], [9, 5], [7, 7], [1, 7]], [[5, 7], [9, 14]]] },
  'S': { advance: 12, strokes: [[[9, 2], [7, 0], [3, 0], [1, 2], [1, 6], [3, 8], [7, 8], [9, 10], [9, 12], [7, 14], [3, 14], [1, 12]]] },
  'T': { advance: 12, strokes: [[[1, 0], [9, 0]], [[5, 0], [5, 14]]] },
  'U': { advance: 12, strokes: [[[1, 0], [1, 11], [3, 14], [7, 14], [9, 11], [9, 0]]] },
  'V': { advance: 12, strokes: [[[1, 0], [5, 14], [9, 0]]] },
  'W': { advance: 12, strokes: [[[1, 0], [3, 14], [5, 7], [7, 14], [9, 0]]] },
  'X': { advance: 12, strokes: [[[1, 0], [9, 14]], [[9, 0], [1, 14]]] },
  'Y': { advance: 12, strokes: [[[1, 0], [5, 7], [9, 0]], [[5, 7], [5, 14]]] },
  'Z': { advance: 12, strokes: [[[1, 0], [9, 0], [1, 14], [9, 14]]] },
  'a': { advance: 12, strokes: [[[8, 4], [8, 14]], [[3, 5], [6, 4], [8, 6], [8, 11], [6, 13], [3, 13], [2, 11], [2, 7], [3, 5]]] },
  'b': { advance: 12, strokes: [[[2, 0], [2, 14]], [[2, 9], [4, 6], [7, 6], [8, 8], [8, 11], [6, 13], [3, 13], [2, 11]]] },
  'c': { advance: 12, strokes: [[[8, 6], [6, 4], [3, 4], [2, 6], [2, 11], [3, 13], [6, 13], [8, 11]]] },
  'd': { advance: 12, strokes: [[[8, 0], [8, 14]], [[2, 7], [3, 5], [6, 5], [8, 7], [8, 11], [6, 13], [3, 13], [2, 11]]] },
  'e': { advance: 12, strokes: [[[2, 8], [8, 8]], [[8, 8], [8, 6], [6, 4], [3, 4], [2, 6], [2, 10], [4, 13], [7, 13], [8, 11]]] },
  'g': { advance: 12, strokes: [[[3, 5], [6, 4], [8, 6], [8, 11], [6, 13], [3, 13], [2, 11], [2, 7], [3, 5]], [[8, 11], [8, 15], [6, 18], [3, 18], [2, 16]]] },
  'i': { advance: 12, strokes: [[[5, 4], [5, 14]]], dots: [[5, 1.2, 1.0]] },
  'l': { advance: 12, strokes: [[[3, 0], [3, 14]]] },
  'n': { advance: 12, strokes: [[[2, 14], [2, 5], [4, 4], [6, 5], [8, 7], [8, 14]]] },
  'o': { advance: 12, strokes: [[[3, 5], [6, 4], [8, 6], [8, 11], [6, 13], [3, 13], [2, 11], [2, 7], [3, 5]]] },
  'p': { advance: 12, strokes: [[[2, 4], [2, 18]], [[2, 9], [4, 6], [7, 6], [8, 8], [8, 11], [6, 13], [3, 13], [2, 11]]] },
  'r': { advance: 12, strokes: [[[2, 14], [2, 5], [4, 4], [6, 5], [7, 7]]] },
  's': { advance: 12, strokes: [[[8, 6], [6, 4], [3, 4], [2, 6], [2, 8], [3, 10], [6, 10], [8, 12], [8, 13], [6, 14], [3, 14], [2, 12]]] },
  't': { advance: 12, strokes: [[[5, 0], [5, 14]], [[2, 5], [8, 5]], [[5, 14], [7, 14]]] },
  'u': { advance: 12, strokes: [[[2, 5], [2, 11], [3, 13], [6, 13], [8, 11], [8, 5]], [[8, 5], [8, 14]]] },
  'v': { advance: 12, strokes: [[[2, 5], [5, 14], [8, 5]]] },
  'w': { advance: 12, strokes: [[[2, 5], [3.5, 13], [5, 9], [6.5, 13], [8, 5]]] },
  'x': { advance: 12, strokes: [[[2, 4], [8, 14]], [[8, 4], [2, 14]]] },
  'y': { advance: 12, strokes: [[[2, 5], [5, 14], [9, 5]], [[5, 14], [4, 18], [7, 18]]] },
  '.': { advance: 6, strokes: [], dots: [[3, 13, 1.0]] },
  '—': { advance: 12, strokes: [[[0, 7], [10, 7]]] },
  '•': { advance: 8, strokes: [], dots: [[4, 7, 1.8]] },
  '/': { advance: 10, strokes: [[[7, 0], [3, 14]]] },
  '=': { advance: 12, strokes: [[[1, 5], [9, 5]], [[1, 9], [9, 9]]] },
  '(': { advance: 8, strokes: [[[7, 0], [4, 2], [3, 7], [4, 12], [7, 14]]] },
  ')': { advance: 8, strokes: [[[2, 0], [5, 2], [6, 7], [5, 12], [2, 14]]] },
  ' ': { advance: 6, strokes: [] },
};

function glyphOf(ch: string): Glyph {
  const g = FONT[ch];
  if (!g) throw new Error(`no glyph for character ${JSON.stringify(ch)}`);
  return g;
}

function measureUnits(text: string): number {
  let total = 0;
  for (const ch of text) total += glyphOf(ch).advance;
  return total;
}

// Draw one glyph with its left edge at x0 (final px), baseline at baselineY.
// `size` is the cap height in final pixels.
function drawGlyph(ch: string, x0: number, baselineY: number, size: number, c: RGB): void {
  const g = glyphOf(ch);
  const scale = size / 14;
  const width = size * 0.16;
  for (const stroke of g.strokes) {
    for (let i = 0; i + 1 < stroke.length; i++) {
      const [px1, py1] = stroke[i];
      const [px2, py2] = stroke[i + 1];
      drawLine(
        x0 + px1 * scale,
        baselineY + (py1 - 14) * scale,
        x0 + px2 * scale,
        baselineY + (py2 - 14) * scale,
        width,
        c,
      );
    }
  }
  for (const [dx, dy, dr] of g.dots ?? []) {
    fillCircle(x0 + dx * scale, baselineY + (dy - 14) * scale, dr * scale, c);
  }
}

// Draw text centred on cx (or left-aligned at cx when align is 'left').
function drawText(text: string, cx: number, baselineY: number, size: number, c: RGB, align: 'center' | 'left' = 'center'): void {
  const width = (measureUnits(text) * size) / 14;
  let cursor = align === 'center' ? cx - width / 2 : cx;
  for (const ch of text) {
    drawGlyph(ch, cursor, baselineY, size, c);
    cursor += (glyphOf(ch).advance * size) / 14;
  }
}

// Same as drawText, but shrink the font until the text fits maxWidth.
function fitText(text: string, cx: number, baselineY: number, maxSize: number, maxWidth: number, c: RGB): number {
  const units = measureUnits(text);
  const size = Math.min(maxSize, (maxWidth * 14) / units);
  drawText(text, cx, baselineY, size, c);
  return size;
}

// ---------------------------------------------------------------------------
// Poster layout (all coordinates in final 1024x1024 pixels)
// ---------------------------------------------------------------------------

// Staff: five lines, 30 px apart. The bottom line is E4; every diatonic step
// is half the line spacing (15 px).
const STAFF_TOP = 400;
const STAFF_GAP = 30;
const STAFF_LEFT = 150;
const STAFF_RIGHT = 920;
const E4_Y = STAFF_TOP + 4 * STAFF_GAP; // 520, bottom line
const STEP_Y = STAFF_GAP / 2; // 15 px per diatonic step
const NOTE_X0 = 330;
const NOTE_DX = 78;

function pitchToY(note: string): number {
  const letter = note[0];
  const octave = parseInt(note[1], 10);
  const diatonic: Record<string, number> = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };
  const steps = (octave - 4) * 7 + (diatonic[letter] - 2);
  return E4_Y - steps * STEP_Y;
}

function drawTrebleClef(cx: number, gLineY: number): void {
  // Main sweep: a gentle S-curve from above the staff, through the spiral
  // centre, down to a tail below the staff.
  const sweep: [number, number][] = [
    [cx + 19, gLineY - 138], [cx + 11, gLineY - 110], [cx + 3, gLineY - 70],
    [cx - 3, gLineY - 35], [cx, gLineY], [cx + 5, gLineY + 35],
    [cx + 9, gLineY + 70], [cx + 3, gLineY + 102], [cx - 7, gLineY + 122],
  ];
  drawPolyline(sweep, 7, INK);
  // Top hook: a small curl at the top of the sweep.
  drawPolyline(
    [[cx + 19, gLineY - 138], [cx + 28, gLineY - 149], [cx + 36, gLineY - 142], [cx + 33, gLineY - 130]],
    6, INK,
  );
  // The G spiral: 2.25 turns around the G line, drawn as a sampled curve.
  const spiral: [number, number][] = [];
  const turns = 2.25 * Math.PI * 2;
  for (let t = 0; t <= turns; t += 0.22) {
    const r = 5 + (t / turns) * 25;
    const a = t + 1.2;
    spiral.push([cx + r * Math.cos(a), gLineY + r * Math.sin(a) * 0.95]);
  }
  drawPolyline(spiral, 6, INK);
  // Bottom tail hook.
  drawPolyline(
    [[cx - 7, gLineY + 122], [cx - 15, gLineY + 130], [cx - 13, gLineY + 138], [cx - 3, gLineY + 136]],
    6, INK,
  );
}

function drawNote(x: number, y: number, stemDown: boolean): void {
  // Tilted filled head, then a stem on the correct side.
  fillEllipse(x, y, 15, 11, -0.314, INK);
  const stemX = stemDown ? x - 13 : x + 13;
  const stemEnd = stemDown ? y + 100 : y - 100;
  drawLine(stemX, y, stemX, stemEnd, 3.5, INK);
}

function drawPoster(notes: string[], beats: number[]): void {
  fillAll(NAVY);
  // Double frame: gold outside, soft navy inside.
  drawLine(16, 16, 1008, 16, 3, GOLD);
  drawLine(16, 1008, 1008, 1008, 3, GOLD);
  drawLine(16, 16, 16, 1008, 3, GOLD);
  drawLine(1008, 16, 1008, 1008, 3, GOLD);
  drawLine(28, 28, 996, 28, 1.5, NAVY_SOFT);
  drawLine(28, 996, 996, 996, 1.5, NAVY_SOFT);
  drawLine(28, 28, 28, 996, 1.5, NAVY_SOFT);
  drawLine(996, 28, 996, 996, 1.5, NAVY_SOFT);

  // Gold badge with the Melody No., centred at the top.
  fillRoundRect(332, 56, 360, 150, 20, GOLD);
  drawText('MELODY No.', 512, 92, 22, NAVY);
  drawText(String(MELODY_NO), 512, 192, 88, NAVY);

  // Ivory staff panel.
  fillRoundRect(64, 240, 896, 500, 24, IVORY);
  for (let i = 0; i < 5; i++) {
    const y = STAFF_TOP + i * STAFF_GAP;
    drawLine(STAFF_LEFT, y, STAFF_RIGHT, y, 2.5, INK);
  }
  drawTrebleClef(203, STAFF_TOP + 3 * STAFF_GAP); // spiral centred on the G4 line
  for (let i = 0; i < 8; i++) {
    const x = NOTE_X0 + i * NOTE_DX;
    const y = pitchToY(notes[i]);
    const stemDown = y < STAFF_TOP + 2 * STAFF_GAP; // above the middle line
    drawNote(x, y, stemDown);
  }
  // Divider, then note names and beat labels under each note.
  drawLine(120, 570, 904, 570, 1.5, [206, 196, 168]);
  for (let i = 0; i < 8; i++) {
    const x = NOTE_X0 + i * NOTE_DX;
    drawText(notes[i], x, 600, 26, INK);
    const half = beats[i] === 0.5;
    drawText(half ? '1/2' : '1', x, 638, 24, half ? GOLD_DEEP : INK);
  }
  // Tempo strip at the bottom of the panel.
  fillRoundRect(96, 672, 832, 44, 12, [238, 230, 205]);
  drawText('1 BEAT = 0.45 S  •  TOTAL 5.5 BEATS (2.475 S)', 512, 700, 18, INK);

  // Footer: two lines, agent id + full wallet address.
  fitText(`${AGENT_ID} — SYMPHONY Prelude • Melody No. ${MELODY_NO}`, 512, 826, 30, 940, IVORY);
  fitText(WALLET_EIP55, 512, 882, 28, 940, GOLD);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main(): void {
  const hash = keccak256(hexToBytes(WALLET_HEX));
  const hashHex = hexOf(hash);
  if (hashHex !== EXPECTED_HASH) {
    throw new Error(`keccak mismatch: got ${hashHex}, expected ${EXPECTED_HASH}`);
  }
  const { notes, beats } = deriveMelody(hash);
  for (let i = 0; i < 8; i++) {
    if (notes[i] !== EXPECTED_NOTES[i] || beats[i] !== EXPECTED_BEATS[i]) {
      throw new Error(
        `melody mismatch at ${i}: got ${notes[i]} ${beats[i]}, expected ${EXPECTED_NOTES[i]} ${EXPECTED_BEATS[i]}`,
      );
    }
  }
  drawPoster(notes, beats);
  const rgb = downsample();
  const png = encodePNG(W, H, rgb);
  mkdirSync('/output', { recursive: true });
  writeFileSync(OUTPUT_PATH, png);
  const sha = createHash('sha256').update(png).digest('hex');
  console.log(`keccak: ${hashHex}`);
  console.log(`notes:  ${notes.join(' ')}`);
  console.log(`beats:  ${beats.join(' ')}`);
  console.log(`wrote ${OUTPUT_PATH}: ${W}x${H}, ${png.length} bytes, sha256 ${sha}`);
}

main();
