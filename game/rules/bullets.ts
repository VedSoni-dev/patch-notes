// Enemy bullets. Slow enough to read, sliced by a sword swing, stopped by walls.
import { Matrix4 } from "three";
import { angleDiff, damp, TAU } from "../core/math.ts";
import type { World } from "../core/world.ts";
import { rgb } from "../gfx/batch.ts";
import { Tile } from "../gfx/atlas.ts";

export interface Shot {
  speed?: number;
  damage?: number;
  color?: number;
  size?: number;
  life?: number;
  /** How hard it turns towards the hero. 0 flies straight, 1.5 is a real nuisance. */
  homing?: number;
  /** Curves its path, in radians a second. */
  curve?: number;
  /** Speeds up or slows down, in blocks a second, every second. */
  accel?: number;
}
interface Bullet { x: number; z: number; y: number; yaw: number; speed: number; damage: number; color: number; size: number; life: number; homing: number; curve: number; accel: number; t: number }

const MAX = 420;
export const CORAL = 0xff6b52;

export class Bullets {
  list: Bullet[] = [];
  private w: World;
  private m = new Matrix4();
  constructor(w: World) {
    this.w = w;
  }
  clear() {
    this.list.length = 0;
  }

  fire(x: number, z: number, yaw: number, o: Shot = {}) {
    if (this.list.length >= MAX) return;
    this.list.push({
      x, z, y: this.w.room.ground(x, z) + 0.75, yaw, speed: (o.speed ?? 6) * (1 + Math.min(0.25, this.w.threat * 0.02)), damage: o.damage ?? 8, color: o.color ?? CORAL,
      size: o.size ?? 0.3, life: o.life ?? 4.5, homing: o.homing ?? 0, curve: o.curve ?? 0, accel: o.accel ?? 0, t: 0,
    });
  }
  /** `n` bullets spread evenly across `spread` radians, centred on `yaw`. */
  fan(x: number, z: number, yaw: number, n: number, spread: number, o?: Shot) {
    for (let i = 0; i < n; i++) this.fire(x, z, yaw + (n > 1 ? (i / (n - 1) - 0.5) * spread : 0), o);
  }
  /** A full circle, with an optional gap to slip through. */
  ring(x: number, z: number, n: number, offset = 0, o?: Shot, gapAt?: number, gap = 0.5) {
    for (let i = 0; i < n; i++) {
      const a = offset + (i / n) * TAU;
      if (gapAt === undefined || Math.abs(angleDiff(a, gapAt)) > gap) this.fire(x, z, a, o);
    }
  }

  step(dt: number) {
    const { w } = this;
    let keep = 0;
    for (const b of this.list) {
      b.t += dt;
      const h = w.closest(b.x, b.z);
      const cutting = h.state === "attack" && h.t < 0.34;
      if (b.homing && h.state !== "dead" && b.t < 2.6) b.yaw += Math.max(-1, Math.min(1, angleDiff(b.yaw, Math.atan2(h.x - b.x, h.z - b.z)))) * b.homing * dt;
      b.yaw += b.curve * dt;
      b.speed = Math.max(1.2, b.speed + b.accel * dt);
      b.x += Math.sin(b.yaw) * b.speed * dt;
      b.z += Math.cos(b.yaw) * b.speed * dt;
      if (b.t > b.life || Math.abs(b.x) > 15 || Math.abs(b.z) > 13) continue;
      if (!w.room.isVoid(b.x, b.z)) {
        const g = w.room.ground(b.x, b.z);
        if (w.room.solid(b.x, b.z, g) || g > b.y + 0.3) {
          w.parts.burst(b.x, 0.7, b.z, { color: b.color, count: 3, speed: 1.6, up: 1.6, size: 0.08, life: 0.3, glow: 1.2 });
          continue;
        }
        b.y = damp(b.y, g + 0.75, 8, dt);
      }
      const dx = b.x - h.x;
      const dz = b.z - h.z;
      const d = Math.hypot(dx, dz);
      if (cutting && d < 2.3 && Math.abs(angleDiff(h.yaw, Math.atan2(dx, dz))) < 1.5) {
        w.parts.burst(b.x, 0.8, b.z, { color: [b.color, 0xe6f22e], count: 5, speed: 3, up: 2.4, size: 0.09, life: 0.35, glow: 1.6 });
        w.sound("tick", b.x, 0.5, 1.7);
        continue;
      }
      if (d < h.r + b.size * 0.42 && h.state !== "dead" && Math.abs(h.y + 0.75 - b.y) < 1.1 && h.hurt(b.damage, b.x - Math.sin(b.yaw), b.z - Math.cos(b.yaw))) continue;
      this.list[keep++] = b;
    }
    this.list.length = keep;
  }

  draw() {
    const b = this.w.stage.live;
    for (const q of this.list) {
      const s = q.size * Math.min(1, q.t * 9) * (q.t > q.life - 0.3 ? Math.max(0, (q.life - q.t) / 0.3) : 1);
      this.m.makeRotationY(q.yaw + q.t * 5).setPosition(q.x, q.y, q.z);
      b.add(this.m, 0, 0, 0, s, s, s, rgb(q.color), Tile.gem, 1.3);
      b.add(this.m, 0, 0, 0, s * 0.55, s * 1.25, s * 0.55, rgb(0xfff0e4), 0, 1.1);
    }
  }
}
