// Decides the shape of a room: what's floor, how high it is, and what it's paved with. No drawing here.
import { clamp, makeRng, range, type Rng } from "../core/math.ts";

export const W = 24;
export const H = 20;
export const GATE = [14, 15, 16, 17];
/** How many cells of wall are built behind the room. */
export const BACK = 6;
export const TERRACE = 1;
export const VOID = -50;

export const enum Cell { floor, wall, void }
export type Ground = "path" | "slab" | "terrace" | "timber" | "chisel" | "wild" | "water" | "logs" | "cobble" | "check" | "carpet" | "ice" | "grate" | "belt";

export interface Layout {
  cells: Uint8Array;
  height: Float32Array;
  ground: Ground[];
  /** Depth of the raised strips along the back and left walls. */
  back: number;
  left: number;
  /** Row of the staircase up to the left terrace. */
  stairRow: number;
  pool: { x: number; z: number; w: number; d: number };
  plaza: { x: number; z: number };
  posts: { i: number; j: number }[];
  /** Smooth noise in 0..1, for patches of moss and dirt. */
  noise(x: number, z: number): number;
}

export function makeNoise(r: Rng) {
  const n = 32;
  const v = Array.from({ length: n * n }, () => r());
  const at = (x: number, z: number) => v[(((z % n) + n) % n) * n + (((x % n) + n) % n)]!;
  const layer = (x: number, z: number) => {
    const i = Math.floor(x);
    const j = Math.floor(z);
    const s = (t: number) => t * t * (3 - 2 * t);
    const u = s(x - i);
    const w = s(z - j);
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - w) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * w;
  };
  return (x: number, z: number) => layer(x * 0.28 + 9, z * 0.28 + 5) * 0.68 + layer(x * 0.75, z * 0.75) * 0.32;
}

export function makeLayout(seed: number, arena = false): Layout {
  const r = makeRng(seed);
  const cells = new Uint8Array(W * H);
  const height = new Float32Array(W * H);
  const ground: Ground[] = new Array(W * H).fill("slab");
  const noise = makeNoise(r);
  const k = (i: number, j: number) => j * W + i;
  const inside = (i: number, j: number) => i >= 0 && j >= 0 && i < W && j < H;
  const int = (lo: number, hi: number) => Math.floor(range(r, lo, hi + 1));

  const back = int(3, 4);
  const left = int(3, 4);
  const stairRow = int(8, 11);
  const plaza = { x: 11, z: 9 };
  const pool = { x: int(6, 9), z: 14, w: int(5, 6), d: 4 };

  // Broken outer corners and bites that drop into the chasm.
  const cut = int(5, 7);
  const bite = int(13, 15);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const far = W - 1 - i + (H - 1 - j);
      if (far < cut || (i < 3 && j > H - 4) || (i > W - 4 && j < 2) || (j === H - 1 && i >= bite && i < bite + 3) || (i === W - 1 && j >= 12 && j < 14)) cells[k(i, j)] = Cell.void;
    }

  // Ground cover first, so the built parts sit on top of it.
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const n = noise(i, j);
      ground[k(i, j)] = n > 0.6 ? "wild" : n < 0.36 ? "cobble" : "slab";
    }

  // Raised strips along the back and left walls.
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      if (j < back) (height[k(i, j)] = TERRACE), (ground[k(i, j)] = j === back - 1 ? "logs" : "terrace");
      else if (i < left) (height[k(i, j)] = TERRACE), (ground[k(i, j)] = i === left - 1 ? "logs" : "timber");
    }

  // Half-height steps: a wide flight to the gate and a narrow one to the left.
  for (let i = GATE[0]! - 1; i <= GATE[3]! + 1; i++) (height[k(i, back)] = 0.5), (ground[k(i, back)] = "chisel"), (ground[k(i, back - 1)] = "terrace");
  for (let j = stairRow - 1; j <= stairRow + 1; j++) (height[k(left, j)] = 0.5), (ground[k(left, j)] = "chisel"), (ground[k(left - 1, j)] = "timber");

  // Paved ways: bridge to plaza, plaza to both stairs.
  const pave = (i: number, j: number) => {
    if (inside(i, j) && height[k(i, j)] === 0) ground[k(i, j)] = "path";
  };
  for (let i = plaza.x; i < W; i++) for (let j = 8; j <= 10; j++) pave(i, j);
  for (let j = back; j <= 9; j++) for (let i = GATE[0]!; i <= GATE[3]!; i++) pave(i, j);
  for (let i = left; i <= plaza.x; i++) for (let j = stairRow - 1; j <= stairRow + 1; j++) pave(i, j);
  for (let j = 7; j <= 11; j++)
    for (let i = plaza.x - 2; i <= plaza.x + 2; i++) {
      const ring = Math.max(Math.abs(i - plaza.x), Math.abs(j - plaza.z));
      if (height[k(i, j)] === 0) ground[k(i, j)] = ring === 2 ? "chisel" : ring === 0 ? "chisel" : "path";
    }

  if (arena) return openUp({ cells, height, ground, back, left, stairRow, pool: { ...pool, w: 0, d: 0 }, plaza, posts: [], noise: (x, z) => clamp(noise(x, z)) });

  // Sunken pool with a log rim. Wading in is fine.
  for (let j = pool.z - 1; j <= pool.z + pool.d; j++)
    for (let i = pool.x - 1; i <= pool.x + pool.w; i++) {
      if (!inside(i, j) || cells[k(i, j)] !== Cell.floor || height[k(i, j)] !== 0) continue;
      const u = Math.min(i - pool.x, pool.x + pool.w - 1 - i);
      const v = Math.min(j - pool.z, pool.z + pool.d - 1 - j);
      const wet = u >= 0 && v >= 0 && u + v > 0;
      if (wet) (height[k(i, j)] = -0.5), (ground[k(i, j)] = "water");
      else if (ground[k(i, j)] !== "path") ground[k(i, j)] = "logs";
    }

  // Low platforms to fight on and around.
  const lift = (x: number, z: number, w: number, d: number) => {
    for (let j = z; j < z + d; j++)
      for (let i = x; i < x + w; i++)
        if (inside(i, j) && cells[k(i, j)] === Cell.floor && height[k(i, j)] === 0 && ground[k(i, j)] !== "path") (height[k(i, j)] = 0.5), (ground[k(i, j)] = noise(i, j) > 0.55 ? "wild" : "terrace");
  };
  lift(int(18, 19), int(12, 13), int(3, 4), 3);
  lift(int(19, 20), 4, 3, 3);
  lift(left, H - 5, 2, 3);

  // Masonry posts beside the stairs, and one lonely pillar.
  const posts = [
    { i: GATE[0]! - 2, j: back }, { i: GATE[3]! + 2, j: back },
    { i: left, j: stairRow - 2 }, { i: left, j: stairRow + 2 },
    { i: int(18, 19), j: 11 + int(0, 1) * 4 },
  ].filter((p) => cells[k(p.i, p.j)] === Cell.floor && ground[k(p.i, p.j)] !== "path");
  for (const p of posts) cells[k(p.i, p.j)] = Cell.wall;

  return { cells, height, ground, back, left, stairRow, pool, plaza, posts, noise: (x, z) => clamp(noise(x, z)) };
}

/** The boss arena: one wide level floor with a carved ring, and nothing to hide behind. */
function openUp(l: Layout): Layout {
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      if (l.cells[k] === Cell.void) continue;
      l.cells[k] = Cell.floor;
      l.height[k] = j === 0 ? TERRACE : 0;
      const d = Math.hypot(i - 11.5, (j - 9.5) * 1.15);
      l.ground[k] = j === 0 ? "terrace" : d > 7.4 && d < 8.7 ? "chisel" : d < 1.6 ? "chisel" : d < 7.4 ? "path" : l.noise(i, j) > 0.62 ? "cobble" : "slab";
      if (j === 1 && GATE.includes(i)) (l.height[k] = 0.5), (l.ground[k] = "chisel");
    }
  return { ...l, back: 1, left: 0, stairRow: -9 };
}
