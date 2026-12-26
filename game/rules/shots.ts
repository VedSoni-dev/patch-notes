// Things that fly: arrows, lobbed embers, and delayed shockwaves.
import { Matrix4 } from "three";
import { lerp } from "../core/math.ts";
import type { World } from "../core/world.ts";
import { rgb } from "../gfx/batch.ts";
import { Tile } from "../gfx/atlas.ts";
import { strike } from "./combat.ts";
import { telegraphCircle } from "./telegraph.ts";

interface Arrow { x: number; y: number; z: number; yaw: number; t: number; dmg: number; hit: Set<object> }
interface Ember { x0: number; y0: number; z0: number; x1: number; z1: number; y1: number; t: number; dur: number; dmg: number }

export class Shots {
  private arrowsOut: Arrow[] = [];
  private embers: Ember[] = [];
  private echoes: { x: number; z: number; t: number; dmg: number }[] = [];
  private w: World;
  private m = new Matrix4();
  constructor(w: World) {
    this.w = w;
  }
  arrow(x: number, z: number, yaw: number, dmg: number) {
    this.arrowsOut.push({ x: x + Math.sin(yaw) * 0.5, y: this.w.hero.y + 0.9, z: z + Math.cos(yaw) * 0.5, yaw, t: 0, dmg, hit: new Set() });
  }
  ember(x: number, y: number, z: number, tx: number, tz: number, dmg: number) {
    this.embers.push({ x0: x, y0: y, z0: z, x1: tx, z1: tz, y1: this.w.room.ground(tx, tz), t: 0, dur: 0.85, dmg });
  }
  echo(x: number, z: number, dmg: number) {
    this.echoes.push({ x, z, t: 0.22, dmg });
  }
  get count() {
    return this.arrowsOut.length + this.embers.length;
  }
  clear() {
    this.arrowsOut = [];
    this.embers = [];
    this.echoes = [];
  }

  step(dt: number) {
    const { w } = this;
    this.arrowsOut = this.arrowsOut.filter((a) => {
      a.t += dt;
      const dx = Math.sin(a.yaw);
      const dz = Math.cos(a.yaw);
      for (let k = 0; k < 3; k++) {
        a.x += (dx * 24 * dt) / 3;
        a.z += (dz * 24 * dt) / 3;
        for (const e of w.enemies) {
          if (e.dead || e.risen < 1 || a.hit.has(e) || Math.abs(e.y + 0.8 - a.y) > 1.6 || Math.hypot(e.x - a.x, e.z - a.z) > e.r + 0.25) continue;
          strike(w, e, a.dmg, dx, dz, 5, false);
          return false;
        }
        const p = w.room.propAt(a.x, a.z, 0.05)[0];
        if (p) {
          w.room.breakProp(p, dx, dz);
          return false;
        }
        const g = w.room.gadgetAt(a.x, a.z, 0);
        if (g) {
          g.hit(dx, dz, false);
          return false;
        }
        const out = Math.abs(a.x) > 14 || Math.abs(a.z) > 12;
        if (out || w.room.stopsArrow(a.x, a.y, a.z)) {
          w.parts.burst(a.x, a.y, a.z, { world: true, color: [0x8a6240, 0xe6f22e], count: 6, speed: 2, up: 3, size: 0.08, life: 0.4 });
          w.sound("tick", a.x, 0.5);
          return false;
        }
      }
      if (Math.random() < dt * 60) w.parts.burst(a.x, a.y, a.z, { world: true, color: 0xe6f22e, count: 1, speed: 0.2, up: 0.3, gravity: 0, size: 0.07, life: 0.3, glow: 1.6 });
      return a.t < 1.2;
    });
    this.embers = this.embers.filter((e) => {
      e.t += dt;
      if (e.t < e.dur) return true;
      w.arcs.ring(e.x1, e.z1, 1.6, 0xff7a2a, 0.4, 2);
      w.stage.flash(e.x1, e.y1 + 0.8, e.z1, 0xff8a3a, 30);
      w.stage.shake(0.2);
      w.sound("burst", e.x1);
      w.parts.burst(e.x1, 0.2, e.z1, { color: [0xff7a2a, 0xffd257, 0xd9481c], count: 22, speed: 4, up: 5, size: 0.14, life: 0.7, glow: 2.2 });
      for (const h of w.heroes) if (Math.hypot(h.x - e.x1, h.z - e.z1) < 1.35) h.hurt(e.dmg, e.x1, e.z1);
      return false;
    });
    this.echoes = this.echoes.filter((e) => {
      e.t -= dt;
      if (e.t > 0) return true;
      w.arcs.ring(e.x, e.z, 3.4, 0xe6f22e, 0.45, 2.2);
      w.sound("slam", e.x, 0.6, 1.4);
      for (const n of [...w.enemies]) {
        const d = Math.hypot(n.x - e.x, n.z - e.z) || 1;
        if (d < 3.4 + n.r) strike(w, n, e.dmg, (n.x - e.x) / d, (n.z - e.z) / d, 6, true);
      }
      return false;
    });
  }
  draw() {
    const b = this.w.stage.live;
    for (const a of this.arrowsOut) {
      this.m.makeRotationY(a.yaw).setPosition(a.x, a.y, a.z);
      b.add(this.m, 0, 0, 0, 0.06, 0.06, 0.7, rgb(0x8a6240), Tile.plank);
      b.add(this.m, 0, 0, 0.38, 0.13, 0.13, 0.16, rgb(0xe6f22e), 0, 2);
      b.add(this.m, 0, 0, -0.32, 0.18, 0.04, 0.16, rgb(0xeee4d2), Tile.cloth);
    }
    for (const e of this.embers) {
      const p = e.t / e.dur;
      const x = lerp(e.x0, e.x1, p);
      const z = lerp(e.z0, e.z1, p);
      const y = lerp(e.y0, e.y1 + 0.1, p) + Math.sin(p * Math.PI) * 2.2;
      this.m.makeRotationY(this.w.time * 9).setPosition(x, y, z);
      b.add(this.m, 0, 0, 0, 0.36, 0.36, 0.36, rgb(0xff6a18), Tile.gem, 1.6);
      if (Math.random() < 0.5) this.w.parts.burst(x, y, z, { world: true, color: [0xff8a2a, 0xffd257], count: 1, speed: 0.4, up: 0.5, gravity: 2, size: 0.12, life: 0.45, glow: 2 });
      telegraphCircle(this.w, e.x1, e.z1, 1.35, p);
    }
  }
}
