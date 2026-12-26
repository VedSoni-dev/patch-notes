// Everything on the floor worth picking up.
import { Matrix4 } from "three";
import { damp, ease, clamp } from "../core/math.ts";
import type { World } from "../core/world.ts";
import type { Enemy } from "../enemies/enemy.ts";
import { Tile } from "../gfx/atlas.ts";
import { rgb } from "../gfx/batch.ts";
import { RARITY, rollItem, score, weaponBoxes, type Item } from "../player/weapons.ts";

interface Bit { kind: "gold" | "arrows" | "heart"; x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; spin: number }
export interface Drop { item: Item; x: number; z: number; y: number; vy: number; vx: number; vz: number; t: number }

export class Loot {
  bits: Bit[] = [];
  drops: Drop[] = [];
  /** The item close enough to take. */
  near: Drop | null = null;
  /** The same for each player. */
  readonly nearBy = new Map<object, Drop | null>();
  private w: World;
  private m = new Matrix4();
  private chain = 0;
  private chainAt = 0;
  constructor(w: World) {
    this.w = w;
  }

  private toss(kind: Bit["kind"], x: number, z: number, n: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 1.2 + Math.random() * 2.4;
      this.bits.push({ kind, x, y: this.w.room.ground(x, z) + 0.6, z, vx: Math.cos(a) * s, vy: 4 + Math.random() * 3, vz: Math.sin(a) * s, t: 0, spin: Math.random() * 6 });
    }
  }
  gold(x: number, z: number, n: number) {
    this.toss("gold", x, z, this.bits.length > 220 ? 1 : n);
  }
  arrows(x: number, z: number) {
    this.toss("arrows", x, z, 1);
  }
  item(item: Item, x: number, z: number) {
    const a = Math.random() * Math.PI * 2;
    this.drops.push({ item, x, z, y: this.w.room.ground(x, z) + 0.6, vy: 7, vx: Math.cos(a) * 2, vz: Math.sin(a) * 2, t: 0 });
    this.w.sound(item.rarity === 2 ? "legend" : "drop", x, 1, 1 + item.rarity * 0.1);
  }
  fromEnemy(e: Enemy) {
    const { w } = this;
    if (w.io.flags.stress) return;
    const twice = w.hero.weapon.perks.includes("greed") ? 2 : 1;
    this.gold(e.x, e.z, (e.worth + Math.floor(Math.random() * 2)) * twice);
    if (Math.random() < 0.22) this.arrows(e.x, e.z);
    if (Math.random() < 0.07) this.toss("heart", e.x, e.z, 1);
    if (e.elite) this.item(rollItem(w.rng, w.depth, 0.35, w.io.lines), e.x, e.z);
    else if (Math.random() < 0.05) this.item(rollItem(w.rng, w.depth, 0, w.io.lines), e.x, e.z);
  }

  step(dt: number) {
    const { w } = this;
    const first = w.hero;
    this.chainAt -= dt;
    if (this.chainAt <= 0) this.chain = 0;
    this.bits = this.bits.filter((b) => {
      b.t += dt;
      const h = w.closest(b.x, b.z);
      const alive = h.state !== "dead";
      const dx = h.x - b.x;
      const dz = h.z - b.z;
      const d = Math.hypot(dx, dz);
      if (alive && b.t > 0.45 && d < 3.4) {
        // Pulled in, faster the closer it gets.
        const s = 5 + (3.4 - d) * 5;
        b.vx = damp(b.vx, (dx / d) * s, 12, dt);
        b.vz = damp(b.vz, (dz / d) * s, 12, dt);
        b.y = damp(b.y, h.y + 0.6, 8, dt);
        b.vy = 0;
        if (d < 0.5) {
          w.hero = h;
          return this.take(b);
        }
      } else {
        b.vy -= 20 * dt;
        b.y += b.vy * dt;
        const floor = w.room.ground(b.x, b.z) + 0.16;
        if (b.y < floor) {
          b.y = floor;
          b.vy = b.vy < -1.5 ? -b.vy * 0.45 : 0;
          b.vx *= 0.7;
          b.vz *= 0.7;
        }
      }
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      w.room.collide(b, 0.14);
      return true;
    });
    w.hero = first;
    for (const d of this.drops) {
      d.t += dt;
      d.vy -= 20 * dt;
      const floor = w.room.ground(d.x, d.z);
      d.y = Math.max(floor, d.y + d.vy * dt);
      if (d.y === floor) (d.vx = damp(d.vx, 0, 12, dt)), (d.vz = damp(d.vz, 0, 12, dt)), (d.vy = 0);
      d.x += d.vx * dt;
      d.z += d.vz * dt;
      w.room.collide(d, 0.4);
      if (Math.random() < dt * (3 + d.item.rarity * 6)) w.parts.burst(d.x, 0.3, d.z, { color: RARITY[d.item.rarity]!, count: 1, speed: 0.4, up: 1.8, gravity: -0.6, size: 0.07, life: 1.2, glow: 2, spread: 0.7 });
    }
  }
  /** Run for each hero in turn: what's within reach, and are they taking it? */
  reach() {
    const h = this.w.hero;
    this.near = null;
    let best = 1.5;
    if (h.state !== "dead")
      for (const d of this.drops) {
        const n = Math.hypot(d.x - h.x, d.z - h.z);
        if (d.t > 0.5 && n < best) (best = n), (this.near = d);
      }
    this.nearBy.set(h, this.near);
    if (this.near && this.w.input.pressed.includes("use")) this.swap(this.near), this.nearBy.set(h, null);
  }

  private swap(d: Drop) {
    const h = this.w.hero;
    const old = d.item.slot === "weapon" ? h.weapon : h.armor;
    this.drops.splice(this.drops.indexOf(d), 1);
    h.equip(d.item);
    this.w.sound("equip", h.x);
    this.w.arcs.ring(h.x, h.z, 1.7, RARITY[d.item.rarity]!, 0.5);
    this.w.parts.burst(h.x, 0.8, h.z, { color: RARITY[d.item.rarity]!, count: 18, speed: 2.5, up: 4, size: 0.1, glow: 1.6 });
    this.w.io.run("looted", { rarity: d.item.rarity, score: score(d.item) });
    if (d.item.slot === "weapon" && d.item.uid && !d.item.line) this.w.io.run("blank", { uid: d.item.uid, slot: h.slot });
    this.drops.push({ item: old, x: h.x, z: h.z, y: h.y + 0.6, vy: 5, vx: -Math.sin(h.yaw) * 3, vz: -Math.cos(h.yaw) * 3, t: 0 });
  }

  private take(b: Bit): boolean {
    const { w } = this;
    const h = w.hero;
    if (b.kind === "gold") {
      h.gold++;
      w.stats.gold++;
      this.chain = Math.min(14, this.chain + 1);
      this.chainAt = 0.5;
      w.io.sound("gold", { gain: 0.45, pitch: 1 + this.chain * 0.055 });
    } else if (b.kind === "arrows") {
      h.arrows = Math.min(40, h.arrows + 4);
      w.sound("tick", h.x, 0.8, 1.4);
    } else {
      h.heal(12);
      w.sound("potion", h.x, 0.6, 1.4);
    }
    w.parts.burst(b.x, 0.7, b.z, { color: b.kind === "heart" ? 0xff5a6a : 0xffd23c, count: 3, speed: 1.5, up: 2, size: 0.06, life: 0.3, glow: 2 });
    return false;
  }

  draw() {
    const b = this.w.stage.live;
    const time = this.w.time;
    for (const g of this.bits) {
      const bob = g.vy === 0 ? Math.sin(time * 4 + g.spin) * 0.05 + 0.05 : 0;
      this.m.makeRotationY(time * 3 + g.spin).setPosition(g.x, g.y + bob, g.z);
      if (g.kind === "gold") {
        b.add(this.m, 0, 0, 0, 0.2, 0.2, 0.2, rgb(0xffc52e), Tile.gem, 0.55);
      } else if (g.kind === "arrows") {
        for (const o of [-0.08, 0, 0.08]) {
          b.add(this.m, o, 0.2, 0, 0.04, 0.5, 0.04, rgb(0x8a6240), Tile.plank);
          b.add(this.m, o, 0.48, 0, 0.08, 0.1, 0.08, rgb(0xe6f22e), 0, 1);
        }
        b.add(this.m, 0, 0.16, 0, 0.3, 0.08, 0.12, rgb(0x8a2433), Tile.cloth);
      } else {
        b.add(this.m, 0, 0.12, 0, 0.3, 0.16, 0.14, rgb(0xff3d52), Tile.gem, 1);
        b.add(this.m, 0, 0.02, 0, 0.18, 0.1, 0.14, rgb(0xff3d52), Tile.gem, 1);
        for (const s of [-1, 1]) b.add(this.m, s * 0.08, 0.22, 0, 0.12, 0.08, 0.14, rgb(0xff3d52), Tile.gem, 1);
      }
    }
    for (const d of this.drops) {
      const c = rgb(RARITY[d.item.rarity]!);
      const p = ease.outBack(clamp(d.t / 0.4));
      const y = 0.55 + d.y + Math.sin(time * 2.4 + d.x) * 0.08;
      const beam = (1.6 + d.item.rarity * 1.7) * clamp((d.t - 0.3) / 0.4);
      if (beam > 0) {
        b.box(d.x, d.y + beam / 2, d.z, 0.05, beam, 0.05, c, 0, 1.4);
        for (let k = 0; k < 3; k++) {
          const q = (time * 0.5 + k / 3) % 1;
          b.box(d.x, d.y + q * beam, d.z, 0.14 * (1 - q), 0.14, 0.14 * (1 - q), c, 0, 1.5);
        }
      }
      if ([...this.nearBy.values()].includes(d)) for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + time * 1.5;
        b.box(d.x + Math.sin(a) * 0.75, d.y + 0.05, d.z + Math.cos(a) * 0.75, 0.13, 0.05, 0.13, c, 0, 2);
      }
      this.m.makeRotationY(time * 1.4 + d.x);
      this.m.setPosition(d.x, y, d.z);
      const e = this.m.elements;
      for (let k = 0; k < 11; k++) if (k % 4 !== 3) e[k]! *= p * 0.8;
      if (d.item.slot === "weapon") for (const q of weaponBoxes(d.item)) b.add(this.m, q[0], q[1] + 0.2, q[2] - 0.6, q[3], q[4], q[5], rgb(q[6]), q[7], (q[8] ?? 0) + 0.12);
      else {
        const a = rgb(d.item.color);
        b.add(this.m, 0, 0.2, 0, 0.6, 0.6, 0.34, a, Tile.metal, 0.2);
        for (const s of [-1, 1]) b.add(this.m, s * 0.4, 0.4, 0, 0.26, 0.22, 0.38, a, Tile.metal, 0.2);
        b.add(this.m, 0, 0.22, 0.18, 0.2, 0.24, 0.04, c, Tile.rune, 1);
      }
    }
  }
}
