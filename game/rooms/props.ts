// Breakable things: pots, crates, barrels, and hay. Pots can be rolled straight through.
import { Matrix4 } from "three";
import { Tile } from "../gfx/atlas.ts";
import { rgb, type BoxBatch } from "../gfx/batch.ts";
import type { Rng } from "../core/math.ts";

export type PropKind = "crate" | "barrel" | "jar" | "vase" | "bowl" | "hay" | "chair";
export interface Prop {
  kind: PropKind;
  x: number; y: number; z: number;
  yaw: number; size: number; hue: number;
  r: number;
  /** Small things don't block anyone, they just break. */
  fragile: boolean;
}

const CLAY = [
  { body: 0xc0683e, band: 0xe8c79a, dark: 0x8a4428 },
  { body: 0x4f8f98, band: 0xe6e0c8, dark: 0x2f5f6c },
  { body: 0xd8c49c, band: 0xa8443a, dark: 0xa08a64 },
  { body: 0x7a5a8c, band: 0xe8c25a, dark: 0x523a64 },
];

export function makeProp(kind: PropKind, x: number, y: number, z: number, r: Rng): Prop {
  const pot = kind === "jar" || kind === "vase" || kind === "bowl";
  return {
    kind, x, y, z, yaw: (r() - 0.5) * (pot ? 3 : 0.5), size: pot ? 0.72 + r() * 0.38 : 0.92 + r() * 0.12, hue: Math.floor(r() * CLAY.length),
    r: pot ? 0.26 : kind === "hay" ? 0.5 : kind === "chair" ? 0.3 : 0.42, fragile: pot || kind === "chair",
  };
}

export const shards = (p: Prop): number[] => {
  if (p.kind === "chair") return [0x7a4a2c, 0x5a3420, 0xb0703a];
  if (p.fragile) return Object.values(CLAY[p.hue]!);
  return p.kind === "hay" ? [0xd9ae4a, 0xb98a30, 0xe8c668] : [0x8a5a34, 0x6d4527, 0xa87444];
};

const m = new Matrix4();
export function drawProp(b: BoxBatch, p: Prop) {
  const s = p.size;
  m.makeRotationY(p.yaw).setPosition(p.x, p.y, p.z);
  const add = (x: number, y: number, z: number, w: number, h: number, d: number, c: number, tile = 0, glow = 0) => b.add(m, x * s, y * s, z * s, w * s, h * s, d * s, rgb(c), tile, glow);
  if (p.kind === "chair") {
    add(0, 0.42, 0, 0.5, 0.1, 0.5, 0x8a1f34, Tile.cloth);
    for (const x of [-0.2, 0.2]) add(x, 0.2, 0.2, 0.09, 0.4, 0.09, 0x5a3420, Tile.bark), add(x, 0.55, -0.22, 0.09, 1.1, 0.09, 0x5a3420, Tile.bark);
    add(0, 0.92, -0.22, 0.46, 0.34, 0.07, 0x7a4a2c, Tile.plank);
  } else if (p.fragile) {
    const c = CLAY[p.hue]!;
    if (p.kind === "jar") {
      add(0, 0.05, 0, 0.3, 0.1, 0.3, c.dark, Tile.rough);
      add(0, 0.3, 0, 0.5, 0.4, 0.5, c.body, Tile.glaze);
      add(0, 0.3, 0, 0.53, 0.1, 0.53, c.band, Tile.rough);
      add(0, 0.55, 0, 0.38, 0.12, 0.38, c.body, Tile.rough);
      add(0, 0.65, 0, 0.28, 0.1, 0.28, c.dark, Tile.rough);
      add(0, 0.73, 0, 0.38, 0.07, 0.38, c.band, Tile.rough);
      add(0, 0.77, 0, 0.24, 0.02, 0.24, 0x1a1218);
    } else if (p.kind === "vase") {
      add(0, 0.04, 0, 0.26, 0.08, 0.26, c.dark, Tile.rough);
      add(0, 0.2, 0, 0.34, 0.26, 0.34, c.body, Tile.glaze);
      add(0, 0.42, 0, 0.42, 0.2, 0.42, c.body, Tile.glaze);
      add(0, 0.62, 0, 0.2, 0.24, 0.2, c.band, Tile.rough);
      add(0, 0.77, 0, 0.3, 0.07, 0.3, c.dark, Tile.rough);
      for (const k of [-1, 1]) add(k * 0.2, 0.6, 0, 0.07, 0.2, 0.08, c.dark, Tile.rough);
    } else {
      add(0, 0.05, 0, 0.28, 0.1, 0.28, c.dark, Tile.rough);
      add(0, 0.2, 0, 0.52, 0.22, 0.52, c.body, Tile.glaze);
      add(0, 0.34, 0, 0.6, 0.08, 0.6, c.band, Tile.rough);
      add(0, 0.385, 0, 0.46, 0.02, 0.46, 0x5b4030, Tile.dirt);
    }
  } else if (p.kind === "crate") {
    add(0, 0.42, 0, 0.8, 0.8, 0.8, 0x9a6438, Tile.plank);
    for (const x of [-1, 1]) for (const z of [-1, 1]) add(x * 0.38, 0.43, z * 0.38, 0.13, 0.86, 0.13, 0x6d4527, Tile.bark);
    for (const y of [0.06, 0.8]) add(0, y, 0, 0.88, 0.12, 0.88, 0x744a2a, Tile.plank);
    add(0, 0.87, 0, 0.62, 0.03, 0.62, 0xa87444, Tile.plank);
    for (const x of [-1, 1]) add(x * 0.37, 0.81, 0.45, 0.1, 0.1, 0.02, 0x6a6673, Tile.metal);
  } else if (p.kind === "barrel") {
    add(0, 0.45, 0, 0.62, 0.9, 0.62, 0x8a5a34, Tile.plank);
    add(0, 0.45, 0, 0.74, 0.56, 0.5, 0x9a6438, Tile.plank);
    add(0, 0.45, 0, 0.5, 0.56, 0.74, 0x9a6438, Tile.plank);
    for (const y of [0.2, 0.7]) add(0, y, 0, 0.7, 0.08, 0.7, 0x5f5b69, Tile.metal);
    add(0, 0.91, 0, 0.5, 0.03, 0.5, 0x5c3b22, Tile.logTop);
  } else {
    add(0, 0.38, 0, 0.98, 0.76, 0.8, 0xd9ae4a, Tile.bark);
    for (const x of [-0.24, 0.24]) add(x, 0.38, 0, 0.08, 0.79, 0.84, 0x8a4a28, Tile.cloth);
  }
}

/** Shared with the crate enemy, so a sleeping one looks exactly like a real crate. */
export const CRATE_WOOD = { body: 0x9a6438, dark: 0x6d4527, band: 0x744a2a };
