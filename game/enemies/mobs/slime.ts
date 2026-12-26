// Ink slime. Bounces after you leaving puddles that slow you down, and comes apart into smaller ones.
import { clamp, ease, turn } from "../../core/math.ts";
import type { World } from "../../core/world.ts";
import { rgb } from "../../gfx/batch.ts";
import { Tile } from "../../gfx/atlas.ts";
import type { Hit } from "../enemy.ts";
import { Scripted, type Script } from "../scripted.ts";

export class Slime extends Scripted {
  private size: number;
  private lift = 0;
  private puddles: { x: number; z: number; t: number }[] = [];
  constructor(w: World, x: number, z: number, size = 2) {
    super(w, x, z);
    this.size = size;
    this.setHp([14, 26, 48][size]!);
    this.r = [0.3, 0.42, 0.56][size]!;
    this.mass = [0.5, 0.9, 1.5][size]!;
    this.height = [0.7, 1, 1.35][size]!;
    this.worth = 1 + size;
    this.puppetScale = [0.52, 0.76, 1][size]!;
    this.rig.bone("body", "root", 0, 0, 0, [
      [0, 0.46, 0, 1.06, 0.92, 1.06, 0x3a3f8a, Tile.gem, 0.12], [0, 0.3, 0, 1.16, 0.5, 1.16, 0x31357a, Tile.gem, 0.1], [0, 0.95, 0, 0.8, 0.12, 0.8, 0x4a50a4, Tile.gem, 0.15],
      [0.2, 0.62, 0.54, 0.16, 0.24, 0.03, 0xf4f0ff, 0, 0.5], [-0.2, 0.62, 0.54, 0.16, 0.24, 0.03, 0xf4f0ff, 0, 0.5],
      [0.2, 0.58, 0.56, 0.08, 0.12, 0.02, 0x14122c], [-0.2, 0.58, 0.56, 0.08, 0.12, 0.02, 0x14122c], [0, 0.32, 0.59, 0.34, 0.07, 0.02, 0x14122c],
    ]);
  }
  protected breather() {
    return 0.35 + Math.random() * 0.4;
  }
  protected roam(dt: number, _d: number, dx: number, dz: number) {
    this.push(0, 0, 0, dt, 9);
    this.yaw = turn(this.yaw, Math.atan2(dx, dz), 8, dt);
  }
  protected choose(d: number): [string, Script] {
    return ["hop", this.hop(d)];
  }
  private *hop(d: number): Script {
    const big = d < 4 && Math.random() < 0.5;
    this.winding = big;
    if (big) this.warnCircle(this.w.hero.x, this.w.hero.z, 0.7 + this.r, 0.85);
    const tx = this.w.hero.x;
    const tz = this.w.hero.z;
    yield big ? 0.42 : 0.16;
    this.winding = false;
    const air = big ? 0.43 : 0.36;
    const s = this.w.room.steer(this.x, this.z);
    const vx = big ? (tx - this.x) / air : s.x * 4.4;
    const vz = big ? (tz - this.z) / air : s.z * 4.4;
    this.squash.v += 8;
    for (let t = 0; t < air; t += 0.03) {
      this.vx = vx;
      this.vz = vz;
      this.lift = Math.sin((t / air) * Math.PI) * (big ? 1.5 : 0.6);
      yield 0.03;
    }
    this.lift = 0;
    this.halt();
    this.squash.v -= 11;
    this.w.sound("hop", this.x, 0.4, 0.7);
    if (big) this.strikeAt(this.x, this.z, 0.75 + this.r, 8 + this.size * 3), this.w.stage.shake(0.08 * this.size);
    if (this.puddles.length < 7) this.puddles.push({ x: this.x, z: this.z, t: 4 });
  }
  override update(dt: number) {
    super.update(dt);
    const h = this.w.hero;
    this.puddles = this.puddles.filter((p) => {
      p.t -= dt;
      // Ink drags at your feet. Rolling skims right over it.
      if (h.state !== "roll" && Math.hypot(h.x - p.x, h.z - p.z) < 0.75) (h.vx *= Math.exp(-5 * dt)), (h.vz *= Math.exp(-5 * dt));
      return p.t > 0;
    });
  }
  protected override die(hit: Hit) {
    super.die(hit);
    if (!this.dead || this.size === 0 || this.shard) return;
    for (const s of [-1, 1]) {
      const e = new Slime(this.w, this.x + s * 0.4, this.z, this.size - 1);
      e.risen = 0.7;
      e.vx = s * 5;
      this.w.enemies.push(e);
    }
  }
  protected pose(dt: number) {
    this.rig.root.position.y = this.lift;
    this.squash.target = this.winding ? -0.8 * ease.outCubic(clamp(this.actT / 0.4)) : Math.sin(this.w.time * 5 + this.phase) * 0.06;
    void dt;
  }
  override draw(dt: number) {
    super.draw(dt);
    const b = this.w.stage.live;
    for (const p of this.puddles) {
      const s = Math.min(1, p.t * 1.5) * (0.8 + this.size * 0.22);
      const y = this.w.room.ground(p.x, p.z) + 0.03;
      b.box(p.x, y, p.z, s, 0.03, s * 0.8, rgb(0x2a2e6a), Tile.gem, 0.1);
      b.box(p.x + 0.1, y + 0.005, p.z - 0.08, s * 0.7, 0.03, s * 1.1, rgb(0x31357a), Tile.gem, 0.1);
    }
  }
}
