// Warnings painted on the floor before something dangerous happens.
import type { World } from "../core/world.ts";
import { rgb } from "../gfx/batch.ts";
import { Matrix4 } from "three";

const WARN = rgb(0xff5a36);
const m = new Matrix4();

/** A straight lane that fills up as `p` goes from 0 to 1. */
export function telegraphLane(w: World, x: number, z: number, yaw: number, length: number, width: number, p: number) {
  const b = w.stage.live;
  const n = Math.ceil(length / 0.5);
  for (let i = 1; i < n; i++) {
    const gx = x + Math.sin(yaw) * i * 0.5;
    const gz = z + Math.cos(yaw) * i * 0.5;
    if (w.room.solid(gx, gz, w.room.ground(x, z))) break;
    m.makeRotationY(yaw).setPosition(x, w.room.ground(gx, gz) + 0.06, z);
    const lit = i / n < p;
    for (const s of [-1, 1]) b.add(m, (s * width) / 2, 0, i * 0.5, 0.09, 0.03, 0.34, WARN, 0, lit ? 1.6 : 0.4);
    if (lit) {
      const s = 0.16 + 0.05 * Math.sin(w.time * 20 - i);
      for (const o of [-0.26, 0, 0.26]) b.add(m, o * width, 0, i * 0.5 - Math.abs(o) * 0.8, s, 0.02, s, WARN, 0, 0.8);
    }
  }
}

/** A circle that fills from the middle out. */
export function telegraphCircle(w: World, x: number, z: number, r: number, p: number) {
  const b = w.stage.live;
  const n = Math.round(r * 16);
  const floor = (a: number, d: number) => w.room.ground(x + Math.sin(a) * d, z + Math.cos(a) * d) + 0.06;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + w.time;
    m.makeRotationY(a).setPosition(x + Math.sin(a) * r, floor(a, r), z + Math.cos(a) * r);
    b.add(m, 0, 0, 0, 0.24, 0.03, 0.09, WARN, 0, 1.4);
    if (i % 2) continue;
    m.setPosition(x + Math.sin(a) * r * p, floor(a, r * p), z + Math.cos(a) * r * p);
    b.add(m, 0, 0, 0, 0.2, 0.03, 0.12, WARN, 0, 0.9);
  }
}
