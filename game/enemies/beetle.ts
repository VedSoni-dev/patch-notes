// Stone beetle. Backs up, glows, then charges in a straight line. Bait it into a wall and it's helpless.
import { angleDiff, damp, ease, clamp, turn } from "../core/math.ts";
import type { World } from "../core/world.ts";
import { Tile } from "../gfx/atlas.ts";
import { Enemy } from "./enemy.ts";
import { telegraphLane } from "../rules/telegraph.ts";

const LEGS = [[0.5, 0.34], [0.54, 0], [0.5, -0.34]] as const;

export class Beetle extends Enemy {
  private rest = 0.6;
  private step = 0;
  private flip = 0;
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.setHp(72);
    this.r = 0.62;
    this.mass = 2.4;
    this.height = 1.05;
    this.worth = 5;
    const g = this.rig;
    const a = 0x858086;
    const b = 0x706b72;
    g.bone("body", "root", 0, 0.5, 0, [
      [0, 0, 0, 0.95, 0.42, 1.0, b, Tile.rough],
      [0, 0.26, -0.05, 0.82, 0.24, 0.86, a, Tile.cobble],
      [0, 0.42, -0.1, 0.56, 0.16, 0.6, 0x949096, Tile.cobble],
      [0.2, 0.46, -0.22, 0.3, 0.12, 0.3, 0x6f8a3a, Tile.moss],
      [0, 0.02, 0.52, 0.36, 0.3, 0.08, 0xff6a18, Tile.gem, 1.4],
      [0, 0.24, 0.5, 0.5, 0.12, 0.14, a, Tile.rough],
      [0.26, 0.02, 0.52, 0.14, 0.34, 0.14, a, Tile.rough],
      [-0.26, 0.02, 0.52, 0.14, 0.34, 0.14, a, Tile.rough],
      [0.2, -0.16, 0.62, 0.12, 0.14, 0.24, 0x5b5366, Tile.rough],
      [-0.2, -0.16, 0.62, 0.12, 0.14, 0.24, 0x5b5366, Tile.rough],
    ]);
    LEGS.forEach(([lx, lz], i) => {
      for (const s of [1, -1])
        g.bone(`leg${i}${s}`, "body", lx * s, 0, lz, [
          [0.13 * s, 0.05, 0, 0.3, 0.16, 0.16, a, Tile.rough],
          [0.26 * s, -0.2, 0, 0.16, 0.5, 0.18, b, Tile.rough],
        ]);
    });
  }
  protected softness() {
    return this.state === "flipped" ? 2 : 1;
  }
  protected think(dt: number, d: number, dx: number, dz: number) {
    this.rest -= dt;
    if (this.state === "wind") {
      this.winding = true;
      this.yaw = this.t < 0.5 ? turn(this.yaw, Math.atan2(dx, dz), 8, dt) : this.yaw;
      const back = this.t < 0.6 ? -1.3 : 0;
      this.vx = damp(this.vx, Math.sin(this.yaw) * back, 8, dt);
      this.vz = damp(this.vz, Math.cos(this.yaw) * back, 8, dt);
      if (this.t > 0.8) {
        this.enter("charge");
        this.w.sound("charge", this.x);
      }
    } else if (this.state === "charge") {
      const s = 11.5 * Math.min(1, this.t * 6);
      this.vx = Math.sin(this.yaw) * s;
      this.vz = Math.cos(this.yaw) * s;
      this.w.room.trample(this, this.r, this.vx, this.vz);
      if (Math.random() < dt * 60) this.w.parts.burst(this.x, 0.1, this.z, { color: [0x8f8886, 0xff8a2a], count: 1, speed: 1.5, up: 2.5, size: 0.15, life: 0.5, glow: 0.4 });
      if (d < this.r + 0.5 && this.w.hero.hurt(this.power(20), this.x - dx, this.z - dz)) this.enter("tired");
      if (this.t > 0.95) this.enter("tired");
    } else if (this.state === "flipped") {
      this.vx = damp(this.vx, 0, 5, dt);
      this.vz = damp(this.vz, 0, 5, dt);
      if (this.t > 2) this.enter("tired");
    } else if (this.state === "tired") {
      this.vx = damp(this.vx, 0, 5, dt);
      this.vz = damp(this.vz, 0, 5, dt);
      if (this.t > 0.55) {
        this.enter("walk");
        this.rest = 1.1 + Math.random();
      }
    } else {
      const s = this.w.room.steer(this.x, this.z);
      this.yaw = turn(this.yaw, Math.atan2(s.x, s.z), 5, dt);
      this.vx = damp(this.vx, Math.sin(this.yaw) * 2.1, 6, dt);
      this.vz = damp(this.vz, Math.cos(this.yaw) * 2.1, 6, dt);
      const facing = Math.abs(angleDiff(this.yaw, Math.atan2(dx, dz))) < 0.6;
      if (d < 7.5 && this.rest <= 0 && facing && this.w.room.clear(this.x, this.z, this.w.hero.x, this.w.hero.z)) {
        this.enter("wind");
        this.w.sound("windup", this.x, 0.8, 0.8);
      }
    }
  }
  protected onWall() {
    if (this.state !== "charge" || this.t < 0.12) return;
    const { w } = this;
    this.enter("flipped");
    this.vx *= -0.5;
    this.vz *= -0.5;
    w.stage.shake(0.45);
    w.sound("slam", this.x, 1, 1.2);
    w.parts.burst(this.x + Math.sin(this.yaw) * 0.6, 0.6, this.z + Math.cos(this.yaw) * 0.6, { color: [0x858086, 0x9f9894, 0xffd257], count: 18, speed: 4, up: 5, size: 0.18, tile: Tile.rough });
    for (const p of w.room.propAt(this.x + Math.sin(this.yaw) * 0.6, this.z + Math.cos(this.yaw) * 0.6, 0.7)) w.room.breakProp(p, Math.sin(this.yaw), Math.cos(this.yaw));
  }
  protected pose(dt: number) {
    const g = this.rig;
    const body = g.get("body");
    const speed = Math.hypot(this.vx, this.vz);
    this.step += dt * (3 + speed * 3.2);
    this.flip = damp(this.flip, this.state === "flipped" ? 1 : 0, this.state === "flipped" ? 12 : 9, dt);
    const wind = this.state === "wind" ? clamp(this.t / 0.8) : 0;
    const shake = wind > 0.55 ? Math.sin(this.w.time * 70) * 0.035 : 0;
    body.position.y = 0.5 + Math.abs(Math.sin(this.step)) * 0.05 + this.flip * 0.12;
    body.position.x = shake;
    body.position.z = -ease.outCubic(wind) * 0.22;
    body.rotation.x = -ease.outCubic(wind) * 0.3 + (this.state === "charge" ? 0.2 : 0);
    body.rotation.z = this.flip * Math.PI + (this.flip > 0.5 ? Math.sin(this.w.time * 9) * 0.1 : 0);
    LEGS.forEach((_, i) => {
      for (const s of [1, -1]) {
        const leg = g.get(`leg${i}${s}`);
        const p = this.step + (i % 2 ? Math.PI : 0) + (s > 0 ? Math.PI : 0);
        leg.rotation.y = Math.sin(p) * 0.45;
        leg.rotation.z = (Math.max(0, Math.cos(p)) * 0.4 + this.flip * Math.sin(this.w.time * 22 + i + s) * 0.5) * s;
      }
    });
    if (this.state === "wind") telegraphLane(this.w, this.x, this.z, this.yaw, 7.5, this.r * 1.7, wind);
  }
}
