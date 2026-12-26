// Set dressing. Each function adds one kind of thing to the room at a spot. Mix them freely.
import { Euler, Matrix4 } from "three";
import { pick, range, type Rng } from "../core/math.ts";
import { sideTop, Tile } from "../gfx/atlas.ts";
import { rgb, type BoxBatch } from "../gfx/batch.ts";
import type { Theme } from "./themes.ts";

export interface Lamp { x: number; y: number; z: number; flame: boolean; seed: number }

const iron = 0x56525f;
const m = new Matrix4();
const n = new Matrix4();
const e = new Euler();

export class Dresser {
  lamps: Lamp[] = [];
  private b: BoxBatch;
  private r: Rng;
  private t: Theme;
  constructor(b: BoxBatch, r: Rng, t: Theme) {
    this.b = b;
    this.r = r;
    this.t = t;
  }
  private rnd = (lo: number, hi: number) => range(this.r, lo, hi);

  tuft(x: number, y: number, z: number, blades = 6, tall = 0.5, color = this.t.blade) {
    for (let k = 0; k < blades; k++) {
      const h = tall * this.rnd(0.55, 1.15);
      m.makeRotationFromEuler(e.set(this.rnd(-0.35, 0.35), this.rnd(0, 6), this.rnd(-0.35, 0.35)));
      m.setPosition(x + this.rnd(-0.28, 0.28), y, z + this.rnd(-0.28, 0.28));
      this.b.add(m, 0, h / 2, 0, 0.065, h, 0.065, rgb(color), Tile.blade);
      if (h > tall * 0.8) this.b.add(m, 0.05, h * 0.75, 0, 0.065, h * 0.4, 0.065, rgb(color), Tile.blade);
    }
  }
  fern(x: number, y: number, z: number, size = 1) {
    const c = rgb(this.t.leaf);
    const fronds = 7;
    for (let k = 0; k < fronds; k++) {
      const yaw = (k / fronds) * 6.28 + this.rnd(-0.2, 0.2);
      let fwd = 0.02;
      let up = 0.05;
      let pitch = -1.05;
      n.makeRotationY(yaw).setPosition(x, y, z);
      for (let s = 0; s < 4; s++) {
        const len = 0.2 * size;
        fwd += Math.cos(pitch) * len * 0.5;
        up += -Math.sin(pitch) * len * 0.5;
        m.makeRotationX(pitch).setPosition(0, up, fwd).premultiply(n);
        this.b.add(m, 0, 0, 0, (0.26 - s * 0.05) * size, 0.035, len * 1.1, c, Tile.leaf);
        fwd += Math.cos(pitch) * len * 0.5;
        up += -Math.sin(pitch) * len * 0.5;
        pitch += 0.55;
      }
    }
  }
  flower(x: number, y: number, z: number) {
    const c = pick(this.r, [0xf0d050, 0xe86a78, 0xe8e4f0, 0x8a9af0]);
    const h = this.rnd(0.28, 0.44);
    this.b.box(x, y + h / 2, z, 0.05, h, 0.05, rgb(this.t.leaf), Tile.blade);
    this.b.box(x, y + h, z, 0.17, 0.09, 0.17, rgb(c), Tile.rough);
    this.b.box(x, y + h + 0.05, z, 0.08, 0.06, 0.08, rgb(0xf8e49a));
  }
  mushrooms(x: number, y: number, z: number) {
    for (let k = 0; k < 3; k++) {
      const px = x + this.rnd(-0.28, 0.28);
      const pz = z + this.rnd(-0.28, 0.28);
      const h = this.rnd(0.12, 0.3);
      this.b.box(px, y + h / 2, pz, 0.09, h, 0.09, rgb(0xe8dcc4));
      this.b.box(px, y + h, pz, 0.26, 0.1, 0.26, rgb(0xc8483c), Tile.rough);
      this.b.box(px + 0.05, y + h + 0.05, pz + 0.05, 0.07, 0.03, 0.07, rgb(0xf4ead4));
    }
  }
  rubble(x: number, y: number, z: number, count = 5, spread = 0.4) {
    for (let k = 0; k < count; k++) {
      const s = this.rnd(0.1, 0.3);
      m.makeRotationFromEuler(e.set(this.rnd(-0.3, 0.3), this.rnd(0, 6), this.rnd(-0.3, 0.3))).setPosition(x + this.rnd(-spread, spread), y + s * 0.4, z + this.rnd(-spread, spread));
      this.b.add(m, 0, 0, 0, s, s * 0.8, s * 1.1, rgb(k % 2 ? this.t.stone : this.t.cobble), Tile.rough);
    }
  }
  bones(x: number, y: number, z: number) {
    const c = rgb(0xe6dcc2);
    n.makeRotationY(this.rnd(0, 6)).setPosition(x, y, z);
    const put = (a: number, b: number, d: number, w: number, h: number, l: number, dark = false) => this.b.add(n, a, b, d, w, h, l, dark ? rgb(0x2a1e24) : c, Tile.rough);
    put(0, 0.17, 0, 0.32, 0.26, 0.32);
    put(0, 0.05, 0.05, 0.22, 0.1, 0.24);
    for (const s of [-1, 1]) put(s * 0.08, 0.17, 0.165, 0.08, 0.09, 0.01, true);
    for (let k = 0; k < 4; k++) put(0.1, 0.07 + (k % 2) * 0.03, -0.32 - k * 0.12, 0.42 - k * 0.04, 0.05, 0.05);
    put(0.1, 0.05, -0.5, 0.06, 0.06, 0.5);
    put(-0.36, 0.04, 0.1, 0.07, 0.07, 0.46);
  }
  candles(x: number, y: number, z: number) {
    for (let k = 0; k < 4; k++) {
      const px = x + (k % 2 ? 0.14 : -0.12) + this.rnd(-0.04, 0.04);
      const pz = z + (k > 1 ? 0.14 : -0.12) + this.rnd(-0.04, 0.04);
      const h = this.rnd(0.1, 0.34);
      this.b.box(px, y + h / 2, pz, 0.1, h, 0.1, rgb(0xefe2c4));
      this.b.box(px, y + 0.01, pz, 0.17, 0.03, 0.17, rgb(0xd8c8a4));
      this.b.box(px, y + h + 0.05, pz, 0.045, 0.1, 0.045, rgb(0xffa030), 0, 2.2);
    }
  }
  crystals(x: number, y: number, z: number, color: number, size = 1) {
    for (let k = 0; k < 6; k++) {
      const h = this.rnd(0.35, 1.1) * size * (k ? 0.75 : 1);
      m.makeRotationFromEuler(e.set(k ? this.rnd(-0.45, 0.45) : 0, this.rnd(0, 6), k ? this.rnd(-0.45, 0.45) : 0)).setPosition(x + (k ? this.rnd(-0.3, 0.3) : 0), y, z + (k ? this.rnd(-0.3, 0.3) : 0));
      this.b.add(m, 0, h / 2, 0, 0.2 * size, h, 0.2 * size, rgb(color), Tile.gem, 0.75);
      this.b.add(m, 0, h + 0.05, 0, 0.1 * size, 0.12, 0.1 * size, rgb(0xe8fbff), Tile.gem, 0.9);
    }
  }
  /** Links that alternate direction, like a real chain. */
  chain(x: number, z: number, top: number, bottom: number, size = 1) {
    let k = 0;
    for (let y = top; y > bottom; y -= 0.2 * size, k++) {
      const [a, b] = k % 2 ? [0.17, 0.06] : [0.06, 0.17];
      this.b.box(x, y, z, a * size, 0.05 * size, b * size, rgb(iron), Tile.metal);
      for (const s of [-1, 1]) this.b.box(x + (k % 2 ? s * 0.065 * size : 0), y - 0.1 * size, z + (k % 2 ? 0 : s * 0.065 * size), 0.05 * size, 0.2 * size, 0.05 * size, rgb(iron), Tile.metal);
    }
  }
  lantern(x: number, y: number, z: number) {
    const b = this.b;
    b.box(x, y + 0.42, z, 0.12, 0.12, 0.12, rgb(iron), Tile.metal);
    b.box(x, y + 0.32, z, 0.34, 0.1, 0.34, rgb(iron), Tile.metal);
    b.box(x, y + 0.25, z, 0.5, 0.08, 0.5, rgb(iron), Tile.metal);
    b.box(x, y - 0.27, z, 0.5, 0.08, 0.5, rgb(iron), Tile.metal);
    b.box(x, y, z, 0.3, 0.46, 0.3, rgb(this.t.lamp ?? 0xff9428), Tile.gem, 1.5);
    for (const a of [-1, 1]) for (const c of [-1, 1]) b.box(x + a * 0.2, y, z + c * 0.2, 0.06, 0.5, 0.06, rgb(iron), Tile.metal);
    this.lamps.push({ x, y, z, flame: false, seed: this.r() * 100 });
  }
  /** Hung from a wall bracket. `side` means it sticks out along x. */
  wallLantern(x: number, y: number, z: number, side: boolean) {
    const ox = side ? 0.9 : 0;
    const oz = side ? 0 : 0.9;
    this.b.box(x + ox * 0.55, y + 1.05, z + oz * 0.55, side ? 1 : 0.15, 0.15, side ? 0.15 : 1, rgb(this.t.log), Tile.bark);
    this.b.box(x + ox * 0.3, y + 0.8, z + oz * 0.3, side ? 0.5 : 0.11, 0.11, side ? 0.11 : 0.5, rgb(this.t.log), Tile.bark);
    this.chain(x + ox, z + oz, y + 0.95, y + 0.45, 0.8);
    this.lantern(x + ox, y, z + oz);
  }
  lampPost(x: number, y: number, z: number, dirX: number, dirZ: number) {
    const b = this.b;
    b.box(x, y + 0.12, z, 0.7, 0.24, 0.7, rgb(this.t.stoneDark), Tile.rough);
    b.box(x, y + 0.34, z, 0.44, 0.22, 0.44, rgb(this.t.chisel), Tile.rough);
    b.box(x, y + 1.5, z, 0.22, 2.4, 0.22, rgb(this.t.log), Tile.bark);
    b.box(x, y + 2.72, z, 0.34, 0.14, 0.34, rgb(iron), Tile.metal);
    b.box(x + dirX * 0.45, y + 2.55, z + dirZ * 0.45, dirX ? 1 : 0.14, 0.14, dirZ ? 1 : 0.14, rgb(this.t.log), Tile.bark);
    this.chain(x + dirX * 0.82, z + dirZ * 0.82, y + 2.46, y + 2.2, 0.7);
    this.lantern(x + dirX * 0.82, y + 1.75, z + dirZ * 0.82);
  }
  /** A caged fire bowl on legs. */
  brazier(x: number, y: number, z: number) {
    const b = this.b;
    for (const s of [-1, 1])
      for (const u of [-1, 1]) {
        m.makeRotationFromEuler(e.set(u * -0.3, 0, s * 0.3)).setPosition(x + s * 0.32, y + 0.28, z + u * 0.32);
        b.add(m, 0, 0, 0, 0.09, 0.62, 0.09, rgb(iron), Tile.metal);
        m.makeRotationFromEuler(e.set(u * 0.35, 0, s * -0.35)).setPosition(x + s * 0.42, y + 0.92, z + u * 0.42);
        b.add(m, 0, 0, 0, 0.07, 0.6, 0.07, rgb(iron), Tile.metal);
      }
    b.box(x, y + 0.5, z, 0.7, 0.12, 0.7, rgb(iron), Tile.metal);
    for (const s of [-1, 1]) {
      b.box(x + s * 0.4, y + 0.72, z, 0.07, 0.07, 0.8, rgb(iron), Tile.metal);
      b.box(x, y + 0.72, z + s * 0.4, 0.8, 0.07, 0.07, rgb(iron), Tile.metal);
    }
    for (let k = 0; k < 9; k++) {
      const s = this.rnd(0.14, 0.22);
      b.box(x + ((k % 3) - 1) * 0.2, y + 0.62 + (k % 2) * 0.05, z + (Math.floor(k / 3) - 1) * 0.2, s, s, s, rgb(k % 3 ? 0xe0480f : 0x3a2226), Tile.rough, k % 3 ? 0.9 : 0);
    }
    this.lamps.push({ x, y: y + 1.05, z, flame: true, seed: this.r() * 100 });
  }
  banner(x: number, y: number, z: number, side: boolean, tall = 2) {
    const c = this.t.cloth;
    const put = (o: number, h: number, w: number, l: number, col: number, out: number, tile: number = Tile.cloth) =>
      side ? this.b.box(x + out, y + h, z + o, 0.05, l, w, rgb(col), tile) : this.b.box(x + o, y + h, z + out, w, l, 0.05, rgb(col), tile);
    put(0, 0, 1.1, tall, c, 0.06);
    for (const s of [-1, 1]) put(s * 0.49, 0, 0.09, tall, this.t.trim, 0.08);
    for (let k = 0; k < 5; k++) put(-0.44 + k * 0.22, -tall / 2 - 0.1 - (2 - Math.abs(k - 2)) * 0.09, 0.2, 0.28 + (2 - Math.abs(k - 2)) * 0.1, c, 0.06);
    // A little sewn-on square, the mark of the house.
    put(0, 0.15, 0.5, 0.5, this.t.trim, 0.09);
    put(0, 0.15, 0.32, 0.32, c, 0.11);
    put(0, 0.15, 0.12, 0.12, this.t.trim, 0.13);
    put(0, tall / 2 + 0.06, 1.36, 0.12, this.t.log, 0.1, Tile.bark);
    for (const s of [-1, 1]) put(s * 0.7, tall / 2 + 0.06, 0.12, 0.2, this.t.trim, 0.1, Tile.metal);
  }
  /** Creepers hanging down a wall or over a ledge. */
  vines(x: number, top: number, z: number, side: boolean, length: number) {
    for (let k = 0; k < 4; k++) {
      const o = -0.38 + k * 0.25 + this.rnd(-0.05, 0.05);
      const len = length * this.rnd(0.35, 1);
      for (let y = 0; y < len; y += 0.19) {
        const s = this.rnd(0.13, 0.27) * (1 - (y / len) * 0.4);
        const out = 0.05 + this.r() * 0.05;
        this.b.box(x + (side ? out : o + this.rnd(-0.04, 0.04)), top - y, z + (side ? o + this.rnd(-0.04, 0.04) : out), side ? 0.05 : s, 0.17, side ? s : 0.05, rgb(k % 2 ? this.t.leaf : this.t.moss), Tile.leaf);
      }
    }
  }
  /** Woven from small squares: a border, a stripe, and a mirrored motif. */
  rug(x: number, y: number, z: number, w: number, d: number) {
    const u = 0.125;
    const nx = Math.round(w / u);
    const nz = Math.round(d / u);
    const seed = Math.floor(this.r() * 3);
    const color = (i: number, j: number) => {
      const a = Math.min(i, nx - 1 - i);
      const b = Math.min(j, nz - 1 - j);
      const k = Math.min(a, b);
      if (k === 0) return this.t.trim;
      if (k === 1) return 0x2c1c28;
      if (k === 2) return (i + j) % 3 ? this.t.cloth : this.t.trim;
      const p = Math.abs(i - (nx - 1) / 2);
      const q = Math.abs(j - (nz - 1) / 2);
      const wave = (Math.round(p) + Math.round(q)) % 8;
      const petal = Math.abs((p % 8) - 4) + Math.abs((q % 8) - 4);
      if (petal < 1.5) return this.t.trim;
      if (petal < 3) return seed === 1 ? 0xd97a4a : 0x5f8f6a;
      return wave === 0 ? 0x4a2434 : this.t.cloth;
    };
    this.b.box(x, y + 0.012, z, w, 0.024, d, rgb(0x2c1c28), Tile.cloth);
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; ) {
        const c = color(i, j);
        let len = 1;
        while (i + len < nx && color(i + len, j) === c) len++;
        this.b.box(x - w / 2 + (i + len / 2) * u, y + 0.025, z - d / 2 + (j + 0.5) * u, len * u, 0.03, u, rgb(c), Tile.cloth);
        i += len;
      }
    for (let j = 0; j < nz; j += 2) for (const s of [-1, 1]) this.b.box(x + (s * w) / 2 + s * 0.05, y + 0.015, z - d / 2 + (j + 0.5) * u, 0.1, 0.02, 0.05, rgb(this.t.trim), Tile.cloth);
  }
  shelf(x: number, y: number, z: number, side: boolean) {
    const put = (o: number, h: number, w: number, l: number, dep: number, c: number, tile: number, out = 0) =>
      side ? this.b.box(x + out, y + h, z + o, dep, l, w, rgb(c), tile) : this.b.box(x + o, y + h, z + out, w, l, dep, rgb(c), tile);
    put(0, 0.9, 0.92, 1.8, 0.42, 0xd8cbb8, Tile.books);
    for (const s of [-1, 1]) put(s * 0.47, 0.92, 0.1, 1.86, 0.5, this.t.timber, Tile.bark);
    for (const h of [0.04, 0.98, 1.88]) put(0, h, 1.04, 0.1, 0.52, this.t.timber, Tile.plank);
  }
  /** Spears and a round shield leaning on a rail. */
  rack(x: number, y: number, z: number, side: boolean) {
    const at = (o: number, h: number, w: number, l: number, dep: number, c: number, tile: number, out = 0) =>
      side ? this.b.box(x + out, y + h, z + o, dep, l, w, rgb(c), tile) : this.b.box(x + o, y + h, z + out, w, l, dep, rgb(c), tile);
    for (const s of [-1, 1]) at(s * 0.55, 0.6, 0.12, 1.2, 0.12, this.t.log, Tile.bark);
    at(0, 0.95, 1.3, 0.1, 0.16, this.t.timber, Tile.plank);
    at(0, 0.35, 1.3, 0.1, 0.16, this.t.timber, Tile.plank);
    for (let k = 0; k < 3; k++) {
      at(-0.36 + k * 0.3, 0.95, 0.07, 1.8, 0.07, 0x7a5535, Tile.bark, 0.12);
      at(-0.36 + k * 0.3, 1.95, 0.13, 0.3, 0.05, 0xb9bfca, Tile.metal, 0.12);
    }
    at(0.36, 0.62, 0.56, 0.56, 0.06, this.t.cloth, Tile.plank, 0.2);
    at(0.36, 0.62, 0.2, 0.2, 0.1, this.t.trim, Tile.metal, 0.22);
  }
  /** A stone guardian leaning on its sword. */
  statue(x: number, y: number, z: number, yaw: number) {
    const s = this.t.stone;
    const d = this.t.stoneDark;
    this.b.box(x, y + 0.2, z, 1.3, 0.4, 1.3, rgb(this.t.chisel), Tile.chisel);
    this.b.box(x, y + 0.46, z, 1.05, 0.14, 1.05, rgb(d), Tile.rough);
    n.makeRotationY(yaw).setPosition(x, y + 0.53, z);
    const put = (a: number, h: number, c: number, w: number, l: number, dp: number, col = s, tile: number = Tile.rough) => this.b.add(n, a, h, c, w, l, dp, rgb(col), tile);
    for (const k of [-1, 1]) {
      put(k * 0.17, 0.35, 0, 0.27, 0.7, 0.3, d);
      put(k * 0.44, 1.12, 0.14, 0.22, 0.62, 0.26);
      put(k * 0.24, 0.92, 0.36, 0.42, 0.18, 0.18);
      put(k * 0.44, 1.46, 0, 0.36, 0.2, 0.42, this.t.chisel);
    }
    put(0, 1.05, 0, 0.66, 0.74, 0.4);
    put(0, 0.76, 0, 0.7, 0.14, 0.44, d);
    put(0, 1.74, 0, 0.44, 0.46, 0.44, this.t.chisel);
    put(0, 1.72, 0.225, 0.3, 0.07, 0.02, 0x14101a);
    put(0, 2.02, -0.02, 0.1, 0.18, 0.5, d);
    put(0, 0.42, 0.42, 0.15, 0.88, 0.07, this.t.cobble, Tile.metal);
    put(0, 0.9, 0.42, 0.5, 0.1, 0.12, d);
    put(0.1, 1.44, 0.1, 0.4, 0.08, 0.3, this.t.moss, Tile.moss);
    put(-0.1, 1.99, 0, 0.3, 0.06, 0.3, this.t.moss, Tile.moss);
    this.vines(x, y + 0.42, z + 0.66, false, 0.5);
  }
  /** A tall column standing down in the chasm. */
  chasmPillar(x: number, z: number, top: number, w: number) {
    this.b.box(x, top - 0.5, z, w, 1, w, rgb(this.t.cobble), Tile.cobble);
    this.b.box(x, top - 4, z, w * 0.96, 6, w * 0.96, rgb(this.t.stoneDark), Tile.brick);
    if (this.r() < 0.5) this.b.box(x, top + 0.03, z, w * 0.8, 0.08, w * 0.8, rgb(this.t.moss), Tile.moss);
    if (this.r() < 0.4) this.tuft(x, top, z, 6, 0.6);
  }
  fallenColumn(x: number, y: number, z: number, yaw: number) {
    n.makeRotationY(yaw).setPosition(x, y, z);
    for (let k = 0; k < 3; k++) {
      this.b.add(n, 0, 0.3, k * 0.72 - 0.7, 0.58, 0.58, 0.68, rgb(this.t.chisel), sideTop(Tile.rough, Tile.bark));
      this.b.add(n, 0, 0.3, k * 0.72 - 0.36, 0.5, 0.5, 0.06, rgb(this.t.stoneDark), Tile.rough);
    }
    this.b.add(n, 0, 0.36, 1.2, 0.8, 0.72, 0.26, rgb(this.t.chisel), Tile.chisel);
  }
}
