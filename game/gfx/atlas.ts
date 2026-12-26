// Every surface texture is painted here in code: 16x16 tiles that get multiplied by a block's colour.
// Brightness is perceptual: 1 leaves the colour alone, 0.6 is a deep groove, 1.3 is a lit edge.
import { DataTexture, NearestFilter, RGBAFormat, UnsignedByteType } from "three";
import { makeRng, type Rng } from "../core/math.ts";

export const Tile = {
  plain: 0, flag: 1, brick: 2, plank: 3, metal: 4, cloth: 5, moss: 6, gem: 7, rough: 8, skin: 9, cobble: 10, rune: 11,
  brickCrack: 12, brickMoss: 13, chisel: 14, dirt: 15, grass: 16, bark: 17, logTop: 18, water: 19, lava: 20, cobbleMoss: 21,
  glaze: 22, blade: 23, pave: 24, leaf: 25, books: 26, paveMoss: 27,
  ice: 28, grate: 29, snow: 30,
} as const;
export const TILE_COUNT = 31;
/** Use one tile on the sides and another on the top and bottom. */
export const sideTop = (side: number, top: number) => side + (top + 1) * 32;

const S = 16;
type Px = [number, number, number];
type Paint = (x: number, y: number) => number | Px;

const wrap = (v: number) => ((v % S) + S) % S;

function tiles(): Paint[] {
  const r = makeRng(90210);
  // Two sizes of blotch make stone look worn instead of noisy.
  const field = (rng: Rng, cell: number) => {
    const n = S / cell;
    const v = Array.from({ length: n * n }, () => rng());
    return (x: number, y: number) => v[Math.floor(wrap(y) / cell) * n + Math.floor(wrap(x) / cell)]!;
  };
  const fine = field(r, 1);
  const mid = field(r, 2);
  const wide = field(r, 4);
  const worn = (x: number, y: number, amt = 1) => 1 + (fine(x, y) - 0.5) * 0.16 * amt + (mid(x, y) - 0.5) * 0.16 * amt + (wide(x, y) - 0.5) * 0.08 * amt;
  /** Shades a rectangular stone: lit on the top and left, dark on the bottom and right. */
  const bevel = (u: number, v: number, w: number, h: number) =>
    v === h - 1 ? 1.24 : u === 0 ? 1.12 : v === 0 ? 0.74 : u === w - 1 ? 0.82 : 1;

  const bricks = (x: number, y: number, shift: number) => {
    const row = Math.floor(y / 8);
    const bx = wrap(x + row * 8 + shift);
    if (y % 8 === 0 || bx === 15) return 0.5 + fine(x, y) * 0.1;
    return bevel(bx, (y % 8) - 1, 15, 7) * worn(x + row * 5, y) * (row ? 1.03 : 0.97);
  };
  const paving = (x: number, y: number) => {
    const row = Math.floor(y / 4);
    const bx = wrap(x + row * 4);
    const u = bx % 8;
    if (y % 4 === 0 || u === 7) return 0.55 + fine(x, y) * 0.1;
    const tone = 0.92 + wide((Math.floor(bx / 8) * 5 + row * 3) * 4, row * 4) * 0.2;
    return bevel(u, (y % 4) - 1, 7, 3) * worn(x, y, 0.8) * tone;
  };

  // Cobble: nearest-point cells that wrap around the edges.
  const cobbles = (seed: number, n: number) => {
    const q = makeRng(seed);
    const pts = Array.from({ length: n }, (_, i) => [((i % 3) + 0.2 + q() * 0.6) * (S / 3), (Math.floor(i / 3) + 0.2 + q() * 0.6) * (S / Math.ceil(n / 3)), 0.86 + q() * 0.3] as const);
    return (x: number, y: number) => {
      let a = 99;
      let b = 99;
      let near: { dx: number; dy: number; t: number } = { dx: 0, dy: 0, t: 1 };
      for (const [px, py, t] of pts) {
        let dx = x - px;
        let dy = y - py;
        dx -= Math.round(dx / S) * S;
        dy -= Math.round(dy / S) * S;
        const d = Math.hypot(dx, dy);
        if (d < a) (b = a), (a = d), (near = { dx, dy, t });
        else if (d < b) b = d;
      }
      if (b - a < 1.05) return 0.52 + fine(x, y) * 0.12;
      return near.t * worn(x, y) * (1 + (near.dy - near.dx) * 0.055);
    };
  };
  const cob = cobbles(7, 9);

  const cracks = new Set<number>();
  for (const [sx, sy] of [[3, 14], [10, 6]] as const) {
    let x = sx;
    let y = sy;
    for (let i = 0; i < 9; i++) {
      cracks.add(wrap(y) * S + wrap(x));
      x += r() < 0.55 ? 1 : 0;
      y -= r() < 0.7 ? 1 : 0;
    }
  }
  const green = (v: number): Px => [v * 0.76, v * 0.98, v * 0.56];
  const mossy = (base: (x: number, y: number) => number): Paint => (x, y) => {
    const v = base(x, y);
    const m = wide(x + 4, y) * 0.6 + mid(x, y + 6) * 0.55 + (v < 0.7 ? 0.28 : 0);
    return m > 0.8 ? green(0.72 + fine(x, y) * 0.36) : v;
  };

  return [
    (x, y) => worn(x, y, 0.35),
    (x, y) => (x === 15 || y === 0 ? 0.6 : bevel(x, y - 1, 15, 15) * worn(x, y)),
    (x, y) => bricks(x, y, 0),
    // planks: grain lines and nail heads
    (x, y) => {
      const row = Math.floor(y / 4);
      if (y % 4 === 0) return 0.55;
      if (wrap(x + row * 7) === 0) return 0.6;
      if (y % 4 === 2 && (wrap(x + row * 7) === 2 || wrap(x + row * 7) === 14)) return 0.7;
      return (y % 4 === 3 ? 1.13 : 1) * (0.93 + ((row * 7) % 4) * 0.045) * (1 + (fine(Math.floor(x / 3) * 3, y) - 0.5) * 0.24);
    },
    (x, y) => worn(x, y, 0.4) * (x === 0 || y === 15 ? 1.25 : x === 15 || y === 0 ? 0.75 : wrap(x + y) < 4 ? 1.16 : 1),
    (x, y) => worn(x, y, 0.5) * ((x + y) % 2 ? 1.06 : 0.92) * (y % 8 === 0 ? 0.88 : 1),
    (x, y) => 0.7 + fine(x, y) * 0.35 + mid(x, y) * 0.3,
    (x, y) => (x < 2 || y > 13 ? 1.32 : x > 13 || y < 2 ? 0.78 : worn(x, y)),
    (x, y) => worn(x, y, 1.7),
    (x, y) => worn(x, y, 0.3) * (y > 12 ? 1.05 : 1),
    cob,
    (x, y) => ((x === 3 || x === 12) && y > 2 && y < 13) || ((y === 3 || y === 12) && x > 2 && x < 13) || (x === 7 && y > 5 && y < 10) ? 1.3 : worn(x, y) * 0.86,
    (x, y) => (cracks.has(y * S + x) ? 0.45 : cracks.has(wrap(y + 1) * S + x) ? 1.22 : bricks(x, y, 0)),
    mossy((x, y) => bricks(x, y, 0)),
    // chiselled: nested squares
    (x, y) => {
      const d = Math.min(x, y, 15 - x, 15 - y);
      const lit = y > x !== y > 15 - x ? 1 : y > 7 ? 1.22 : 0.84;
      if (d === 0) return 0.6;
      if (d === 3 || d === 6) return 0.56 + fine(x, y) * 0.08;
      return worn(x, y, 0.8) * (d === 1 || d === 4 ? lit : 1.02);
    },
    // dirt with pebbles
    (x, y) => {
      const p = mid(x + 2, y);
      return p > 0.86 ? 1.28 : p < 0.13 ? 0.68 : 0.82 + fine(x, y) * 0.36;
    },
    (x, y) => {
      const v = 0.74 + fine(x, y) * 0.3 + mid(x, y) * 0.24;
      return fine(x + 5, y) > 0.9 ? [v * 1.35, v * 1.2, v * 0.9] : v;
    },
    // bark: long ridges
    (x, y) => {
      const ridge = [0.6, 1.08, 1.2, 0.95, 0.62, 1.12, 1, 0.78][x % 8]!;
      return ridge * (0.9 + fine(x, Math.floor(y / 3) * 3) * 0.26);
    },
    // log end: rings and a dark rim
    (x, y) => {
      const d = Math.min(x, y, 15 - x, 15 - y);
      if (d === 0) return 0.5;
      if (d === 1) return 1.2;
      return (d % 2 ? 0.86 : 1.08) * worn(x, y, 0.7);
    },
    (x, y) => 0.86 + (mid(x, y) > 0.72 ? 0.34 : 0) + fine(x, y) * 0.1,
    (x, y) => {
      const v = wide(x, y) * 0.5 + mid(x, y) * 0.5;
      return v > 0.6 ? [1.35, 1.35, 0.9] : v > 0.38 ? 1 : [0.72, 0.42, 0.3];
    },
    mossy(cob),
    // glazed pottery: a banded pattern
    (x, y) => {
      const zig = Math.abs((x % 8) - 4);
      if (y % 8 === 0) return 0.6;
      if (y % 8 === zig + 2) return 1.36;
      return worn(x, y, 0.5) * (x === 1 ? 1.2 : 1);
    },
    (_x, y) => 0.95 + (y / 15) * 0.3,
    paving,
    (x, y) => (fine(x, y) > 0.82 ? 1.3 : mid(x, y) < 0.22 ? 0.55 : 0.85 + fine(x + 3, y) * 0.25),
    // book spines
    (x, y) => {
      if (y % 8 < 1) return 0.5;
      const k = Math.floor(x / 2) + Math.floor(y / 8) * 8;
      const tall = 5 + ((k * 7) % 3);
      if (y % 8 > tall) return 0.32;
      const tint = ([[1.3, 0.5, 0.42], [0.5, 0.8, 1.1], [1.2, 1.02, 0.5], [0.55, 0.95, 0.6], [1.15, 1.05, 0.95]] as Px[])[(k * 3) % 5]!;
      const v = (x % 2 ? 0.8 : 1.12) * (y % 8 === 4 ? 1.2 : 1);
      return [tint[0] * v, tint[1] * v, tint[2] * v];
    },
    mossy(paving),
    // ice: long bright scratches over still blotches
    (x, y) => {
      const line = wrap(x * 2 + y) === 3 || (wrap(x + y * 2) === 9 && x > 4) || wrap(x * 3 - y) === 14;
      return line ? 1.3 : 0.94 + (wide(x, y) - 0.5) * 0.2 + (mid(x, y) - 0.5) * 0.08;
    },
    // grate: bars with dark gaps, riveted round the edge
    (x, y) => {
      if (x === 0 || y === 0) return 0.5;
      if (x < 3 || y < 3 || x > 13 || y > 13) return (x === 1 || y === 14 ? 1.25 : 1) * ((x === 2 || x === 14) && (y === 2 || y === 14) ? 1.5 : 1);
      return y % 4 === 0 ? 0.42 : y % 4 === 3 ? 1.2 : 0.92;
    },
    (x, y) => 0.98 + (wide(x, y) - 0.5) * 0.12 + (fine(x, y) > 0.93 ? 0.18 : 0),
  ];
}

export function makeAtlas(): DataTexture {
  const data = new Uint8Array(S * S * 4 * TILE_COUNT);
  tiles().forEach((paint, t) => {
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const v = paint(x, y);
        const c = typeof v === "number" ? [v, v, v] : v;
        const o = (y * S * TILE_COUNT + t * S + x) * 4;
        for (let k = 0; k < 3; k++) data[o + k] = Math.min(255, Math.max(0, Math.pow(Math.max(0, c[k]!), 2.2) * 127.5));
        data[o + 3] = 255;
      }
  });
  const tex = new DataTexture(data, S * TILE_COUNT, S, RGBAFormat, UnsignedByteType);
  tex.magFilter = tex.minFilter = NearestFilter;
  tex.needsUpdate = true;
  return tex;
}
