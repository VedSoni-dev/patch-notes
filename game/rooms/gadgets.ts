// Things in a room that do something: hit them, stand on them, get flattened by them.
// Player-friendly parts glow acid yellow when ready. Anything about to hurt gets a coral warning first.
import { Matrix4 } from "three";
import { clamp, ease } from "../core/math.ts";
import type { World } from "../core/world.ts";
import type { Enemy } from "../enemies/enemy.ts";
import { Tile } from "../gfx/atlas.ts";
import { rgb, type BoxBatch } from "../gfx/batch.ts";
import type { Hero } from "../player/hero.ts";

export const READY = 0xe6f22e;

export abstract class Gadget {
  x: number;
  z: number;
  y: number;
  /** Bodies are kept out of this radius. 0 lets everyone walk through. */
  r = 0;
  /** How close a swing or an arrow has to land. 0 means it can't be hit. */
  reach = 0;
  protected w: World;
  constructor(w: World, x: number, z: number) {
    this.w = w;
    this.x = x;
    this.z = z;
    this.y = w.room.ground(x, z);
  }
  /** Struck by a sword or an arrow, coming from this direction. */
  hit(_dx: number, _dz: number, _heavy: boolean) {}
  /** What the use button would do for this hero, or nothing. */
  offer(_h: Hero): string {
    return "";
  }
  use(_h: Hero) {}
  step(_dt: number) {}
  draw(_b: BoxBatch) {}
}

/** Hurts an enemy by a share of its health, so gadgets stay worth using all run. Elites shrug some off, bosses most of it. */
export function wound(w: World, e: Enemy, share: number, dx: number, dz: number, knock: number, quiet = false) {
  if (e.dead || e.risen < 1) return;
  const s = share * (e.boss ? 0.08 : e.elite ? 0.55 : 1);
  e.damage(Math.max(6 + w.depth * 2, e.maxHp * s), { dx, dz, knock, heavy: !quiet, quiet });
}

/** Everything standing within `r` of a point. */
export function near(w: World, x: number, z: number, r: number): Enemy[] {
  return w.enemies.filter((e) => !e.dead && e.risen >= 1 && Math.hypot(e.x - x, e.z - z) < r + e.r);
}

/** A thump that throws enemies outwards. `hurt` is what it does to heroes caught in it. */
export function blast(w: World, x: number, z: number, r: number, o: { share: number; knock?: number; hurt?: number; stun?: number }) {
  for (const e of near(w, x, z, r)) {
    const d = Math.hypot(e.x - x, e.z - z) || 1;
    if (o.stun && !e.boss) e.stun = Math.max(e.stun, o.stun);
    wound(w, e, o.share, (e.x - x) / d, (e.z - z) / d, o.knock ?? 9);
  }
  for (const p of [...w.room.props]) if (Math.hypot(p.x - x, p.z - z) < r) w.room.breakProp(p, 0, 0);
  if (o.hurt) for (const h of w.standing) if (Math.hypot(h.x - x, h.z - z) < r) h.hurt(o.hurt, x, z);
}

export type Mover = { x: number; z: number; y: number; r: number; vx: number; vz: number };
/** Everyone a moving floor should carry. */
export function riders(w: World): Mover[] {
  return [...w.standing, ...w.enemies.filter((e) => e.risen >= 1 && !e.dead && !e.boss)].filter((b) => !w.room.flying(b) && b.y < w.room.ground(b.x, b.z) + 0.2);
}

const m = new Matrix4();
/** A post with a handle to hit. `lean` is -1 or 1, and it swings over when struck. */
export function drawLever(b: BoxBatch, x: number, y: number, z: number, lean: number, ready: boolean) {
  b.box(x, y + 0.18, z, 0.78, 0.36, 0.78, rgb(0x4e4a58), Tile.metal);
  b.box(x, y + 0.4, z, 0.5, 0.12, 0.5, rgb(0x8a8594), Tile.metal);
  m.makeRotationZ(lean * -0.6).setPosition(x, y + 0.4, z);
  b.add(m, 0, 0.5, 0, 0.13, 1, 0.13, rgb(0x6d4527), Tile.bark);
  b.add(m, 0, 1.08, 0, 0.34, 0.34, 0.34, rgb(ready ? READY : 0x7a7566), Tile.gem, ready ? 1.2 : 0);
}

/** Scenery that moves. Nobody can touch it. */
export class Scenery extends Gadget {
  private paint: (b: BoxBatch, time: number) => void;
  private tick: ((dt: number) => void) | undefined;
  constructor(w: World, paint: (b: BoxBatch, time: number) => void, tick?: (dt: number) => void) {
    super(w, 0, 0);
    this.paint = paint;
    this.tick = tick;
  }
  override step(dt: number) {
    this.tick?.(dt);
  }
  override draw(b: BoxBatch) {
    this.paint(b, this.w.time);
  }
}

/** A sheet of falling water or metal, made of blocks that slide down it. */
export function falls(b: BoxBatch, time: number, x: number, z: number, top: number, bottom: number, wide: number, side: boolean, color: number, light: number, glow = 0) {
  const tall = top - bottom;
  b.box(x, (top + bottom) / 2, z, side ? 0.16 : wide, tall, side ? wide : 0.16, rgb(color), glow ? Tile.lava : Tile.water, glow || 0.15);
  const n = Math.round(wide * 4);
  for (let k = 0; k < n; k++) {
    const p = (time * (0.5 + (k % 3) * 0.14) + k * 0.37) % 1;
    const o = ((k * 0.618) % 1 - 0.5) * (wide - 0.2);
    const y = top - p * tall;
    b.box(x + (side ? 0.12 : o), y, z + (side ? o : 0.12), side ? 0.08 : 0.16, 0.7, side ? 0.16 : 0.08, rgb(light), 0, glow ? glow * 1.2 : 0.35);
  }
  for (let k = 0; k < 5; k++) {
    const p = (time * 1.6 + k / 5) % 1;
    b.box(x + (side ? 0.3 : (k - 2) * wide * 0.2), bottom + 0.1 + p * 0.4, z + (side ? (k - 2) * wide * 0.2 : 0.3), 0.3 * (1 - p), 0.3 * (1 - p), 0.3 * (1 - p), rgb(light), 0, glow || 0.4);
  }
}

/** Kick a mushroom, get thrown. Works on monsters too, and whoever lands makes a dent. */
export class Bouncer extends Gadget {
  private squash = 0;
  private rest = 0;
  private hue: number;
  private size: number;
  constructor(w: World, x: number, z: number, hue: number, size = 1) {
    super(w, x, z);
    this.hue = hue;
    this.size = size;
    this.reach = 0.8;
  }
  private boing(b: Mover, dx: number, dz: number) {
    const { w } = this;
    const spot = w.room.landing(b, dx, dz, 5.6);
    if (!spot) return;
    this.squash = 1;
    this.rest = 0.25;
    w.sound("hop", this.x, 1.1, 0.7);
    w.sound("potion", this.x, 0.3, 1.8);
    w.parts.burst(this.x, 0.9, this.z, { color: [this.hue, 0xfff0c8], count: 14, speed: 2.6, up: 4.5, size: 0.11, life: 0.8, glow: 1.2 });
    const friend = w.heroes.some((h) => h === b);
    w.room.fling(b, spot.x, spot.z, 2.6, 0.62, () => {
      w.arcs.ring(b.x, b.z, 2.5, friend ? READY : this.hue, 0.45, 2);
      w.sound("slam", b.x, 0.7, 1.2);
      w.stage.shake(0.22);
      w.parts.burst(b.x, 0.1, b.z, { color: [0x8f8886, this.hue], count: 14, speed: 4, up: 3.4, size: 0.14 });
      for (const e of near(w, b.x, b.z, 2.3)) {
        const d = Math.hypot(e.x - b.x, e.z - b.z) || 1;
        wound(w, e, friend ? 0.3 : 0.22, (e.x - b.x) / d, (e.z - b.z) / d, 8);
      }
    });
  }
  /** Hitting one from the side pops anything standing on or next to it. */
  override hit(dx: number, dz: number) {
    this.squash = 1;
    for (const e of near(this.w, this.x, this.z, 1.5)) if (!e.boss && !this.w.room.flying(e)) this.boing(e, dx, dz);
  }
  override step(dt: number) {
    this.squash = Math.max(0, this.squash - dt * 2.4);
    this.rest -= dt;
    if (this.rest > 0) return;
    for (const b of riders(this.w)) {
      const s = Math.hypot(b.vx, b.vz);
      if (Math.hypot(b.x - this.x, b.z - this.z) < 0.62 * this.size && s > 0.8) return this.boing(b, b.vx / s, b.vz / s);
    }
  }
  override draw(b: BoxBatch) {
    const { x, y, z, size } = this;
    const q = 1 - Math.sin(this.squash * Math.PI) * 0.45 + Math.sin(this.squash * 22) * this.squash * 0.1;
    const breathe = 1 + Math.sin(this.w.time * 2 + x) * 0.03;
    const h = 0.62 * size * q;
    const wide = (1.5 * size * breathe) / Math.sqrt(q);
    b.box(x, y + h * 0.4, z, 0.5 * size, h * 0.8, 0.5 * size, rgb(0xf2e4cc), Tile.rough);
    b.box(x, y + h * 0.78, z, wide * 1.04, 0.12, wide * 0.8, rgb(0xf8d8c0), Tile.rough, 0.3);
    b.box(x, y + h, z, wide, 0.34 * q, wide * 0.72, rgb(this.hue), Tile.rough, 0.35);
    b.box(x, y + h, z, wide * 0.72, 0.34 * q, wide, rgb(this.hue), Tile.rough, 0.35);
    b.box(x, y + h + 0.2 * q, z, wide * 0.62, 0.16 * q, wide * 0.62, rgb(this.hue), Tile.rough, 0.45);
    for (const [a, c, s] of [[0.3, 0.1, 0.24], [-0.22, 0.26, 0.18], [-0.1, -0.3, 0.26], [0.42, -0.24, 0.15]] as const) b.box(x + a * wide * 0.72, y + h + 0.21 * q, z + c * wide * 0.72, s * size, 0.18 * q, s * size, rgb(0xfff4dc), 0, 0.7);
  }
}

/** Bees. Break the hive and they go for the nearest monster. If there isn't one, that leaves you. */
export class Hive extends Gadget {
  private angry = 0;
  private refill = 0;
  private swing = 0;
  private sx = 0;
  private sz = 0;
  private bite = 0;
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.reach = 0.7;
    this.r = 0.35;
  }
  override hit(dx: number, dz: number) {
    this.swing = 1;
    if (this.refill > 0) return void this.w.sound("tick", this.x);
    this.angry = 6;
    this.refill = 13;
    this.sx = this.x + dx;
    this.sz = this.z + dz;
    this.w.sound("smash", this.x, 0.9, 1.3);
    this.w.sound("windup", this.x, 0.7, 2);
    this.w.parts.burst(this.x, 1.5, this.z, { color: [0xffb52e, 0xd98a1e, 0xffe08a], count: 24, speed: 3, up: 3, size: 0.13, glow: 0.7 });
  }
  override step(dt: number) {
    const { w } = this;
    this.swing = Math.max(0, this.swing - dt * 1.3);
    this.refill = Math.max(0, this.refill - dt);
    if (this.angry <= 0) return;
    this.angry -= dt;
    this.bite -= dt;
    const list = w.enemies.filter((e) => !e.dead && e.risen >= 1 && e.state !== "asleep");
    const prey: { x: number; z: number } | undefined = list.sort((a, b) => Math.hypot(a.x - this.sx, a.z - this.sz) - Math.hypot(b.x - this.sx, b.z - this.sz))[0] ?? w.closest(this.sx, this.sz);
    if (!prey) return;
    const dx = prey.x - this.sx;
    const dz = prey.z - this.sz;
    const d = Math.hypot(dx, dz) || 1;
    const s = Math.min(d, 6.4 * dt);
    this.sx += (dx / d) * s;
    this.sz += (dz / d) * s;
    if (this.bite > 0 || d > 1) return;
    this.bite = 0.38;
    w.sound("bite", this.sx, 0.35, 2);
    if (list.length) for (const e of near(w, this.sx, this.sz, 1.1)) wound(w, e, 0.075, 0, 0, 0, true);
    else for (const h of w.standing) if (Math.hypot(h.x - this.sx, h.z - this.sz) < 0.9) h.hurt(3, this.sx, this.sz);
  }
  override draw(b: BoxBatch) {
    const { x, y, z } = this;
    const t = this.w.time;
    b.box(x, y + 1.35, z, 0.2, 2.7, 0.2, rgb(0x5b4a45), Tile.bark);
    b.box(x + 0.42, y + 2.55, z, 1, 0.16, 0.16, rgb(0x5b4a45), Tile.bark);
    m.makeRotationZ(Math.sin(t * 9) * this.swing * 0.6).setPosition(x + 0.75, y + 2.45, z);
    const full = this.refill <= 0;
    for (const [h, s] of [[-0.12, 0.36], [-0.36, 0.62], [-0.62, 0.74], [-0.88, 0.6], [-1.08, 0.34]] as const) b.add(m, 0, h, 0, s, 0.24, s, rgb(full ? 0xe8a02e : 0x8a6a3e), Tile.bark, full ? 0.3 : 0);
    b.add(m, 0, -0.62, 0.37, 0.2, 0.2, 0.04, rgb(0x2a1a10));
    const n = this.angry > 0 ? 16 : full ? 3 : 0;
    for (let k = 0; k < n; k++) {
      const wild = this.angry > 0;
      const a = t * (wild ? 7 : 2.4) + k * 2.4;
      const r = wild ? 0.35 + (k % 4) * 0.17 : 0.7;
      const px = (wild ? this.sx : x + 0.75) + Math.sin(a) * r;
      const pz = (wild ? this.sz : z) + Math.cos(a * 1.13) * r;
      const py = (wild ? this.w.room.ground(this.sx, this.sz) + 1 : y + 1.8) + Math.sin(a * 1.7 + k) * 0.4;
      b.box(px, py, pz, 0.15, 0.13, 0.15, rgb(k % 2 ? 0xffc62e : 0x2a1c14), 0, k % 2 ? 0.9 : 0);
      b.box(px, py + 0.1, pz, 0.24, 0.03, 0.08, rgb(0xeaf4ff), 0, 0.4);
    }
  }
}

/** Hit the winch, and the chandelier it's tied to comes down on everyone under it. */
export class Chandelier extends Gadget {
  private cx: number;
  private cz: number;
  private high = 5.4;
  /** hanging, about to fall, on the floor, being hauled back up */
  private state: "up" | "slip" | "down" | "haul" = "up";
  private t = 0;
  private sway = 0;
  private spin = 0;
  constructor(w: World, x: number, z: number, cx: number, cz: number) {
    super(w, x, z);
    this.cx = cx;
    this.cz = cz;
    this.reach = 0.7;
    this.r = 0.45;
  }
  private get lift() {
    const p = clamp(this.t / (this.state === "slip" ? 0.5 : 2.6));
    return this.state === "up" ? this.high : this.state === "slip" ? this.high * (1 - clamp((p - 0.35) / 0.65) ** 2.2) + 0.35 : this.state === "down" ? 0.35 : 0.35 + (this.high - 0.35) * ease.inOut(p);
  }
  override hit() {
    if (this.state !== "up") return void this.w.sound("tick", this.x);
    this.state = "slip";
    this.t = 0;
    this.w.sound("crack", this.x, 1, 1.4);
    this.w.sound("drop", this.x, 0.8, 0.6);
    this.w.parts.burst(this.x, 1, this.z, { color: [0xb09468, 0xe6f22e], count: 12, speed: 3, up: 4, size: 0.1 });
  }
  override step(dt: number) {
    const { w } = this;
    this.t += dt;
    this.sway += dt;
    if (this.state === "slip") {
      this.spin += dt * 30;
      if (this.t < 0.5) return;
      this.state = "down";
      this.t = 0;
      w.sound("slam", this.cx, 1.3, 0.8);
      w.sound("smash", this.cx, 1.2, 0.7);
      w.stage.shake(0.6);
      w.hitstop(0.08);
      w.stage.flash(this.cx, 1.4, this.cz, 0xffc060, 34, 0.35);
      w.arcs.ring(this.cx, this.cz, 3.4, 0xffb040, 0.5, 2.2);
      w.parts.burst(this.cx, 0.4, this.cz, { color: [0xffd257, 0xfff0c8, 0xe8a02e], count: 46, speed: 6, up: 6, size: 0.13, life: 1.1, glow: 1.4 });
      blast(w, this.cx, this.cz, 2.5, { share: 0.7, knock: 10, hurt: 16, stun: 0.8 });
    } else if (this.state === "down" && this.t > 5) {
      this.state = "haul";
      this.t = 0;
    } else if (this.state === "haul") {
      this.spin += dt * 6;
      if (this.t >= 2.6) this.state = "up";
    }
  }
  override draw(b: BoxBatch) {
    const { x, y, z, cx, cz } = this;
    const ready = this.state === "up";
    const g = this.w.room.ground(cx, cz);
    // The winch.
    b.box(x, y + 0.12, z, 0.8, 0.24, 0.8, rgb(0x4e3a30), Tile.plank);
    for (const s of [-1, 1]) b.box(x + s * 0.32, y + 0.6, z, 0.14, 1, 0.5, rgb(0x6d4a30), Tile.plank);
    m.makeRotationX(this.spin).setPosition(x, y + 0.8, z);
    b.add(m, 0, 0, 0, 0.5, 0.36, 0.36, rgb(0xb09468), Tile.bark);
    b.add(m, 0.46, 0, 0, 0.08, 0.7, 0.1, rgb(ready ? READY : 0x7a7566), Tile.metal, ready ? 1 : 0);
    // Rope up, across, and down.
    const rope = rgb(0xb09468);
    const top = 7.2;
    b.box(x, y + 1 + (top - y - 1) / 2, z, 0.08, top - y - 1, 0.08, rope, Tile.bark);
    const long = Math.hypot(cx - x, cz - z);
    m.makeRotationY(Math.atan2(cx - x, cz - z)).setPosition((x + cx) / 2, top, (z + cz) / 2);
    b.add(m, 0, 0, 0, 0.08, 0.08, long, rope, Tile.bark);
    const h = this.lift + g;
    b.box(cx, (h + 1.4 + top) / 2, cz, 0.09, Math.max(0.1, top - h - 1.4), 0.09, rope, Tile.bark);
    // The chandelier: two rings of brass with candles.
    const tilt = this.state === "down" ? 0.13 : Math.sin(this.sway * 1.3) * 0.04;
    const gold = rgb(0xd9a23a);
    for (const [ring, rad, up, n] of [[0, 1.9, 0, 12], [1, 1.1, 0.75, 8]] as const)
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + ring * 0.2;
        m.makeRotationZ(tilt).setPosition(cx, h, cz);
        const px = Math.sin(a) * rad;
        const pz = Math.cos(a) * rad;
        const bar = new Matrix4().makeRotationY(a).setPosition(px, up + 0.1, pz).premultiply(m);
        b.add(bar, 0, 0, 0, ring ? 0.94 : 1.06, 0.2, 0.2, gold, Tile.metal, 0.12);
        b.add(bar, 0, 0.12, 0, 0.34, 0.08, 0.34, gold, Tile.metal, 0.12);
        if (k % 2 === 0) {
          b.add(m, px, up + 0.34, pz, 0.13, 0.34, 0.13, rgb(0xf4ead4));
          if (this.state !== "down" || this.t < 0.5) b.add(m, px, up + 0.6 + Math.sin(this.w.time * 9 + k) * 0.02, pz, 0.12, 0.2, 0.12, rgb(0xffa030), 0, 1.6);
        }
      }
    m.makeRotationZ(tilt).setPosition(cx, h, cz);
    for (const s of [0, Math.PI / 2]) b.add(m, 0, 0.1, 0, s ? 0.14 : 3.8, 0.12, s ? 3.8 : 0.14, gold, Tile.metal);
    b.add(m, 0, 0.8, 0, 0.24, 1.5, 0.24, gold, Tile.metal);
    // What it will land on.
    const c = rgb(this.state === "slip" ? 0xff5a36 : ready ? READY : 0x6a6458);
    for (let k = 0; k < 28; k++) {
      const a = (k / 28) * Math.PI * 2;
      const px = cx + Math.sin(a) * 2.5;
      const pz = cz + Math.cos(a) * 2.5;
      if (!this.w.room.isVoid(px, pz)) b.box(px, this.w.room.ground(px, pz) + 0.04, pz, 0.2, 0.04, 0.2, c, 0, this.state === "slip" ? 1.6 : ready ? 0.45 : 0);
    }
  }
}

/** One good swing at the bell stuns the whole room and knocks every bullet out of the air. */
export class Bell extends Gadget {
  private rest = 0;
  private swing = 0;
  private dirX = 1;
  private dirZ = 0;
  private wave = 99;
  private rung = new Set<object>();
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.reach = 1.35;
  }
  override hit(dx: number, dz: number) {
    const { w } = this;
    this.swing = 1;
    this.dirX = dx;
    this.dirZ = dz;
    if (this.rest > 0) return void w.sound("tick", this.x, 0.8, 0.6);
    this.rest = 11;
    this.wave = 0;
    this.rung.clear();
    w.sound("gate", this.x, 1.3, 0.55);
    w.sound("legend", this.x, 1, 0.5);
    w.sound("slam", this.x, 0.9, 0.5);
    w.stage.shake(0.55);
    w.stage.flash(this.x, 2, this.z, 0xffe08a, 40, 0.5);
    for (const k of [0, 1, 2]) w.arcs.ring(this.x, this.z, 11 - k * 1.5, k ? 0xffd257 : READY, 0.75 + k * 0.16, 2);
  }
  override step(dt: number) {
    const { w } = this;
    this.rest = Math.max(0, this.rest - dt);
    this.swing = Math.max(0, this.swing - dt * 0.45);
    if (this.wave > 12) return;
    this.wave += dt * 17;
    w.bullets.list = w.bullets.list.filter((b) => {
      if (Math.hypot(b.x - this.x, b.z - this.z) > this.wave) return true;
      w.parts.burst(b.x, 0.7, b.z, { color: [0xffe08a, 0xffffff], count: 3, speed: 1.6, up: 2, size: 0.08, life: 0.4, glow: 1.4 });
      return false;
    });
    for (const e of near(w, this.x, this.z, this.wave)) {
      if (this.rung.has(e)) continue;
      this.rung.add(e);
      const d = Math.hypot(e.x - this.x, e.z - this.z) || 1;
      if (!e.boss) e.stun = Math.max(e.stun, 2.4);
      wound(w, e, 0.16, (e.x - this.x) / d, (e.z - this.z) / d, 5);
    }
  }
  override draw(b: BoxBatch) {
    const { x, y, z } = this;
    const ready = this.rest <= 0;
    const a = Math.sin(this.w.time * 5.2) * this.swing * 0.55;
    m.makeRotationZ(-a * this.dirX).setPosition(x, y + 4.2, z);
    const tip = new Matrix4().makeRotationX(a * this.dirZ);
    m.multiply(tip);
    const brass = rgb(0xd29a34);
    const glow = ready ? 0.22 : 0;
    b.add(m, 0, -0.3, 0, 0.3, 0.6, 0.3, rgb(0x5a5665), Tile.metal);
    for (const [h, s, t] of [[-0.75, 1, 0.4], [-1.2, 1.36, 0.6], [-1.85, 1.6, 0.8], [-2.45, 1.86, 0.5], [-2.8, 2.24, 0.26]] as const) {
      b.add(m, 0, h, 0, s, t, s * 0.74, brass, Tile.metal, glow);
      b.add(m, 0, h, 0, s * 0.74, t, s, brass, Tile.metal, glow);
    }
    for (const h of [-1.5, -2.25]) b.add(m, 0, h, 0, 1.68 + (h < -2 ? 0.16 : 0), 0.1, 1.68 + (h < -2 ? 0.16 : 0), rgb(ready ? READY : 0x8a6a2a), Tile.metal, ready ? 0.9 : 0);
    b.add(m, 0, -3, 0, 0.42, 0.4, 0.42, rgb(0x6a4a24), Tile.metal);
    // How soon it can ring again, as a circle of studs around it.
    for (let k = 0; k < 24; k++) {
      const on = k / 24 < 1 - this.rest / 11;
      const q = (k / 24) * Math.PI * 2;
      b.box(x + Math.sin(q) * 1.9, y + 0.05, z + Math.cos(q) * 1.9, 0.2, 0.05, 0.2, rgb(on ? READY : 0x7a6a50), 0, on ? 0.7 : 0);
    }
  }
}

/** Hit it, count to one, and everything standing in water regrets it. */
export class Pylon extends Gadget {
  private static live = new WeakMap<object, { t: number; by: Pylon }>();
  private t = 0;
  private state: "ready" | "charge" | "zap" | "rest" = "ready";
  private tick = 0;
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.reach = 0.75;
  }
  private get grid() {
    let g = Pylon.live.get(this.w.room);
    if (!g) Pylon.live.set(this.w.room, (g = { t: 0, by: this }));
    return g;
  }
  override hit() {
    const { w } = this;
    if (this.state !== "ready") return void w.sound("tick", this.x);
    this.state = "charge";
    this.t = 0;
    w.sound("charge", this.x, 1, 1.5);
  }
  override step(dt: number) {
    const { w } = this;
    this.t += dt;
    if (this.state === "charge" && this.t > 0.75) {
      this.state = "zap";
      this.t = this.tick = 0;
      this.grid.t = 1.5;
      this.grid.by = this;
      w.sound("crit", this.x, 1.2, 0.6);
      w.sound("burst", this.x, 1, 1.6);
      w.stage.shake(0.5);
      w.stage.flash(this.x, 2, this.z, 0x8ff0ff, 45, 0.6);
    } else if (this.state === "zap") {
      this.tick -= dt;
      if (this.tick <= 0) {
        this.tick = 0.36;
        for (const e of w.enemies) {
          if (e.dead || e.risen < 1 || !w.room.wet(e.x, e.z)) continue;
          if (!e.boss) e.stun = Math.max(e.stun, 0.5);
          wound(w, e, 0.17, 0, 0, 0);
          w.parts.burst(e.x, 0.8, e.z, { color: [0xbff6ff, 0x5ad1ff], count: 7, speed: 3, up: 4, size: 0.09, life: 0.4, glow: 2 });
        }
        for (const h of w.standing) if (w.room.wet(h.x, h.z)) h.hurt(10, h.x - h.vx * 0.1, h.z - h.vz * 0.1);
      }
      if (this.t > 1.5) (this.state = "rest"), (this.t = 0);
    } else if (this.state === "rest" && this.t > 6.5) {
      this.state = "ready";
      w.sound("tick", this.x, 0.6, 1.5);
    }
    if (this.grid.by === this) this.grid.t = Math.max(0, this.grid.t - dt);
  }
  override draw(b: BoxBatch) {
    const { x, y, z, w } = this;
    const hot = this.state === "zap" ? 1 : this.state === "charge" ? this.t / 0.75 : 0;
    const ready = this.state === "ready";
    b.box(x, y + 0.2, z, 1, 0.4, 1, rgb(0x3f5a62), Tile.chisel);
    b.box(x, y + 1.3, z, 0.44, 1.9, 0.44, rgb(0x54707a), Tile.metal);
    for (let k = 0; k < 4; k++) b.box(x, y + 0.7 + k * 0.42, z, 0.86 - k * 0.09, 0.13, 0.86 - k * 0.09, rgb(hot > k / 4 ? 0x8ff0ff : 0xc87a3a), Tile.metal, hot > k / 4 ? 1.4 : 0.05);
    const s = 0.5 + hot * 0.2 + Math.sin(w.time * 3 + x) * 0.03;
    m.makeRotationY(w.time * (1 + hot * 12)).setPosition(x, y + 2.65, z);
    b.add(m, 0, 0, 0, s, s, s, rgb(hot ? 0xd8fbff : ready ? READY : 0x47606a), Tile.gem, hot ? 1.8 : ready ? 1 : 0);
    if (this.state === "charge" || this.state === "zap") this.sparks(b);
  }
  /** Jagged light across the water: warning first, then the real thing. */
  private sparks(b: BoxBatch) {
    const { w } = this;
    const zap = this.state === "zap";
    const step = Math.floor(w.time * 18);
    for (let k = 0; k < (zap ? 170 : 60); k++) {
      const q = Math.sin(k * 127.1 + step * 3.7) * 43758.5;
      const e = Math.sin(k * 311.7 + step * 1.3) * 24634.6;
      const px = (q - Math.floor(q)) * 24 - 12;
      const pz = (e - Math.floor(e)) * 20 - 10;
      if (!w.room.wet(px, pz)) continue;
      const long = 0.5 + ((k * 7) % 5) * 0.2;
      m.makeRotationY((k * 1.7 + step) % 6.28).setPosition(px, -0.08, pz);
      b.add(m, 0, 0, 0, 0.07, zap ? 0.2 : 0.04, long, rgb(zap ? 0xd8fbff : 0x5ad1ff), 0, zap ? 1.6 : 0.8);
      b.add(m, 0.16, 0, long * 0.5, 0.3, zap ? 0.14 : 0.04, 0.07, rgb(0x8ff0ff), 0, zap ? 1.5 : 0.7);
    }
  }
}

/** Pushes whoever stands in the water along with it. */
export class Current extends Gadget {
  private dx: number;
  private dz: number;
  constructor(w: World, dx: number, dz: number) {
    super(w, 0, 0);
    this.dx = dx;
    this.dz = dz;
  }
  override step(dt: number) {
    const { room } = this.w;
    for (const b of riders(this.w)) if (room.wet(b.x, b.z)) room.carry(b, this.dx * dt, this.dz * dt);
  }
  override draw(b: BoxBatch) {
    const t = this.w.time;
    const yaw = Math.atan2(this.dx, this.dz);
    const speed = Math.hypot(this.dx, this.dz);
    for (let k = 0; k < 70; k++) {
      const p = (t * speed * 0.09 + k * 0.618) % 1;
      const across = ((k * 0.377) % 1) * 26 - 13;
      const px = this.dx ? p * 26 - 13 : across;
      const pz = this.dz ? p * 22 - 11 : across * 0.8;
      if (!this.w.room.wet(px, pz)) continue;
      m.makeRotationY(yaw).setPosition(px, -0.13, pz);
      const s = Math.sin(p * Math.PI);
      b.add(m, 0, 0, 0, 0.08, 0.02, 0.9 * s, rgb(0xd8f6f4), 0, 0.5);
    }
  }
}

interface Shard { x: number; z: number; y: number; yaw: number; t: number; hits: Set<object> }
/** Bursts into flying splinters that cut monsters, and set off any other crystal they reach. */
export class Crystal extends Gadget {
  private grown = 1;
  private shards: Shard[] = [];
  private hue: number;
  private seed = Math.random() * 6;
  private fuse = -1;
  private aim = 0;
  constructor(w: World, x: number, z: number, hue: number) {
    super(w, x, z);
    this.hue = hue;
    this.reach = 0.75;
    this.r = 0.5;
  }
  override hit(dx: number, dz: number) {
    if (this.grown < 1 || this.fuse >= 0) return;
    this.aim = Math.atan2(dx, dz);
    this.fuse = 0.09;
  }
  private pop() {
    const { w } = this;
    this.grown = 0;
    this.r = 0;
    w.sound("smash", this.x, 1, 1.6);
    w.sound("crit", this.x, 0.7, 1.5);
    w.stage.shake(0.22);
    w.stage.flash(this.x, this.y + 1, this.z, this.hue, 26, 0.3);
    w.arcs.ring(this.x, this.z, 2, this.hue, 0.4, 2);
    w.parts.burst(this.x, 0.8, this.z, { color: [this.hue, 0xffffff], count: 22, speed: 4, up: 5, size: 0.13, glow: 1.2, tile: Tile.gem });
    for (let k = 0; k < 11; k++) this.shards.push({ x: this.x, z: this.z, y: this.y + 0.8, yaw: this.aim + (k / 11) * Math.PI * 2, t: 0, hits: new Set([this]) });
  }
  override step(dt: number) {
    const { w } = this;
    if (this.fuse >= 0 && (this.fuse -= dt) < 0) this.pop();
    if (this.grown < 1 && !this.shards.length) {
      this.grown = Math.min(1, this.grown + dt / 9);
      // Don't trap anyone who's standing where it grows back.
      if (this.grown > 0.5 && ![...w.standing, ...w.enemies].some((b) => Math.hypot(b.x - this.x, b.z - this.z) < 0.9)) this.r = 0.5;
    }
    this.shards = this.shards.filter((s) => {
      s.t += dt;
      s.x += Math.sin(s.yaw) * 13 * dt;
      s.z += Math.cos(s.yaw) * 13 * dt;
      if (s.t > 0.62 || w.room.stopsArrow(s.x, s.y + 0.4, s.z)) return false;
      for (const e of near(w, s.x, s.z, 0.25)) {
        if (s.hits.has(e)) continue;
        s.hits.add(e);
        wound(w, e, 0.22, Math.sin(s.yaw), Math.cos(s.yaw), 5);
        w.parts.burst(e.x, 0.9, e.z, { color: [this.hue, 0xffffff], count: 5, speed: 3, up: 3, size: 0.09, glow: 1.3 });
      }
      const other = w.room.gadgetAt(s.x, s.z, 0.1);
      if (other instanceof Crystal && other !== this) {
        other.hit(Math.sin(s.yaw), Math.cos(s.yaw));
        return false;
      }
      return true;
    });
  }
  override draw(b: BoxBatch) {
    const { x, y, z } = this;
    const g = ease.outBack(this.grown);
    const ready = this.grown >= 1;
    const pulse = ready ? 0.62 + Math.sin(this.w.time * 2.5 + this.seed) * 0.14 : 0.15;
    b.box(x, y + 0.08, z, 1, 0.18, 1, rgb(0x4a3560), Tile.rough);
    if (g > 0.03)
      for (const [a, c, tilt, h, s] of [[0, 0, 0, 1.75, 0.46], [0.3, 0.1, 0.42, 1.15, 0.32], [-0.28, 0.16, 0.5, 1, 0.3], [0.04, -0.32, 0.36, 1.3, 0.3], [-0.2, -0.2, 0.7, 0.75, 0.24]] as const) {
        m.makeRotationY(this.seed + a * 9).multiply(new Matrix4().makeRotationX(tilt)).setPosition(x + a, y + 0.1, z + c);
        b.add(m, 0, (h * g) / 2, 0, s, h * g, s, rgb(this.hue), Tile.gem, pulse);
        b.add(m, 0, h * g, 0, s * 0.55, 0.24 * g, s * 0.55, rgb(0xfff0ff), Tile.gem, pulse + 0.3);
      }
    for (const s of this.shards) {
      m.makeRotationY(s.yaw).setPosition(s.x, s.y, s.z);
      b.add(m, 0, 0, 0, 0.17, 0.17, 0.8, rgb(this.hue), Tile.gem, 1.4);
      b.add(m, 0, 0, 0.35, 0.09, 0.09, 0.4, rgb(0xffffff), 0, 1.4);
    }
  }
}

/** Ice keeps you going the way you were going. */
export class IceFloor extends Gadget {
  private slide = new WeakMap<object, { x: number; z: number }>();
  override step(dt: number) {
    const { w } = this;
    for (const b of riders(w)) {
      let s = this.slide.get(b);
      if (!s) this.slide.set(b, (s = { x: 0, z: 0 }));
      const icy = w.room.groundAt(b.x, b.z) === "ice";
      // Slow to follow what the feet want, so it lags behind on every turn and stop.
      const k = icy ? 1 - Math.exp(-2.1 * dt) : 1;
      s.x += (b.vx - s.x) * k;
      s.z += (b.vz - s.z) * k;
      if (!icy) continue;
      w.room.carry(b, (s.x - b.vx) * dt * 0.72, (s.z - b.vz) * dt * 0.72);
      if (Math.random() < dt * 14 && Math.hypot(s.x - b.vx, s.z - b.vz) > 3) w.parts.burst(b.x, 0.05, b.z, { color: [0xffffff, 0xcdeffc], count: 2, speed: 1.4, up: 1.6, size: 0.08, life: 0.5 });
    }
  }
}

/** Kick it. It keeps going until it finds a wall, and takes everyone in the way along. */
export class IceBlock extends Gadget {
  private home: { x: number; z: number };
  private vx = 0;
  private vz = 0;
  private gone = 0;
  private fall = 0;
  private hits = new Set<object>();
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.home = { x, z };
    this.reach = 0.85;
    this.r = 0.62;
  }
  override hit(dx: number, dz: number, heavy: boolean) {
    const { w } = this;
    if (this.gone > 0) return;
    // Straight lines only, like a proper puzzle block.
    const along = Math.abs(dx) > Math.abs(dz);
    const s = heavy ? 17 : 13.5;
    this.vx = along ? Math.sign(dx) * s : 0;
    this.vz = along ? 0 : Math.sign(dz || 1) * s;
    this.hits.clear();
    w.sound("hitbig", this.x, 1, 1.5);
    w.sound("roll", this.x, 0.8, 0.7);
    w.stage.shake(0.2);
    w.parts.burst(this.x - dx * 0.6, 0.6, this.z - dz * 0.6, { color: [0xffffff, 0xaee4ff], count: 12, speed: 3, up: 3, size: 0.1 });
  }
  private shatter() {
    const { w } = this;
    w.sound("smash", this.x, 1.2, 1.1);
    w.stage.shake(0.35);
    w.arcs.ring(this.x, this.z, 2.4, 0xaee4ff, 0.4, 2);
    w.parts.burst(this.x, 0.6, this.z, { color: [0xffffff, 0xaee4ff, 0x7cc6ee], count: 40, speed: 5, up: 5.5, size: 0.22, life: 1.1, tile: Tile.gem, glow: 0.2 });
    for (const e of near(w, this.x, this.z, 1.7)) {
      e.chill = Math.max(e.chill, 2.5);
      wound(w, e, 0.25, Math.sign(this.vx), Math.sign(this.vz), 7);
    }
    this.vx = this.vz = this.r = 0;
    this.gone = 6;
  }
  override step(dt: number) {
    const { w } = this;
    if (this.gone > 0) {
      this.gone -= dt;
      if (this.gone > 0) return;
      this.x = this.home.x;
      this.z = this.home.z;
      this.fall = 8;
    }
    if (this.fall > 0) {
      this.fall = Math.max(0, this.fall - dt * 15);
      if (this.fall === 0) {
        this.r = 0.62;
        w.sound("slam", this.x, 0.6, 1.5);
        blast(w, this.x, this.z, 1, { share: 0.2, knock: 6 });
        w.parts.burst(this.x, 0.1, this.z, { color: 0xffffff, count: 14, speed: 3, up: 2, size: 0.12 });
      }
      return;
    }
    const speed = Math.hypot(this.vx, this.vz);
    if (speed < 0.1) return;
    for (let k = 0; k < 2; k++) {
      this.x += (this.vx * dt) / 2;
      this.z += (this.vz * dt) / 2;
      const nx = this.x + Math.sign(this.vx) * 0.55;
      const nz = this.z + Math.sign(this.vz) * 0.55;
      const other = w.room.gadgets.find((g) => g !== this && g instanceof IceBlock && g.gone <= 0 && Math.hypot(g.x - this.x, g.z - this.z) < 1.15) as IceBlock | undefined;
      if (other) other.hit(Math.sign(this.vx), Math.sign(this.vz), false);
      if (other || w.room.isVoid(nx, nz) || w.room.solid(nx, nz, w.room.ground(this.x, this.z))) return this.shatter();
    }
    this.y = w.room.ground(this.x, this.z);
    for (const e of near(w, this.x, this.z, 0.7)) {
      if (this.hits.has(e)) continue;
      this.hits.add(e);
      e.chill = Math.max(e.chill, 2);
      wound(w, e, 0.55, this.vx / speed, this.vz / speed, 13);
      w.sound("hitbig", e.x);
    }
    if (Math.random() < dt * 50) w.parts.burst(this.x, 0.05, this.z, { color: [0xffffff, 0xcdeffc], count: 2, speed: 1.6, up: 1.6, size: 0.1, life: 0.5 });
  }
  override draw(b: BoxBatch) {
    if (this.gone > 0) return;
    const { x, z } = this;
    const y = this.y + this.fall;
    b.box(x, y + 0.6, z, 1.16, 1.16, 1.16, rgb(0x8fd4f4), Tile.ice, 0.18);
    b.box(x, y + 0.6, z, 0.9, 1.2, 0.9, rgb(0xd8f4ff), Tile.ice, 0.25);
    for (const s of [-1, 1]) for (const c of [-1, 1]) b.box(x + s * 0.55, y + 0.6, z + c * 0.55, 0.1, 1.2, 0.1, rgb(0xffffff), 0, 0.4);
    if (this.fall > 0) for (let k = 0; k < 12; k++) b.box(x + Math.sin((k / 12) * 6.28) * 0.8, this.y + 0.05, z + Math.cos((k / 12) * 6.28) * 0.8, 0.15, 0.04, 0.15, rgb(0x5a8aa0), 0, 0.3);
  }
}

/** Moving floors. One of these runs every belt in the room. */
export class Belts extends Gadget {
  way = 1;
  private cells: { x: number; z: number; dx: number; dz: number }[];
  private map = new Map<number, { dx: number; dz: number }>();
  constructor(w: World, cells: { i: number; j: number; dx: number; dz: number }[]) {
    super(w, 0, 0);
    this.cells = cells.map((c) => ({ x: w.room.cx(c.i), z: w.room.cz(c.j), dx: c.dx, dz: c.dz }));
    for (const c of cells) this.map.set(c.j * 100 + c.i, c);
  }
  private speed = 2.6;
  override step(dt: number) {
    const { room } = this.w;
    this.speed += (this.way * 2.6 - this.speed) * Math.min(1, dt * 3);
    for (const b of riders(this.w)) {
      const c = this.map.get(Math.floor(b.z + 10) * 100 + Math.floor(b.x + 12));
      if (c) room.carry(b, c.dx * this.speed * dt, c.dz * this.speed * dt);
    }
    this.roll += this.speed * dt;
  }
  private roll = 0;
  override draw(b: BoxBatch) {
    const dark = rgb(0x2c2830);
    const light = rgb(0x4a4450);
    for (const c of this.cells) {
      for (let k = 0; k < 3; k++) {
        const p = ((((this.roll + k / 3) % 1) + 1) % 1) - 0.5;
        b.box(c.x + c.dx * p, 0.025, c.z + c.dz * p, c.dx ? 0.2 : 0.94, 0.05, c.dx ? 0.94 : 0.2, k ? dark : light, Tile.metal);
      }
      const p = ((((this.roll * 0.5) % 1) + 1) % 1) - 0.5;
      const s = Math.sin((p + 0.5) * Math.PI) * 0.9;
      for (const o of [-1, 1]) {
        m.makeRotationY(Math.atan2(c.dx * this.way, c.dz * this.way) + o * 0.75).setPosition(c.x + c.dx * p + c.dz * o * 0.12, 0.055, c.z + c.dz * p + c.dx * o * 0.12);
        b.add(m, 0, 0, -0.1, 0.09, 0.03, 0.4, rgb(0xffa030), 0, s * 0.8);
      }
    }
  }
}

/** A block of iron on a rhythm. It doesn't care who's underneath. */
export class Press extends Gadget {
  private t: number;
  private down = 0;
  private forced = -1;
  constructor(w: World, x: number, z: number, offset: number) {
    super(w, x, z);
    this.t = offset;
  }
  /** Everything comes down at once. */
  slam() {
    this.forced = 0;
  }
  override step(dt: number) {
    const before = this.t;
    this.t += dt;
    if (this.forced >= 0) {
      this.forced += dt;
      if (this.forced > 0.42) (this.forced = -1), (this.t = 3.2), this.crush();
    } else if (before < 3.2 && this.t >= 3.2) this.crush();
    if (this.t >= 4.6) this.t -= 4.6;
  }
  private crush() {
    const { w } = this;
    w.sound("slam", this.x, 0.85, 0.7);
    w.stage.shake(Math.hypot(w.stage.focus.x - this.x, w.stage.focus.z - this.z) < 7 ? 0.32 : 0.1);
    w.arcs.ring(this.x, this.z, 2.1, 0xff8a3c, 0.35, 1.8);
    w.parts.burst(this.x, 0.1, this.z, { color: [0xffb347, 0x8f8886, 0xff7a2a], count: 20, speed: 6, up: 2.6, size: 0.12, glow: 0.6 });
    const inside = (b: { x: number; z: number }) => Math.abs(b.x - this.x) < 1.15 && Math.abs(b.z - this.z) < 1.15;
    for (const e of [...w.enemies]) if (!e.dead && inside(e)) wound(w, e, 0.6, Math.sign(e.x - this.x), Math.sign(e.z - this.z) || 1, 7);
    for (const h of w.standing) if (inside(h)) h.hurt(18, this.x, this.z);
  }
  private get high() {
    if (this.forced >= 0) return 3.2 * (1 - clamp((this.forced - 0.24) / 0.18) ** 2);
    const t = this.t;
    if (t < 2.3) return 3.2;
    if (t < 3.05) return 3.2 + Math.sin(t * 60) * 0.05 + 0.25 * clamp((t - 2.3) / 0.5);
    if (t < 3.2) return 3.45 * (1 - ((t - 3.05) / 0.15) ** 2);
    if (t < 3.55) return 0;
    return 3.2 * ease.inOut(clamp((t - 3.55) / 1));
  }
  override draw(b: BoxBatch) {
    const { x, y, z } = this;
    const h = y + this.high;
    const warn = this.forced >= 0 ? 1 : clamp((this.t - 2.1) / 0.9) * (this.t < 3.3 ? 1 : 0);
    b.box(x, h + 0.35, z, 2.1, 0.7, 2.1, rgb(0x5a5560), Tile.metal);
    b.box(x, h + 0.06, z, 2.16, 0.12, 2.16, rgb(warn > 0.1 ? 0xff5a36 : 0x8a8594), Tile.metal, warn);
    for (let k = 0; k < 4; k++) b.box(x - 0.78 + k * 0.52, h + 0.42, z + 1.07, 0.26, 0.3, 0.03, rgb(k % 2 ? 0xe8b02e : 0x2a262e)), b.box(x + 1.07, h + 0.42, z - 0.78 + k * 0.52, 0.03, 0.3, 0.26, rgb(k % 2 ? 0x2a262e : 0xe8b02e));
    b.box(x, h + 2.2, z, 0.62, 3, 0.62, rgb(0xb9bfca), Tile.metal);
    b.box(x, h + 0.86, z, 1, 0.3, 1, rgb(0x46414c), Tile.metal);
    b.box(x, 6.6, z, 1.2, 1, 1.2, rgb(0x46414c), Tile.metal);
    const c = rgb(warn > 0.1 ? 0xff5a36 : 0xe8b02e);
    for (const s of [-1, 1]) b.box(x + s * 1.1, y + 0.05, z, 0.1, 0.05, 2.3, c, 0, warn * 1.4), b.box(x, y + 0.05, z + s * 1.1, 2.3, 0.05, 0.1, c, 0, warn * 1.4);
    const f = warn * 2;
    if (warn > 0.05) b.box(x, y + 0.045, z, f, 0.03, f, rgb(0xff5a36), 0, 0.5);
  }
}

/** Reverses the belts, and drops every press at once. */
export class FoundryLever extends Gadget {
  private rest = 0;
  private belts: Belts;
  constructor(w: World, x: number, z: number, belts: Belts) {
    super(w, x, z);
    this.belts = belts;
    this.reach = 0.7;
    this.r = 0.45;
  }
  override hit() {
    if (this.rest > 0) return void this.w.sound("tick", this.x);
    this.rest = 4;
    this.belts.way *= -1;
    this.w.sound("gate", this.x, 1, 1.5);
    this.w.arcs.ring(this.x, this.z, 2, READY, 0.4, 1.6);
    for (const g of this.w.room.gadgets) if (g instanceof Press) g.slam();
  }
  override step(dt: number) {
    this.rest = Math.max(0, this.rest - dt);
  }
  override draw(b: BoxBatch) {
    drawLever(b, this.x, this.y, this.z, this.belts.way, this.rest <= 0);
  }
}

/** Hit it, step back, and don't stand near its friends. */
export class Keg extends Gadget {
  private fuse = -1;
  private spent = false;
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.reach = 0.6;
    this.r = 0.42;
  }
  light(after = 0.95) {
    if (this.spent) return;
    if (this.fuse < 0) this.w.sound("windup", this.x, 0.9, 1.4);
    this.fuse = this.fuse < 0 ? after : Math.min(this.fuse, after);
  }
  override hit(dx: number, dz: number) {
    this.light();
    const spot = this.w.room.landing(this, dx, dz, 1.6);
    if (spot) (this.x = spot.x), (this.z = spot.z), (this.y = this.w.room.ground(spot.x, spot.z));
  }
  override step(dt: number) {
    if (this.fuse < 0 || this.spent) return;
    const { w } = this;
    this.fuse -= dt;
    if (Math.random() < dt * 60) w.parts.burst(this.x, 1.15, this.z, { color: [0xffe08a, 0xff8a2a], count: 2, speed: 2, up: 2.5, size: 0.07, life: 0.4, glow: 2 });
    if (this.fuse > 0) return;
    this.spent = true;
    this.r = this.reach = 0;
    w.sound("burst", this.x, 1.4, 0.7);
    w.sound("slam", this.x, 1.2, 0.6);
    w.stage.shake(0.6);
    w.hitstop(0.05);
    w.stage.flash(this.x, this.y + 1.2, this.z, 0xff9a3c, 50, 0.4);
    w.arcs.ring(this.x, this.z, 3, 0xff7a2a, 0.5, 2.4);
    w.arcs.ring(this.x, this.z, 2, 0xffe08a, 0.35, 2.2);
    w.parts.burst(this.x, 0.6, this.z, { color: [0xff7a2a, 0xffd257, 0x3a2a26, 0x8a5a34], count: 50, speed: 7, up: 7, size: 0.2, life: 1, glow: 1.3 });
    blast(w, this.x, this.z, 2.7, { share: 0.75, knock: 13, hurt: 18, stun: 0.5 });
    for (const g of w.room.gadgets) if (g instanceof Keg && g !== this && Math.hypot(g.x - this.x, g.z - this.z) < 3) g.light(0.18 + Math.random() * 0.12);
  }
  override draw(b: BoxBatch) {
    if (this.spent) return;
    const lit = this.fuse >= 0;
    const blink = lit && Math.sin(this.w.time * (20 + (1 - this.fuse) * 30)) > 0;
    const s = lit ? 1 + (1 - clamp(this.fuse)) * 0.18 : 1;
    const { x, y, z } = this;
    const red = rgb(0xb8382c);
    b.box(x, y + 0.48 * s, z, 0.62 * s, 0.94 * s, 0.62 * s, red, Tile.plank, blink ? 1.3 : 0);
    b.box(x, y + 0.48 * s, z, 0.78 * s, 0.6 * s, 0.52 * s, red, Tile.plank, blink ? 1.3 : 0);
    b.box(x, y + 0.48 * s, z, 0.52 * s, 0.6 * s, 0.78 * s, red, Tile.plank, blink ? 1.3 : 0);
    for (const h of [0.22, 0.74]) b.box(x, y + h * s, z, 0.74 * s, 0.09, 0.74 * s, rgb(0x46414c), Tile.metal);
    b.box(x, y + 0.48 * s, z + 0.4 * s, 0.24, 0.24, 0.03, rgb(0xffd257), 0, 0.5);
    b.box(x, y + 1.06 * s, z, 0.06, 0.24, 0.06, rgb(lit ? 0xffe08a : 0xe8dcc4), 0, lit ? 2 : 0);
    if (lit) {
      const r = 2.7;
      for (let k = 0; k < 30; k++) {
        const a = (k / 30) * Math.PI * 2;
        const px = x + Math.sin(a) * r;
        const pz = z + Math.cos(a) * r;
        if (!this.w.room.isVoid(px, pz)) b.box(px, this.w.room.ground(px, pz) + 0.05, pz, 0.2, 0.04, 0.2, rgb(0xff5a36), 0, 1.3);
      }
    }
  }
}

/** One shove sends it to the far end of its rails, through whatever was standing there. */
export class Cart extends Gadget {
  private v = 0;
  private from: number;
  private to: number;
  private hits = new Set<object>();
  private wheel = 0;
  private bump = 0;
  constructor(w: World, x: number, z: number, from: number, to: number) {
    super(w, x, z);
    this.from = from;
    this.to = to;
    this.reach = 1;
    this.r = 0.65;
  }
  override hit(dx: number, _dz: number, heavy: boolean) {
    const { w } = this;
    // At the end of the line there's only one way to go.
    const side = this.x < this.from + 0.3 ? 1 : this.x > this.to - 0.3 ? -1 : Math.sign(dx) || 1;
    this.v = side * (heavy ? 18 : 15);
    this.hits.clear();
    this.bump = 1;
    w.sound("hitbig", this.x, 1, 0.7);
    w.sound("roll", this.x, 1.1, 0.5);
    w.stage.shake(0.25);
  }
  override step(dt: number) {
    const { w } = this;
    this.bump = Math.max(0, this.bump - dt * 3);
    const s = Math.sign(this.v);
    if (!s) return;
    this.x += this.v * dt;
    this.wheel += this.v * dt * 3;
    if (Math.random() < dt * 60) w.parts.burst(this.x - s * 0.7, 0.1, this.z + (Math.random() < 0.5 ? 0.4 : -0.4), { color: [0xffd257, 0xff8a2a], count: 2, speed: 2, up: 2, size: 0.07, life: 0.35, glow: 2 });
    for (const e of near(w, this.x + s * 0.3, this.z, 0.8)) {
      if (this.hits.has(e)) continue;
      this.hits.add(e);
      wound(w, e, 0.65, s * 0.7, e.z >= this.z ? 0.7 : -0.7, 13);
      w.sound("hitbig", e.x);
      w.hitstop(0.04);
    }
    for (const h of w.standing) if (Math.hypot(h.x - this.x - s * 0.5, h.z - this.z) < 0.85 && !this.hits.has(h) && h.hurt(12, this.x - s, this.z)) this.hits.add(h);
    for (const g of w.room.gadgets) if (g instanceof Keg && g.reach && Math.hypot(g.x - this.x, g.z - this.z) < 1.1) g.light(0.25);
    if (this.x > this.from && this.x < this.to) return;
    this.x = clamp(this.x, this.from, this.to);
    this.v = 0;
    this.bump = 1;
    w.sound("slam", this.x, 0.9, 1.1);
    w.stage.shake(0.3);
    w.parts.burst(this.x + s * 0.7, 0.6, this.z, { color: [0xffc52e, 0x8f8886], count: 18, speed: 3, up: 5, size: 0.13 });
    if (Math.random() < 0.5) w.loot.gold(this.x - s, this.z, 2);
  }
  override draw(b: BoxBatch) {
    const { x, z } = this;
    const y = this.y + Math.abs(Math.sin(this.wheel * 2)) * (this.v ? 0.05 : 0);
    m.makeRotationZ(-Math.sign(this.v || 1) * this.bump * 0.12).setPosition(x, y, z);
    const iron = rgb(0x5f5b69);
    b.add(m, 0, 0.62, 0, 1.5, 0.66, 1, rgb(0x7a5535), Tile.plank);
    b.add(m, 0, 0.96, 0, 1.62, 0.12, 1.12, iron, Tile.metal);
    b.add(m, 0, 0.32, 0, 1.4, 0.12, 0.9, iron, Tile.metal);
    for (const a of [-0.78, 0.78]) b.add(m, a, 0.62, 0, 0.08, 0.7, 1.06, iron, Tile.metal);
    for (let k = 0; k < 9; k++) b.add(m, ((k % 3) - 1) * 0.42, 1.04 + (k % 2) * 0.09, (Math.floor(k / 3) - 1) * 0.28, 0.32, 0.26, 0.28, rgb(k % 3 ? 0x6a5648 : 0xffc52e), k % 3 ? Tile.rough : Tile.gem, k % 3 ? 0 : 0.7);
    for (const a of [-0.48, 0.48])
      for (const c of [-0.48, 0.48]) {
        const t = new Matrix4().makeRotationZ(-this.wheel).setPosition(x + a, this.y + 0.2, z + c);
        b.add(t, 0, 0, 0, 0.4, 0.4, 0.1, rgb(0x3a363e), Tile.metal);
        b.add(t, 0, 0, 0, 0.44, 0.1, 0.12, rgb(0x8a8594), Tile.metal);
      }
    b.add(m, 0, 0.62, 0.52, 0.3, 0.3, 0.03, rgb(READY), 0, this.v ? 0 : 0.8);
  }
}

/** The middle of the clock turns under everyone's feet, and the hand comes round whether you're ready or not. */
export class Clock extends Gadget {
  private a = 0;
  private hand = 0;
  private spin = 0.32;
  private whip = 0;
  private rest = 0;
  private hits = new Map<object, number>();
  private size: number;
  constructor(w: World, x: number, z: number, size: number) {
    super(w, x, z);
    this.size = size;
    this.reach = 0.95;
    this.r = 0.7;
  }
  override hit() {
    const { w } = this;
    if (this.rest > 0) return void w.sound("tick", this.x);
    this.rest = 8;
    this.whip = 1.5;
    this.spin *= -1;
    this.hits.clear();
    w.sound("charge", this.x, 1, 1.6);
    w.sound("gate", this.x, 1, 1.8);
    w.arcs.ring(this.x, this.z, this.size, READY, 0.6, 2);
    w.stage.shake(0.3);
  }
  override step(dt: number) {
    const { w } = this;
    this.rest = Math.max(0, this.rest - dt);
    this.whip = Math.max(0, this.whip - dt);
    this.a += this.spin * dt;
    for (const b of riders(w)) {
      const dx = b.x - this.x;
      const dz = b.z - this.z;
      const d = Math.hypot(dx, dz);
      if (d < this.size && d > this.r) w.room.carry(b, dz * this.spin * dt, -dx * this.spin * dt);
    }
    const speed = this.whip > 0 ? 9 : 0.95;
    this.hand += speed * dt;
    // Anyone the hand passes over. While it's whipping round it's on your side.
    for (const b of [...(this.whip > 0 ? [] : w.standing), ...w.enemies]) {
      const dx = b.x - this.x;
      const dz = b.z - this.z;
      const d = Math.hypot(dx, dz);
      if (d > this.size + 0.2 || d < 0.6 || w.time - (this.hits.get(b) ?? -9) < (this.whip > 0 ? 0.3 : 1.2) || w.room.flying(b)) continue;
      const off = Math.sin(this.hand - Math.atan2(dx, dz)) * d;
      const ahead = Math.cos(this.hand - Math.atan2(dx, dz)) > 0;
      if (!ahead || Math.abs(off) > 0.3 + b.r + speed * dt * d * 0.5) continue;
      const px = Math.cos(this.hand);
      const pz = -Math.sin(this.hand);
      if ("rolls" in b) {
        if (b.hurt(7, b.x - px, b.z - pz)) this.hits.set(b, w.time);
      } else if (b.risen >= 1 && !b.dead) {
        this.hits.set(b, w.time);
        wound(w, b, this.whip > 0 ? 0.24 : 0.12, px, pz, this.whip > 0 ? 9 : 6);
      }
    }
  }
  override draw(b: BoxBatch) {
    const { x, y, z, size } = this;
    const brass = rgb(0xc9963c);
    const dark = rgb(0x6a4a2a);
    // The turning floor: twelve planks of a sunburst, and a rim of teeth.
    for (let k = 0; k < 24; k++) {
      const a = this.a + (k / 24) * Math.PI * 2;
      m.makeRotationY(a).setPosition(x, y, z);
      b.add(m, 0, 0.03, size * 0.56, k % 2 ? 0.2 : 0.34, 0.06, size * 0.74, k % 2 ? brass : dark, Tile.metal, k % 2 ? 0.06 : 0);
      b.add(m, 0, 0.04, size - 0.2, 1.1, 0.08, 0.36, brass, Tile.metal, 0.08);
      b.add(m, 0, 0.05, size * 0.62, 0.95, 0.07, 0.2, brass, Tile.metal, 0.05);
      if (k % 2) b.add(m, 0, 0.06, size + 0.12, 0.42, 0.1, 0.4, dark, Tile.metal);
    }
    const hot = this.whip > 0;
    const c = rgb(hot ? READY : 0xff6b52);
    m.makeRotationY(this.hand).setPosition(x, y, z);
    b.add(m, 0, 0.5, size * 0.5, 0.26, 0.26, size * 0.94, rgb(0x3a3442), Tile.metal);
    b.add(m, 0, 0.66, size * 0.5, 0.12, 0.07, size * 0.94, c, 0, 1.2);
    b.add(m, 0, 0.5, size - 0.5, 0.8, 0.3, 0.5, c, Tile.metal, 0.8);
    // Where it's about to be.
    if (!hot) for (let k = 1; k < 7; k++) {
      m.makeRotationY(this.hand + 0.16 + k * 0.035).setPosition(x, y, z);
      b.add(m, 0, 0.09, size * 0.5, 0.05, 0.02, size * 0.9, c, 0, 0.7 - k * 0.1);
    }
    const ready = this.rest <= 0;
    b.box(x, y + 0.5, z, 1.1, 1, 1.1, rgb(0x6a4a2a), Tile.metal);
    m.makeRotationY(this.hand * 0.5).setPosition(x, y + 1.15, z);
    b.add(m, 0, 0, 0, 1.3, 0.3, 0.8, brass, Tile.metal);
    b.add(m, 0, 0, 0, 0.8, 0.3, 1.3, brass, Tile.metal);
    b.add(m, 0, 0.4, 0, 0.5, 0.5, 0.5, rgb(ready ? READY : 0x7a7566), Tile.gem, ready ? 1.1 : 0);
  }
}
