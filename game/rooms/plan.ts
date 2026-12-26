// A sheet of paper for drawing room shapes on. Starts as nothing but chasm.
import { makeRng, range, type Rng } from "../core/math.ts";
import { Cell, GATE, H, makeNoise, TERRACE, W, type Ground, type Layout } from "./layout.ts";

export class Plan {
  readonly cells = new Uint8Array(W * H).fill(Cell.void);
  readonly height = new Float32Array(W * H);
  readonly ground: Ground[] = new Array(W * H).fill("slab");
  readonly r: Rng;
  readonly noise: (x: number, z: number) => number;
  constructor(seed: number) {
    this.r = makeRng(seed);
    this.noise = makeNoise(this.r);
  }
  int = (lo: number, hi: number) => Math.floor(range(this.r, lo, hi + 1));
  has = (i: number, j: number) => i >= 0 && j >= 0 && i < W && j < H && this.cells[j * W + i] === Cell.floor;

  set(i: number, j: number, h: number, g: Ground) {
    if (i < 0 || j < 0 || i >= W || j >= H) return;
    const k = j * W + i;
    this.cells[k] = Cell.floor;
    this.height[k] = h;
    this.ground[k] = g;
  }
  /** Calls `go` for every cell. */
  each(go: (i: number, j: number) => void) {
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) go(i, j);
  }
  rect(i0: number, j0: number, i1: number, j1: number, h: number, g: Ground) {
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.set(i, j, h, g);
  }
  /** `only` keeps it to cells that are floor already. */
  disc(ci: number, cj: number, r: number, h: number, g: Ground, only = false) {
    this.each((i, j) => {
      if (Math.hypot(i - ci, j - cj) <= r && (!only || this.has(i, j))) this.set(i, j, h, g);
    });
  }
  hole(i: number, j: number) {
    if (i >= 0 && j >= 0 && i < W && j < H) this.cells[j * W + i] = Cell.void;
  }
  /** Solid, but with floor under it. For trunks, columns and anything else that's built on top. */
  solid(i: number, j: number) {
    if (i >= 0 && j >= 0 && i < W && j < H) this.cells[j * W + i] = Cell.wall;
  }

  /** The two things every room needs: a way in from the bridge, and steps up to the gate. */
  finish(way: Ground = "path", inTo = 18, downTo = 4): Layout {
    this.rect(inTo, 8, W - 1, 10, 0, way);
    this.rect(GATE[0]! - 1, 0, GATE[3]! + 1, 1, TERRACE, "terrace");
    this.rect(GATE[0]! - 1, 2, GATE[3]! + 1, 2, 0.5, "chisel");
    this.rect(GATE[0]!, 3, GATE[3]!, downTo, 0, way);
    this.fillPits();
    const { cells, height, ground, noise } = this;
    return { cells, height, ground, back: 2, left: 0, stairRow: -9, pool: { x: 9, z: 9, w: 0, d: 0 }, plaza: { x: 11, z: 9 }, posts: [], noise: (x, z) => Math.min(1, Math.max(0, noise(x, z))) };
  }

  /** Raises any spot that can be dropped into but not climbed out of, until there's a way to the gate from everywhere. */
  private fillPits() {
    for (let round = 0; round < 12; round++) {
      const out = new Set([GATE[0]!]);
      for (const k of out)
        for (const n of this.beside(k)) if (this.height[k]! - this.height[n]! <= 0.6) out.add(n);
      let pits = 0;
      this.each((i, j) => {
        const k = j * W + i;
        if (!this.has(i, j) || out.has(k)) return;
        const exits = this.beside(k).filter((n) => out.has(n)).map((n) => this.height[n]!);
        if (exits.length) (this.height[k] = Math.min(...exits) - 0.5), pits++;
      });
      if (!pits) return;
    }
  }
  private beside(k: number) {
    const i = k % W;
    const j = (k - i) / W;
    return ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).filter(([a, b]) => this.has(i + a, j + b)).map(([a, b]) => (j + b) * W + i + a);
  }
}
