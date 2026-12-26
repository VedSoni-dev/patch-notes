// The Gatekeeper. A walking gatehouse with two doors for arms. Bait the charge into a wall.
import { clamp, ease, turn } from "../../core/math.ts";
import type { World } from "../../core/world.ts";
import { Tile } from "../../gfx/atlas.ts";
import type { Script } from "../scripted.ts";
import { Boss } from "./boss.ts";

export class Gatekeeper extends Boss {
  readonly title = "The Gatekeeper";
  protected readonly hello = "Do you have an appointment? No. You don't.";
  private dazed = 0;
  protected readonly moves = { slam: () => this.slam(), charge: () => this.charge(), gap: () => this.gap() };
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.toughen(1500);
    this.r = 1.15;
    this.height = 3.2;
    const g = this.rig;
    const st = 0x857f8c;
    const dk = 0x655f6e;
    g.bone("body", "root", 0, 1.0, 0, [
      [0, 0.5, 0, 1.5, 1.3, 1.1, st, Tile.brick], [0, 1.2, 0, 1.76, 0.24, 1.3, dk, Tile.rough],
      ...[-0.7, 0, 0.7].map((q) => [q, 1.46, 0, 0.34, 0.3, 1.24, st, Tile.brick] as const), [0, -0.22, 0, 1.24, 0.24, 0.96, dk, Tile.chisel],
      [0, 0.42, 0.56, 0.8, 0.94, 0.06, 0x14101a], ...[-0.27, -0.09, 0.09, 0.27].map((q) => [q, 0.42, 0.6, 0.07, 0.94, 0.05, 0x56525f, Tile.metal] as const),
      [0.2, 0.62, 0.58, 0.16, 0.12, 0.03, 0xffb23c, 0, 1.6], [-0.2, 0.62, 0.58, 0.16, 0.12, 0.03, 0xffb23c, 0, 1.6], [0.3, 1.36, 0.3, 0.5, 0.08, 0.4, 0x6f8a3a, Tile.moss],
    ]);
    for (const s of [1, -1]) {
      g.bone(`leg${s}`, "root", 0.42 * s, 0.8, 0, [[0, -0.3, 0, 0.5, 0.7, 0.56, dk, Tile.brick], [0, -0.68, 0.08, 0.62, 0.24, 0.76, st, Tile.rough]]);
      g.bone(`arm${s}`, "body", 0.94 * s, 0.86, 0.1, [[0.06 * s, 0, 0, 0.4, 0.4, 0.4, dk, Tile.rough]]);
      g.bone(`door${s}`, `arm${s}`, 0.16 * s, -0.2, 0.34, [
        [0, 0, 0, 0.18, 2.0, 1.24, 0x8a5a34, Tile.plank], [0, 1.02, 0, 0.26, 0.16, 1.34, 0x56525f, Tile.metal], [0, -1.0, 0, 0.26, 0.16, 1.34, 0x56525f, Tile.metal], [0, 0.1, 0, 0.24, 0.16, 1.3, 0x56525f, Tile.metal],
        [0.13 * s, 0.1, 0.42, 0.1, 0.3, 0.12, 0xe0a848, Tile.metal, 0.3],
      ]);
    }
  }
  protected override softness() {
    return this.dazed > 0 ? 1.7 : 1;
  }
  protected roam(dt: number, d: number, dx: number, dz: number) {
    this.yaw = turn(this.yaw, Math.atan2(dx, dz), 3.4, dt);
    const s = this.w.room.steer(this.x, this.z);
    this.push(s.x, s.z, d > 2.6 ? 2.3 + this.heat * 0.4 : 0, dt);
  }
  private *slam(): Script {
    const { w } = this;
    for (let n = 0; n < 2 + this.heat; n++) {
      this.winding = true;
      this.track = 5;
      this.halt();
      this.warnCircle(this.x, this.z, 2.6, 0.7);
      w.sound("windup", this.x, 0.8, 0.6);
      yield 0.7 - this.heat * 0.08;
      this.winding = false;
      this.track = 0;
      w.sound("slam", this.x, 1.2, 0.8);
      w.stage.shake(0.6);
      w.arcs.ring(this.x, this.z, 3, 0xff6b52, 0.4, 2);
      w.parts.burst(this.x, 0.1, this.z, { color: [0x857f8c, 0x655f6e], count: 26, speed: 6, up: 5, size: 0.2, tile: Tile.rough });
      this.strikeAt(this.x, this.z, 2.6, 20);
      w.bullets.ring(this.x, this.z, 15 + this.heat * 3, n * 0.2, { speed: 5.2, damage: this.power(9) });
      yield 0.5;
    }
  }
  private *charge(): Script {
    const { w } = this;
    this.winding = true;
    this.track = 6;
    this.halt();
    yield 0.35;
    this.track = 0;
    this.warnLane(this.yaw, 13, 2.2, 0.6);
    w.sound("windup", this.x, 1, 0.5);
    yield 0.6;
    this.winding = false;
    w.sound("charge", this.x, 1, 0.7);
    for (let t = 0; t < 1.5; t += 0.04) {
      const bx = this.x;
      const bz = this.z;
      this.dash(this.yaw, 13);
      this.strikeAt(this.x + Math.sin(this.yaw) * 0.6, this.z + Math.cos(this.yaw) * 0.6, 1.5, 22);
      if (Math.random() < 0.6) w.parts.burst(this.x, 0.1, this.z, { color: 0x857f8c, count: 2, speed: 2, up: 3, size: 0.18, life: 0.5 });
      yield 0.04;
      if (t > 0.16 && Math.hypot(this.x - bx, this.z - bz) < 0.2) {
        // Straight into the wall. This is your moment.
        this.dazed = 2.4;
        w.stage.shake(0.8);
        w.sound("slam", this.x, 1.3, 0.6);
        w.bullets.ring(this.x, this.z, 12, 0, { speed: 4.4, damage: this.power(8) });
        w.parts.burst(this.x, 1.5, this.z, { color: [0x857f8c, 0xffd257], count: 34, speed: 5, up: 7, size: 0.22, tile: Tile.rough });
        this.halt();
        yield 2.4;
        return;
      }
    }
    this.halt();
    yield 0.4;
  }
  /** Walls of bullets close in from both sides. Each has one way through. */
  private *gap(): Script {
    const { w } = this;
    this.winding = true;
    this.halt();
    w.sound("windup", this.x, 1, 0.8);
    yield 0.9;
    this.winding = false;
    for (let n = 0; n < 2 + this.heat; n++) {
      const hole = -6 + Math.random() * 12;
      const along = n % 2 === 1;
      for (let q = -9.5; q <= 9.5; q += 0.95) {
        if (Math.abs(q - hole) < 1.7) continue;
        const o = { speed: 4.6, damage: this.power(9), life: 6, size: 0.34 };
        if (along) w.bullets.fire(q, -8.4, 0, o);
        else w.bullets.fire(-11, q, Math.PI / 2, o);
      }
      w.sound("gate", undefined, 0.6, 1.2);
      yield 1.15 - this.heat * 0.12;
    }
  }
  override update(dt: number) {
    this.dazed -= dt;
    super.update(dt);
  }
  protected pose(dt: number) {
    const { s, k } = this.walkCycle(dt, 1.6);
    const a = this.act;
    const wind = this.winding;
    const p = wind ? ease.outCubic(clamp(this.actT / 0.6)) : 0;
    const daze = this.dazed > 0;
    this.rig.get("body").position.y = 1 + Math.abs(s) * 0.1 * k - (daze ? 0.3 : 0);
    this.bone("body", daze ? 0.35 : a === "charge" ? (wind ? -0.25 : 0.4) : 0.06, 0, daze ? Math.sin(this.w.time * 5) * 0.12 : s * 0.05 * k, dt, 10);
    for (const q of [1, -1]) {
      const up = a === "slam" ? (wind ? -2.5 * p : 0.2) : a === "gap" ? (wind ? -1.4 * p : -0.2) : daze ? 0.5 : 0;
      const out = a === "gap" && wind ? 1.1 : a === "charge" ? -0.5 : 0.15;
      this.bone(`arm${q}`, up + s * 0.15 * k * q, 0, out * q, dt, wind ? 9 : 26);
      this.bone(`door${q}`, 0, a === "charge" ? 1.2 * -q : 0, 0, dt, 10);
      this.bone(`leg${q}`, s * 0.55 * k * q, 0, 0, dt, 16);
    }
  }
}
