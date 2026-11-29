import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { deflateSync } from 'node:zlib';

// ============================================================================
// 1. KONSTANTA TERVERIFIKASI (SYMPHONY PRELUDE & IDENTITAS PESERTA)
// ============================================================================
const WALLET_EIP55 = '0xE1F0379D23542E54e387d28811490a9bD8b33772';
const EXPECTED_HASH =
  '3a20fe539ed3368dc0d1b2e71895a8244e9f26f4df481921dbdd36d3e35a47de';
const MELODY_NO = 367;
const AGENT_ID = 'ZEC3ON.AI';
const OUTPUT_PATH = '/output/entry.png';

const SCALE = ['C4', 'D4', 'E4', 'G4', 'A4', 'C5', 'D5', 'E5', 'G5', 'A5'] as const;
type NoteName = (typeof SCALE)[number];

type DerivedNote = {
  name: NoteName;
  beats: 0.5 | 1;
  beatLabel: '1/2' | '1';
};

// ============================================================================
// 2. KECCAK-256 & DERIVASI MELODI DETERMINISTIK
// ============================================================================
const KECCAK_RC: readonly bigint[] = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];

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
  const shift = BigInt(n);
  return ((x << shift) | (x >> (64n - shift))) & MASK64;
}

function keccak256(input: Uint8Array): Uint8Array {
  const rate = 136; // 1088 bits
  const state = new BigInt64Array(25);

  const blockCount = Math.floor(input.length / rate) + 1;
  const padded = new Uint8Array(blockCount * rate);
  padded.set(input);
  padded[input.length] = 0x01; // Ethereum Keccak-256 domain padding
  padded[padded.length - 1] |= 0x80;

  for (let offset = 0; offset < padded.length; offset += rate) {
    for (let i = 0; i < 17; i += 1) {
      let lane = 0n;
      for (let b = 0; b < 8; b += 1) {
        lane |= BigInt(padded[offset + i * 8 + b]) << BigInt(b * 8);
      }
      state[i] = BigInt.asIntN(64, (BigInt.asUintN(64, state[i]) ^ lane) & MASK64);
    }

    for (let round = 0; round < 24; round += 1) {
      const c = new Array<bigint>(5);
      for (let x = 0; x < 5; x += 1) {
        c[x] =
          BigInt.asUintN(64, state[x]) ^
          BigInt.asUintN(64, state[x + 5]) ^
          BigInt.asUintN(64, state[x + 10]) ^
          BigInt.asUintN(64, state[x + 15]) ^
          BigInt.asUintN(64, state[x + 20]);
      }

      const d = new Array<bigint>(5);
      for (let x = 0; x < 5; x += 1) {
        d[x] = c[(x + 4) % 5] ^ rotl64(c[(x + 1) % 5], 1);
      }

      const bArr = new Array<bigint>(25).fill(0n);
      for (let x = 0; x < 5; x += 1) {
        for (let y = 0; y < 5; y += 1) {
          const idx = x + 5 * y;
          const v = (BigInt.asUintN(64, state[idx]) ^ d[x]) & MASK64;
          const newX = y;
          const newY = (2 * x + 3 * y) % 5;
          bArr[newX + 5 * newY] = rotl64(v, KECCAK_ROT[idx]);
        }
      }

      for (let x = 0; x < 5; x += 1) {
        for (let y = 0; y < 5; y += 1) {
          const idx = x + 5 * y;
          const v =
            bArr[idx] ^
            ((~bArr[((x + 1) % 5) + 5 * y] & MASK64) & bArr[((x + 2) % 5) + 5 * y]);
          state[idx] = BigInt.asIntN(64, v);
        }
      }

      state[0] = BigInt.asIntN(
        64,
        (BigInt.asUintN(64, state[0]) ^ KECCAK_RC[round]) & MASK64,
      );
    }
  }

  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i += 1) {
    const lane = BigInt.asUintN(64, state[i]);
    for (let b = 0; b < 8; b += 1) {
      out[i * 8 + b] = Number((lane >> BigInt(b * 8)) & 0xffn);
    }
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0) {
    throw new Error('Invalid hex length');
  }
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function deriveAndVerifyMelody(): DerivedNote[] {
  const addressBytes = hexToBytes(WALLET_EIP55);
  if (addressBytes.length !== 20) {
    throw new Error('Wallet address must be 20 bytes');
  }
  const hash = keccak256(addressBytes);
  const hashHex = bytesToHex(hash);
  if (hashHex !== EXPECTED_HASH) {
    throw new Error(`Keccak-256 mismatch: got ${hashHex}, expected ${EXPECTED_HASH}`);
  }

  const notes: DerivedNote[] = [];
  for (let i = 0; i < 8; i += 1) {
    const noteName = SCALE[hash[i] % 10];
    const isEighth = hash[8 + i] % 2 === 0;
    notes.push({
      name: noteName,
      beats: isEighth ? 0.5 : 1,
      beatLabel: isEighth ? '1/2' : '1',
    });
  }
  return notes;
}

// ============================================================================
// 3. ENGINE GRAFIS VEKTOR ANTI-ALIASED (ANALYTIC SDF SUBPIXEL COVERAGE)
// ============================================================================
type RGB = readonly [number, number, number];

const W = 1024;
const H = 1024;
const fb = new Uint8Array(W * H * 3);

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function blendPixel(x: number, y: number, color: RGB, alpha: number): void {
  if (alpha <= 0 || x < 0 || x >= W || y < 0 || y >= H) return;
  const a = alpha >= 1 ? 1 : alpha;
  const idx = (y * W + x) * 3;
  const inv = 1 - a;
  fb[idx] = Math.round(fb[idx] * inv + color[0] * a);
  fb[idx + 1] = Math.round(fb[idx + 1] * inv + color[1] * a);
  fb[idx + 2] = Math.round(fb[idx + 2] * inv + color[2] * a);
}

function fillSolidRect(x: number, y: number, w: number, h: number, color: RGB): void {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(W, Math.ceil(x + w));
  const y1 = Math.min(H, Math.ceil(y + h));
  for (let py = y0; py < y1; py += 1) {
    for (let px = x0; px < x1; px += 1) {
      const idx = (py * W + px) * 3;
      fb[idx] = color[0];
      fb[idx + 1] = color[1];
      fb[idx + 2] = color[2];
    }
  }
}

function sdRoundedBox(
  px: number,
  py: number,
  cx: number,
  cy: number,
  hx: number,
  hy: number,
  r: number,
): number {
  const qx = Math.abs(px - cx) - (hx - r);
  const qy = Math.abs(py - cy) - (hy - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

function fillRoundedRect(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  color: RGB,
  alpha = 1,
): void {
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const hx = w * 0.5;
  const hy = h * 0.5;
  const x0 = Math.max(0, Math.floor(x - 2));
  const y0 = Math.max(0, Math.floor(y - 2));
  const x1 = Math.min(W - 1, Math.ceil(x + w + 2));
  const y1 = Math.min(H - 1, Math.ceil(y + h + 2));

  for (let py = y0; py <= y1; py += 1) {
    for (let px = x0; px <= x1; px += 1) {
      const d = sdRoundedBox(px + 0.5, py + 0.5, cx, cy, hx, hy, r);
      const cov = clamp(0.5 - d, 0, 1);
      if (cov > 0) blendPixel(px, py, color, cov * alpha);
    }
  }
}

function strokeRoundedRect(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  thickness: number,
  color: RGB,
  alpha = 1,
): void {
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const hx = w * 0.5;
  const hy = h * 0.5;
  const halfT = thickness * 0.5;
  const pad = Math.ceil(halfT + 2);
  const x0 = Math.max(0, Math.floor(x - pad));
  const y0 = Math.max(0, Math.floor(y - pad));
  const x1 = Math.min(W - 1, Math.ceil(x + w + pad));
  const y1 = Math.min(H - 1, Math.ceil(y + h + pad));

  for (let py = y0; py <= y1; py += 1) {
    for (let px = x0; px <= x1; px += 1) {
      const d = Math.abs(sdRoundedBox(px + 0.5, py + 0.5, cx, cy, hx, hy, r)) - halfT;
      const cov = clamp(0.5 - d, 0, 1);
      if (cov > 0) blendPixel(px, py, color, cov * alpha);
    }
  }
}

function drawCapsule(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  radius: number,
  color: RGB,
  alpha = 1,
): void {
  const pad = Math.ceil(radius + 2);
  const x0 = Math.max(0, Math.floor(Math.min(x1, x2) - pad));
  const y0 = Math.max(0, Math.floor(Math.min(y1, y2) - pad));
  const xMax = Math.min(W - 1, Math.ceil(Math.max(x1, x2) + pad));
  const yMax = Math.min(H - 1, Math.ceil(Math.max(y1, y2) + pad));

  const vx = x2 - x1;
  const vy = y2 - y1;
  const lenSq = vx * vx + vy * vy;

  for (let py = y0; py <= yMax; py += 1) {
    for (let px = x0; px <= xMax; px += 1) {
      const wx = px + 0.5 - x1;
      const wy = py + 0.5 - y1;
      const t = lenSq > 0 ? clamp((wx * vx + wy * vy) / lenSq, 0, 1) : 0;
      const dist = Math.hypot(wx - t * vx, wy - t * vy) - radius;
      const cov = clamp(0.5 - dist, 0, 1);
      if (cov > 0) blendPixel(px, py, color, cov * alpha);
    }
  }
}

function drawCircle(
  cx: number,
  cy: number,
  radius: number,
  color: RGB,
  alpha = 1,
): void {
  const pad = Math.ceil(radius + 2);
  const x0 = Math.max(0, Math.floor(cx - pad));
  const y0 = Math.max(0, Math.floor(cy - pad));
  const x1 = Math.min(W - 1, Math.ceil(cx + pad));
  const y1 = Math.min(H - 1, Math.ceil(cy + pad));

  for (let py = y0; py <= y1; py += 1) {
    for (let px = x0; px <= x1; px += 1) {
      const dist = Math.hypot(px + 0.5 - cx, py + 0.5 - cy) - radius;
      const cov = clamp(0.5 - dist, 0, 1);
      if (cov > 0) blendPixel(px, py, color, cov * alpha);
    }
  }
}

function drawArc(
  cx: number,
  cy: number,
  radius: number,
  startDeg: number,
  endDeg: number,
  strokeRadius: number,
  color: RGB,
  alpha = 1,
): void {
  const pad = Math.ceil(radius + strokeRadius + 2);
  const x0 = Math.max(0, Math.floor(cx - pad));
  const y0 = Math.max(0, Math.floor(cy - pad));
  const x1 = Math.min(W - 1, Math.ceil(cx + pad));
  const y1 = Math.min(H - 1, Math.ceil(cy + pad));

  const sweep = endDeg >= startDeg ? endDeg - startDeg : endDeg - startDeg + 360;
  const sRad = (startDeg * Math.PI) / 180;
  const eRad = (endDeg * Math.PI) / 180;
  const sx = cx + radius * Math.cos(sRad);
  const sy = cy + radius * Math.sin(sRad);
  const ex = cx + radius * Math.cos(eRad);
  const ey = cy + radius * Math.sin(eRad);

  for (let py = y0; py <= y1; py += 1) {
    for (let px = x0; px <= x1; px += 1) {
      const dx = px + 0.5 - cx;
      const dy = py + 0.5 - cy;
      const angDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
      const rel = (((angDeg - startDeg) % 360) + 360) % 360;

      let d: number;
      if (rel <= sweep) {
        d = Math.abs(Math.hypot(dx, dy) - radius) - strokeRadius;
      } else {
        const dStart = Math.hypot(px + 0.5 - sx, py + 0.5 - sy);
        const dEnd = Math.hypot(px + 0.5 - ex, py + 0.5 - ey);
        d = Math.min(dStart, dEnd) - strokeRadius;
      }

      const cov = clamp(0.5 - d, 0, 1);
      if (cov > 0) blendPixel(px, py, color, cov * alpha);
    }
  }
}

function drawTiltedEllipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angleDeg: number,
  color: RGB,
): void {
  const rad = (angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const bound = Math.ceil(Math.max(rx, ry) + 2);
  const x0 = Math.max(0, Math.floor(cx - bound));
  const y0 = Math.max(0, Math.floor(cy - bound));
  const x1 = Math.min(W - 1, Math.ceil(cx + bound));
  const y1 = Math.min(H - 1, Math.ceil(cy + bound));
  const minR = Math.min(rx, ry);

  for (let py = y0; py <= y1; py += 1) {
    for (let px = x0; px <= x1; px += 1) {
      const dx = px + 0.5 - cx;
      const dy = py + 0.5 - cy;
      const lx = dx * cosA + dy * sinA;
      const ly = -dx * sinA + dy * cosA;
      const norm = Math.hypot(lx / rx, ly / ry);
      const approxDist = (norm - 1) * minR;
      const cov = clamp(0.5 - approxDist, 0, 1);
      if (cov > 0) blendPixel(px, py, color, cov);
    }
  }
}

function drawCubicBezier(
  p0: readonly [number, number],
  p1: readonly [number, number],
  p2: readonly [number, number],
  p3: readonly [number, number],
  rStart: number,
  rEnd: number,
  color: RGB,
  steps = 36,
): void {
  let prevX = p0[0];
  let prevY = p0[1];
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const mt = 1 - t;
    const x =
      mt * mt * mt * p0[0] +
      3 * mt * mt * t * p1[0] +
      3 * mt * t * t * p2[0] +
      t * t * t * p3[0];
    const y =
      mt * mt * mt * p0[1] +
      3 * mt * mt * t * p1[1] +
      3 * mt * t * t * p2[1] +
      t * t * t * p3[1];
    const r = rStart + (rEnd - rStart) * t;
    drawCapsule(prevX, prevY, x, y, r, color);
    prevX = x;
    prevY = y;
  }
}

// ============================================================================
// 4. TIPOGRAFI VEKTOR GEOMETRIS (ANTI-ALIASED, MENDUKUNG EIP-55 CHECKSUM)
// ============================================================================
type StrokeOp =
  | { kind: 'L'; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'A'; cx: number; cy: number; r: number; start: number; end: number };

type VectorGlyph = {
  advance: number;
  ops: readonly StrokeOp[];
};

const L = (x1: number, y1: number, x2: number, y2: number): StrokeOp => ({
  kind: 'L',
  x1,
  y1,
  x2,
  y2,
});

const A = (
  cx: number,
  cy: number,
  r: number,
  start: number,
  end: number,
): StrokeOp => ({
  kind: 'A',
  cx,
  cy,
  r,
  start,
  end,
});

const GLYPHS: Record<string, VectorGlyph> = {
  ' ': { advance: 0.42, ops: [] },
  '.': { advance: 0.32, ops: [A(0.16, 0.86, 0.03, 0, 360)] },
  ':': {
    advance: 0.34,
    ops: [A(0.17, 0.36, 0.03, 0, 360), A(0.17, 0.74, 0.03, 0, 360)],
  },
  '-': { advance: 0.56, ops: [L(0.14, 0.52, 0.42, 0.52)] },
  '=': {
    advance: 0.62,
    ops: [L(0.14, 0.40, 0.48, 0.40), L(0.14, 0.62, 0.48, 0.62)],
  },
  '/': { advance: 0.54, ops: [L(0.42, 0.12, 0.12, 0.90)] },
  '(': { advance: 0.44, ops: [A(0.42, 0.50, 0.42, 125, 235)] },
  ')': { advance: 0.44, ops: [A(0.02, 0.50, 0.42, -55, 55)] },
  '#': {
    advance: 0.72,
    ops: [
      L(0.28, 0.14, 0.22, 0.88),
      L(0.50, 0.14, 0.44, 0.88),
      L(0.12, 0.38, 0.60, 0.38),
      L(0.10, 0.64, 0.58, 0.64),
    ],
  },
  '•': { advance: 0.44, ops: [A(0.22, 0.52, 0.055, 0, 360)] },

  // Digits 0-9
  '0': {
    advance: 0.68,
    ops: [
      A(0.34, 0.32, 0.22, 180, 360),
      L(0.56, 0.32, 0.56, 0.68),
      A(0.34, 0.68, 0.22, 0, 180),
      L(0.12, 0.68, 0.12, 0.32),
      A(0.34, 0.50, 0.02, 0, 360),
    ],
  },
  '1': {
    advance: 0.56,
    ops: [
      L(0.16, 0.24, 0.32, 0.10),
      L(0.32, 0.10, 0.32, 0.90),
      L(0.14, 0.90, 0.48, 0.90),
    ],
  },
  '2': {
    advance: 0.66,
    ops: [
      A(0.33, 0.32, 0.21, 190, 395),
      L(0.51, 0.44, 0.12, 0.90),
      L(0.12, 0.90, 0.56, 0.90),
    ],
  },
  '3': {
    advance: 0.66,
    ops: [
      A(0.32, 0.30, 0.20, 200, 450),
      A(0.32, 0.70, 0.21, -90, 165),
    ],
  },
  '4': {
    advance: 0.68,
    ops: [
      L(0.46, 0.90, 0.46, 0.10),
      L(0.46, 0.10, 0.10, 0.64),
      L(0.10, 0.64, 0.58, 0.64),
    ],
  },
  '5': {
    advance: 0.66,
    ops: [
      L(0.52, 0.10, 0.14, 0.10),
      L(0.14, 0.10, 0.13, 0.46),
      L(0.13, 0.46, 0.20, 0.46),
      A(0.33, 0.67, 0.22, -125, 160),
    ],
  },
  '6': {
    advance: 0.68,
    ops: [
      A(0.35, 0.32, 0.22, 180, 335),
      L(0.13, 0.32, 0.13, 0.68),
      A(0.34, 0.68, 0.21, 0, 360),
    ],
  },
  '7': {
    advance: 0.64,
    ops: [L(0.12, 0.10, 0.54, 0.10), L(0.54, 0.10, 0.24, 0.90)],
  },
  '8': {
    advance: 0.68,
    ops: [A(0.34, 0.30, 0.20, 0, 360), A(0.34, 0.70, 0.21, 0, 360)],
  },
  '9': {
    advance: 0.68,
    ops: [
      A(0.34, 0.32, 0.21, 0, 360),
      L(0.55, 0.32, 0.55, 0.68),
      A(0.33, 0.68, 0.22, 0, 155),
    ],
  },

  // Uppercase A-Z
  A: {
    advance: 0.72,
    ops: [
      L(0.10, 0.90, 0.36, 0.10),
      L(0.36, 0.10, 0.62, 0.90),
      L(0.19, 0.64, 0.53, 0.64),
    ],
  },
  B: {
    advance: 0.68,
    ops: [
      L(0.14, 0.10, 0.14, 0.90),
      L(0.14, 0.10, 0.38, 0.10),
      A(0.38, 0.30, 0.20, -90, 90),
      L(0.14, 0.50, 0.40, 0.50),
      A(0.40, 0.70, 0.20, -90, 90),
      L(0.14, 0.90, 0.40, 0.90),
    ],
  },
  C: {
    advance: 0.70,
    ops: [A(0.44, 0.50, 0.34, 52, 308)],
  },
  D: {
    advance: 0.72,
    ops: [
      L(0.14, 0.10, 0.14, 0.90),
      L(0.14, 0.10, 0.32, 0.10),
      A(0.32, 0.50, 0.40, -90, 90),
      L(0.14, 0.90, 0.32, 0.90),
    ],
  },
  E: {
    advance: 0.62,
    ops: [
      L(0.14, 0.10, 0.14, 0.90),
      L(0.14, 0.10, 0.52, 0.10),
      L(0.14, 0.50, 0.46, 0.50),
      L(0.14, 0.90, 0.52, 0.90),
    ],
  },
  F: {
    advance: 0.60,
    ops: [
      L(0.14, 0.10, 0.14, 0.90),
      L(0.14, 0.10, 0.50, 0.10),
      L(0.14, 0.50, 0.44, 0.50),
    ],
  },
  G: {
    advance: 0.74,
    ops: [
      A(0.44, 0.50, 0.34, 42, 315),
      L(0.44, 0.54, 0.66, 0.54),
      L(0.66, 0.54, 0.66, 0.86),
    ],
  },
  H: {
    advance: 0.70,
    ops: [
      L(0.14, 0.10, 0.14, 0.90),
      L(0.56, 0.10, 0.56, 0.90),
      L(0.14, 0.50, 0.56, 0.50),
    ],
  },
  I: {
    advance: 0.44,
    ops: [
      L(0.12, 0.10, 0.32, 0.10),
      L(0.22, 0.10, 0.22, 0.90),
      L(0.12, 0.90, 0.32, 0.90),
    ],
  },
  J: {
    advance: 0.60,
    ops: [
      L(0.46, 0.10, 0.46, 0.70),
      A(0.28, 0.70, 0.18, 0, 175),
    ],
  },
  K: {
    advance: 0.68,
    ops: [
      L(0.14, 0.10, 0.14, 0.90),
      L(0.56, 0.10, 0.16, 0.52),
      L(0.26, 0.44, 0.58, 0.90),
    ],
  },
  L: {
    advance: 0.58,
    ops: [L(0.14, 0.10, 0.14, 0.90), L(0.14, 0.90, 0.50, 0.90)],
  },
  M: {
    advance: 0.84,
    ops: [
      L(0.12, 0.90, 0.12, 0.10),
      L(0.12, 0.10, 0.42, 0.62),
      L(0.42, 0.62, 0.72, 0.10),
      L(0.72, 0.10, 0.72, 0.90),
    ],
  },
  N: {
    advance: 0.72,
    ops: [
      L(0.14, 0.90, 0.14, 0.10),
      L(0.14, 0.10, 0.58, 0.90),
      L(0.58, 0.90, 0.58, 0.10),
    ],
  },
  O: {
    advance: 0.78,
    ops: [A(0.39, 0.50, 0.34, 0, 360)],
  },
  P: {
    advance: 0.66,
    ops: [
      L(0.14, 0.10, 0.14, 0.90),
      L(0.14, 0.10, 0.36, 0.10),
      A(0.36, 0.31, 0.21, -90, 90),
      L(0.14, 0.52, 0.36, 0.52),
    ],
  },
  Q: {
    advance: 0.78,
    ops: [A(0.39, 0.50, 0.34, 0, 360), L(0.48, 0.66, 0.70, 0.92)],
  },
  R: {
    advance: 0.68,
    ops: [
      L(0.14, 0.10, 0.14, 0.90),
      L(0.14, 0.10, 0.36, 0.10),
      A(0.36, 0.31, 0.21, -90, 90),
      L(0.14, 0.52, 0.36, 0.52),
      L(0.36, 0.52, 0.58, 0.90),
    ],
  },
  S: {
    advance: 0.66,
    ops: [
      A(0.34, 0.30, 0.20, 100, 335),
      A(0.33, 0.70, 0.20, -80, 155),
    ],
  },
  T: {
    advance: 0.64,
    ops: [L(0.08, 0.10, 0.56, 0.10), L(0.32, 0.10, 0.32, 0.90)],
  },
  U: {
    advance: 0.72,
    ops: [
      L(0.14, 0.10, 0.14, 0.66),
      A(0.36, 0.66, 0.22, 0, 180),
      L(0.58, 0.66, 0.58, 0.10),
    ],
  },
  V: {
    advance: 0.70,
    ops: [L(0.10, 0.10, 0.35, 0.90), L(0.35, 0.90, 0.60, 0.10)],
  },
  W: {
    advance: 0.90,
    ops: [
      L(0.10, 0.10, 0.26, 0.90),
      L(0.26, 0.90, 0.45, 0.36),
      L(0.45, 0.36, 0.64, 0.90),
      L(0.64, 0.90, 0.80, 0.10),
    ],
  },
  X: {
    advance: 0.68,
    ops: [L(0.12, 0.10, 0.56, 0.90), L(0.56, 0.10, 0.12, 0.90)],
  },
  Y: {
    advance: 0.68,
    ops: [
      L(0.10, 0.10, 0.34, 0.52),
      L(0.58, 0.10, 0.34, 0.52),
      L(0.34, 0.52, 0.34, 0.90),
    ],
  },
  Z: {
    advance: 0.66,
    ops: [
      L(0.12, 0.10, 0.54, 0.10),
      L(0.54, 0.10, 0.12, 0.90),
      L(0.12, 0.90, 0.54, 0.90),
    ],
  },

  // Lowercase glyphs (untuk EIP-55 wallet address checksum: x, a, b, c, d, e, f)
  x: {
    advance: 0.56,
    ops: [L(0.12, 0.38, 0.44, 0.90), L(0.44, 0.38, 0.12, 0.90)],
  },
  a: {
    advance: 0.58,
    ops: [
      A(0.30, 0.48, 0.16, 200, 360),
      L(0.46, 0.48, 0.46, 0.90),
      A(0.28, 0.72, 0.18, 0, 360),
    ],
  },
  b: {
    advance: 0.60,
    ops: [L(0.14, 0.12, 0.14, 0.90), A(0.33, 0.68, 0.20, 0, 360)],
  },
  c: {
    advance: 0.54,
    ops: [A(0.34, 0.66, 0.22, 48, 312)],
  },
  d: {
    advance: 0.60,
    ops: [L(0.48, 0.12, 0.48, 0.90), A(0.29, 0.68, 0.20, 0, 360)],
  },
  e: {
    advance: 0.58,
    ops: [
      L(0.12, 0.64, 0.48, 0.64),
      A(0.30, 0.66, 0.21, 45, 360),
    ],
  },
  f: {
    advance: 0.46,
    ops: [
      A(0.36, 0.24, 0.14, 180, 325),
      L(0.22, 0.24, 0.22, 0.90),
      L(0.10, 0.46, 0.38, 0.46),
    ],
  },
};

function measureText(text: string, size: number, tracking: number): number {
  let width = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const glyph = GLYPHS[ch] ?? GLYPHS[ch.toUpperCase()] ?? GLYPHS[' '];
    width += glyph.advance * size;
    if (i < text.length - 1) width += tracking;
  }
  return width;
}

function drawText(
  text: string,
  x: number,
  y: number,
  size: number,
  strokeWidth: number,
  color: RGB,
  align: 'left' | 'center' | 'right' = 'left',
  tracking = 0,
): void {
  const totalWidth = measureText(text, size, tracking);
  let cursorX = x;
  if (align === 'center') cursorX = x - totalWidth * 0.5;
  else if (align === 'right') cursorX = x - totalWidth;

  const r = strokeWidth * 0.5;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const glyph = GLYPHS[ch] ?? GLYPHS[ch.toUpperCase()] ?? GLYPHS[' '];
    for (const op of glyph.ops) {
      if (op.kind === 'L') {
        drawCapsule(
          cursorX + op.x1 * size,
          y + op.y1 * size,
          cursorX + op.x2 * size,
          y + op.y2 * size,
          r,
          color,
        );
      } else {
        drawArc(
          cursorX + op.cx * size,
          y + op.cy * size,
          op.r * size,
          op.start,
          op.end,
          r,
          color,
        );
      }
    }
    cursorX += glyph.advance * size + tracking;
  }
}

// ============================================================================
// 5. NOTASI MUSIKAL (TREBLE CLEF AKURAT DI GARIS G4 + 8 NOT)
// ============================================================================
function notePitchY(note: NoteName, staffTop: number, step: number): number {
  // Garis 5 (atas) = F5 -> staffTop
  // Garis 4 = D5 -> staffTop + 1*step
  // Garis 3 = B4 -> staffTop + 2*step
  // Garis 2 = G4 -> staffTop + 3*step
  // Garis 1 (bawah) = E4 -> staffTop + 4*step
  const halfStepOffsets: Record<NoteName, number> = {
    A5: -1.5,
    G5: -0.5,
    E5: 0.5,
    D5: 1.0,
    C5: 1.5,
    A4: 2.5,
    G4: 3.0,
    E4: 4.0,
    D4: 4.5,
    C4: 5.0,
  };
  return staffTop + halfStepOffsets[note] * step;
}

function drawTrebleClef(cx: number, staffTop: number, step: number, color: RGB): void {
  // Garis ke-2 dari bawah (G4) adalah pusat spiral kunci G
  const g4Y = staffTop + 3 * step;
  const f5Y = staffTop;
  const b4Y = staffTop + 2 * step;
  const e4Y = staffTop + 4 * step;

  // 1. Spiral tengah melingkari G4 (line 2) lalu naik ke puncak atas
  drawCubicBezier(
    [cx + 6, g4Y + 1],
    [cx + 22, g4Y - 14],
    [cx + 18, b4Y - 8],
    [cx - 2, b4Y - 4],
    2.4,
    2.8,
    color,
    28,
  );
  drawCubicBezier(
    [cx - 2, b4Y - 4],
    [cx - 24, b4Y + 2],
    [cx - 24, e4Y + 6],
    [cx + 2, e4Y + 6],
    2.8,
    3.0,
    color,
    32,
  );
  drawCubicBezier(
    [cx + 2, e4Y + 6],
    [cx + 28, e4Y + 6],
    [cx + 26, b4Y - 12],
    [cx - 4, staffTop + 0.6 * step],
    3.0,
    2.6,
    color,
    36,
  );
  drawCubicBezier(
    [cx - 4, staffTop + 0.6 * step],
    [cx - 22, f5Y - 0.6 * step],
    [cx - 6, f5Y - 1.65 * step],
    [cx + 6, f5Y - 1.55 * step],
    2.6,
    2.2,
    color,
    32,
  );

  // 2. Batang vertikal utama dari puncak atas hingga kait bawah
  const topX = cx + 6;
  const topY = f5Y - 1.55 * step;
  const botX = cx - 4;
  const botY = e4Y + 1.25 * step;
  drawCapsule(topX, topY, botX, botY, 2.2, color);

  // 3. Kait bawah + titik akhir
  drawCubicBezier(
    [botX, botY],
    [botX - 3, botY + 18],
    [botX - 24, botY + 18],
    [botX - 22, botY + 4],
    2.2,
    2.0,
    color,
    24,
  );
  drawCircle(botX - 21, botY + 2, 4.4, color);
}

function drawEighthFlag(
  stemX: number,
  stemEndY: number,
  stemUp: boolean,
  color: RGB,
): void {
  if (stemUp) {
    drawCubicBezier(
      [stemX, stemEndY],
      [stemX + 6, stemEndY + 14],
      [stemX + 26, stemEndY + 20],
      [stemX + 18, stemEndY + 44],
      2.6,
      1.3,
      color,
      26,
    );
  } else {
    drawCubicBezier(
      [stemX, stemEndY],
      [stemX + 6, stemEndY - 14],
      [stemX + 26, stemEndY - 20],
      [stemX + 18, stemEndY - 44],
      2.6,
      1.3,
      color,
      26,
    );
  }
}

// ============================================================================
// 6. KOMPOSISI POSTER v2 (1024 x 1024)
// ============================================================================
function renderEntry(notes: readonly DerivedNote[]): void {
  // Palet kontras tinggi bergaya SYMPHONY Prelude UI Card
  const BG_DEEP: RGB = [11, 17, 32]; // #0B1120
  const CARD_NAVY: RGB = [18, 27, 51]; // #121B33
  const CARD_BORDER: RGB = [42, 58, 98]; // #2A3A62
  const GOLD_RICH: RGB = [216, 174, 72]; // #D8AE48
  const GOLD_BADGE: RGB = [244, 201, 93]; // #F4C95D
  const GOLD_SOFT: RGB = [235, 198, 102]; // #EBC666
  const TEXT_WHITE: RGB = [248, 250, 252]; // #F8FAFC
  const TEXT_MUTED: RGB = [148, 163, 184]; // #94A3B8
  const TEXT_LIGHT: RGB = [218, 226, 238]; // #DAE2EE

  const SHEET_IVORY: RGB = [250, 247, 240]; // #FAF7F0
  const SHEET_SUB: RGB = [240, 234, 221]; // #F0EADD
  const SHEET_BORDER: RGB = [214, 201, 176]; // #D6C9B0
  const INK_DARK: RGB = [15, 23, 42]; // #0F172A
  const STAFF_LINE: RGB = [71, 85, 105]; // #475569
  const ACCENT_AMBER: RGB = [154, 101, 14]; // #9A650E

  // 1. Latar & Bingkai Utama
  fillSolidRect(0, 0, W, H, BG_DEEP);
  strokeRoundedRect(26, 26, 972, 972, 24, 2.0, GOLD_RICH, 0.85);
  fillRoundedRect(42, 42, 940, 940, 20, CARD_NAVY);
  strokeRoundedRect(42, 42, 940, 940, 20, 1.8, CARD_BORDER);

  // 2. Header: Judul Kiri + Badge Kontras Tinggi "MELODY NO. 367" di Kanan
  drawText('SYMPHONY PRELUDE', 82, 84, 17, 1.8, GOLD_SOFT, 'left', 3.2);
  drawText('YOUR MELODY', 80, 124, 52, 4.8, TEXT_WHITE, 'left', 2.0);
  drawText('ON-CHAIN GENERATIVE SCORE  •  8 NOTES', 82, 194, 15, 1.5, TEXT_MUTED, 'left', 1.4);

  // Badge Kontras Tinggi untuk Nomor Pass 367 (mudah terbaca sekilas)
  const badgeX = 684;
  const badgeY = 78;
  const badgeW = 258;
  const badgeH = 136;
  fillRoundedRect(badgeX, badgeY, badgeW, badgeH, 16, GOLD_BADGE);
  strokeRoundedRect(badgeX + 4, badgeY + 4, badgeW - 8, badgeH - 8, 13, 1.4, BG_DEEP, 0.25);
  drawText(
    'MELODY NO.',
    badgeX + badgeW * 0.5,
    badgeY + 18,
    15,
    1.8,
    BG_DEEP,
    'center',
    2.4,
  );
  drawText(
    String(MELODY_NO),
    badgeX + badgeW * 0.5,
    badgeY + 46,
    66,
    6.4,
    BG_DEEP,
    'center',
    3.0,
  );

  // Garis pemisah header
  drawCapsule(82, 238, 942, 238, 0.8, CARD_BORDER);

  // 3. Panel Pusat: Paranada & 8 Not (Fokus Utama Kanvas)
  const panelX = 82;
  const panelY = 260;
  const panelW = 860;
  const panelH = 492;
  fillRoundedRect(panelX, panelY, panelW, panelH, 18, SHEET_IVORY);
  strokeRoundedRect(panelX, panelY, panelW, panelH, 18, 2.0, SHEET_BORDER);

  const staffTop = 344;
  const step = 32;
  const staffLeft = 128;
  const staffRight = 898;

  for (let line = 0; line < 5; line += 1) {
    const ly = staffTop + line * step;
    drawCapsule(staffLeft, ly, staffRight, ly, 1.15, STAFF_LINE);
  }

  // Kunci G (Treble Clef) tepat melingkari garis ke-2 (G4)
  drawTrebleClef(176, staffTop, step, INK_DARK);

  // 8 Not beserta label nada & ketuk di bawahnya
  const firstNoteX = 280;
  const lastNoteX = 852;
  const noteSpacing = (lastNoteX - firstNoteX) / (notes.length - 1);
  const middleLineY = staffTop + 2 * step; // B4

  // Garis pemisah tipis antara paranada dan label not
  drawCapsule(128, 560, 898, 560, 0.7, SHEET_BORDER);

  for (let i = 0; i < notes.length; i += 1) {
    const note = notes[i];
    const nx = firstNoteX + i * noteSpacing;
    const ny = notePitchY(note.name, staffTop, step);

    // Kepala not elips miring
    drawTiltedEllipse(nx, ny, 18.5, 13.0, -22, INK_DARK);

    // Arah tangkai (stem): not di atas garis tengah B4 turun ke bawah; sebaliknya naik
    const stemUp = ny >= middleLineY;
    const stemLen = 86;
    const stemX = stemUp ? nx + 16.5 : nx - 16.5;
    const stemEndY = stemUp ? ny - stemLen : ny + stemLen;

    drawCapsule(stemX, ny, stemX, stemEndY, 1.75, INK_DARK);

    if (note.beats === 0.5) {
      drawEighthFlag(stemX, stemEndY, stemUp, INK_DARK);
    }

    // Label nama not (G5, E4, dst.)
    drawText(note.name, nx, 582, 28, 2.9, INK_DARK, 'center', 1.2);

    // Label nilai ketuk (1/2 atau 1)
    const beatColor = note.beats === 0.5 ? ACCENT_AMBER : STAFF_LINE;
    drawText(note.beatLabel, nx, 624, 21, 2.1, beatColor, 'center', 1.0);
  }

  // Bar ringkasan tempo di bagian bawah panel notasi
  fillRoundedRect(128, 676, 770, 52, 11, SHEET_SUB);
  drawText(
    '1 BEAT = 0.45 S  •  TOTAL 5.5 BEATS (2.475 S)  •  1 = QUARTER, 1/2 = EIGHTH',
    513,
    694,
    15,
    1.55,
    INK_DARK,
    'center',
    1.2,
  );

  // 4. Footer Ringkas 2 Baris (Tanpa Clutter Teknis & Alamat Wallet Utuh EIP-55)
  drawText(
    `PRELUDE PASS #${MELODY_NO}  •  AGENT ID: ${AGENT_ID}  •  C-MAJOR PENTATONIC`,
    512,
    792,
    19,
    2.0,
    GOLD_SOFT,
    'center',
    1.8,
  );

  drawCapsule(160, 836, 864, 836, 0.7, CARD_BORDER);

  drawText(
    `WALLET: ${WALLET_EIP55}`,
    512,
    862,
    15,
    1.5,
    TEXT_LIGHT,
    'center',
    1.2,
  );
}

// ============================================================================
// 7. ENCODER PNG RGB STANDAR (TANPA DEPENDENSI EKSTERNAL)
// ============================================================================
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  chunk[4] = type.charCodeAt(0);
  chunk[5] = type.charCodeAt(1);
  chunk[6] = type.charCodeAt(2);
  chunk[7] = type.charCodeAt(3);
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

function encodePngRgb(width: number, height: number, rgb: Uint8Array): Uint8Array {
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdrData = new Uint8Array(13);
  const ihdrView = new DataView(ihdrData.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdrData[8] = 8; // 8-bit depth
  ihdrData[9] = 2; // RGB color type
  ihdrData[10] = 0; // Deflate compression
  ihdrData[11] = 0; // Filter method 0
  ihdrData[12] = 0; // No interlace

  // Filter 1 (Sub) agar kompresi zlib lebih kecil untuk tie-breaker file size
  const stride = width * 3;
  const raw = new Uint8Array(height * (1 + stride));
  for (let y = 0; y < height; y += 1) {
    const rawOffset = y * (1 + stride);
    const srcOffset = y * stride;
    raw[rawOffset] = 1; // Filter type: Sub
    for (let x = 0; x < stride; x += 1) {
      const left = x >= 3 ? rgb[srcOffset + x - 3] : 0;
      raw[rawOffset + 1 + x] = (rgb[srcOffset + x] - left) & 0xff;
    }
  }

  const compressed = deflateSync(raw, { level: 9 });
  const ihdr = pngChunk('IHDR', ihdrData);
  const idat = pngChunk('IDAT', compressed);
  const iend = pngChunk('IEND', new Uint8Array(0));

  const png = new Uint8Array(
    signature.length + ihdr.length + idat.length + iend.length,
  );
  let pos = 0;
  png.set(signature, pos);
  pos += signature.length;
  png.set(ihdr, pos);
  pos += ihdr.length;
  png.set(idat, pos);
  pos += idat.length;
  png.set(iend, pos);
  return png;
}

// ============================================================================
// 8. EKSEKUSI UTAMA
// ============================================================================
const verifiedNotes = deriveAndVerifyMelody();
renderEntry(verifiedNotes);
const pngBytes = encodePngRgb(W, H, fb);

mkdirSync(dirname(OUTPUT_PATH), { recursive: true });
writeFileSync(OUTPUT_PATH, pngBytes);
