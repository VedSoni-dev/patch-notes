// Cubes that fly, bounce, tumble and shrink. Also carries the pieces of shattered enemies.
import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { gentle } from "../core/gentle.ts";
import type { BoxBatch, Rgb } from "./batch.ts";
import { rgb } from "./batch.ts";

export interface Puff {
  color: number | readonly number[];
  count: number;
  speed?: number;
  up?: number;
  size?: number;
  life?: number;
  gravity?: number;
  glow?: number;
  spread?: number;
  tile?: number;
  dirX?: number;
  dirZ?: number;
  drag?: number;
  /** `y` is normally measured from the floor. Set this when it's already a world height. */
  world?: boolean;
}

interface P {
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  rx: number; ry: number; sx: number; sy: number; dx: number; dy: number; dz: number;
  life: number; max: number; g: number; drag: number; c: Rgb; tile: number; glow: number;
}

const MAX = 1600;
const q = new Quaternion();
const eu = new Euler();
const m = new Matrix4();
const pos = new Vector3();
const one = new Vector3(1, 1, 1);

export class Particles {
  list: P[] = [];
  /** Floor height and holes, set by the room. */
  ground: (x: number, z: number) => number = () => 0;
  isVoid: (x: number, z: number) => boolean = () => false;

  private push(p: P) {
    if (this.list.length >= MAX) this.list.splice(0, 40);
    this.list.push(p);
  }

  burst(x: number, y: number, z: number, o: Puff) {
    if (!o.world) y += this.ground(x, z);
    const colors = typeof o.color === "number" ? [o.color] : o.color;
    // A third of the bits. A burst of one stays one most of the time, so trails still show.
    const many = o.count * (gentle.on ? 0.35 : 1);
    const count = Math.floor(many) + (Math.random() < many % 1 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = (o.speed ?? 4) * (0.35 + Math.random() * 0.8);
      const k = (o.size ?? 0.12) * (0.6 + Math.random() * 0.8);
      const sp = o.spread ?? 0.2;
      const life = (o.life ?? 0.7) * (0.6 + Math.random() * 0.7);
      this.push({
        x: x + (Math.random() - 0.5) * sp, y: y + (Math.random() - 0.5) * sp, z: z + (Math.random() - 0.5) * sp,
        vx: Math.cos(a) * s + (o.dirX ?? 0), vy: (o.up ?? 4) * (0.4 + Math.random() * 0.9), vz: Math.sin(a) * s + (o.dirZ ?? 0),
        rx: Math.random() * 6, ry: Math.random() * 6, sx: (Math.random() - 0.5) * 18, sy: (Math.random() - 0.5) * 18,
        dx: k, dy: k, dz: k, life, max: life, g: o.gravity ?? 18, drag: o.drag ?? 1.2,
        c: rgb(colors[i % colors.length]!), tile: o.tile ?? 0, glow: o.glow ?? 0,
      });
    }
  }

  /** One solid piece of something that just broke. */
  chunk(x: number, y: number, z: number, vx: number, vy: number, vz: number, dx: number, dy: number, dz: number, c: Rgb, tile: number, glow: number) {
    const life = 1.1 + Math.random() * 0.9;
    this.push({ x, y, z, vx, vy, vz, rx: 0, ry: 0, sx: (Math.random() - 0.5) * 16, sy: (Math.random() - 0.5) * 12, dx, dy, dz, life, max: life, g: 20, drag: 0.6, c, tile, glow });
  }

  step(dt: number) {
    let w = 0;
    for (const p of this.list) {
      p.life -= dt;
      if (p.life <= 0 || p.y < -8) continue;
      p.vy -= p.g * dt;
      const d = Math.exp(-p.drag * dt);
      p.vx *= d;
      p.vz *= d;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rx += p.sx * dt;
      p.ry += p.sy * dt;
      const rest = Math.min(p.dx, p.dy, p.dz) * 0.5;
      if (p.g <= 0 || p.vy >= 0 || this.isVoid(p.x, p.z)) {
        this.list[w++] = p;
        continue;
      }
      const floor = this.ground(p.x, p.z);
      if (p.y < floor + rest && p.y < floor - 0.35 && p.y > floor - 2) {
        // Flew into the side of a ledge.
        p.x -= p.vx * dt * 2;
        p.z -= p.vz * dt * 2;
        p.vx *= -0.4;
        p.vz *= -0.4;
      } else if (p.y < floor + rest) {
        p.y = floor + rest;
        p.vy = p.vy < -2 ? -p.vy * 0.42 : 0;
        p.vx *= 0.6;
        p.vz *= 0.6;
        p.sx *= 0.5;
        p.sy *= 0.5;
      }
      this.list[w++] = p;
    }
    this.list.length = w;
  }

  draw(b: BoxBatch) {
    for (const p of this.list) {
      const s = Math.min(1, (p.life / p.max) * 2.5);
      q.setFromEuler(eu.set(p.rx, p.ry, 0));
      m.compose(pos.set(p.x, p.y, p.z), q, one);
      b.add(m, 0, 0, 0, p.dx * s, p.dy * s, p.dz * s, p.c, p.tile, p.glow);
    }
  }
}
