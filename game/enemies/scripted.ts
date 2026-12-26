// Enemies whose attacks are written as scripts. Each `yield` waits that many seconds:
//   *burst() { this.winding = true; yield 0.6; this.winding = false; this.w.bullets.ring(this.x, this.z, 12); yield 0.4; }
import { angleDiff, clamp, damp, turn } from "../core/math.ts";
import { telegraphCircle, telegraphLane } from "../rules/telegraph.ts";
import { Enemy } from "./enemy.ts";

export type Script = Generator<number, void, void>;
interface Warning { x: number; z: number; r: number; lane: number; yaw: number; t: number; for: number }

export abstract class Scripted extends Enemy {
  /** Name of the attack in progress, for posing. Empty while walking. */
  protected act = "";
  /** Seconds into that attack. */
  protected actT = 0;
  /** Seconds until the next attack may start. */
  protected rest = 0.8 + Math.random() * 1.2;
  /** Turn speed during attacks. 0 commits to a direction. */
  protected track = 0;
  private script: Script | null = null;
  private wait = 0;
  private warnings: Warning[] = [];
  protected stride = Math.random() * 6;

  /** Choose an attack for this distance, or null to keep walking. */
  protected abstract choose(d: number): [name: string, run: Script] | null;
  /** Walking around between attacks. */
  protected abstract roam(dt: number, d: number, dx: number, dz: number): void;
  /** Seconds of breathing room after an attack. */
  protected abstract breather(): number;

  protected think(dt: number, d: number, dx: number, dz: number) {
    this.rest -= dt;
    this.warnings = this.warnings.filter((q) => (q.t += dt) < q.for);
    if (!this.script) {
      this.roam(dt, d, dx, dz);
      if (this.rest > 0 || d > 40) return;
      const next = this.choose(d);
      if (!next) return void (this.rest = 0.25);
      [this.act, this.script] = next;
      this.actT = this.wait = 0;
      return;
    }
    this.actT += dt;
    this.wait -= dt;
    if (this.track > 0) this.yaw = turn(this.yaw, Math.atan2(dx, dz), this.track, dt);
    for (let n = 0; this.wait <= 0 && n < 40; n++) {
      const s = this.script.next();
      if (s.done) return this.drop();
      this.wait += Math.max(0.005, s.value);
    }
  }
  /** Ends the current attack early. */
  protected drop(rest = this.breather()) {
    this.script = null;
    this.act = "";
    this.winding = false;
    this.track = 0;
    this.warnings = [];
    this.rest = rest;
  }
  protected override onHurt() {
    // A solid hit knocks small enemies out of whatever they were winding up.
    if (!this.boss && this.winding && this.stun > 0.3) this.drop(0.5);
  }

  // ---- things scripts use ----

  protected warnCircle(x: number, z: number, r: number, seconds: number) {
    this.warnings.push({ x, z, r, lane: 0, yaw: 0, t: 0, for: seconds });
  }
  protected warnLane(yaw: number, length: number, width: number, seconds: number) {
    this.warnings.push({ x: this.x, z: this.z, r: width, lane: length, yaw, t: 0, for: seconds });
  }
  /** Eases velocity towards a direction. */
  protected push(x: number, z: number, speed: number, dt: number, rate = 6) {
    this.vx = damp(this.vx, x * speed, rate, dt);
    this.vz = damp(this.vz, z * speed, rate, dt);
  }
  protected dash(yaw: number, speed: number) {
    this.vx = Math.sin(yaw) * speed;
    this.vz = Math.cos(yaw) * speed;
  }
  protected halt() {
    this.vx = this.vz = 0;
  }
  protected toHero() {
    return Math.atan2(this.w.hero.x - this.x, this.w.hero.z - this.z);
  }
  /** Hurts the hero if they're within `r` of a point. */
  protected strikeAt(x: number, z: number, r: number, damage: number) {
    let hit = false;
    for (const h of this.w.heroes) if (Math.hypot(h.x - x, h.z - z) < r && h.hurt(this.power(damage), x, z)) hit = true;
    return hit;
  }
  /** Is the hero roughly in front? */
  protected ahead(cone = 0.7) {
    return Math.abs(angleDiff(this.yaw, this.toHero())) < cone;
  }
  /** Keeps a comfortable distance and circles, for enemies that shoot. */
  protected kite(dt: number, d: number, dx: number, dz: number, near: number, far: number, speed: number, side: number) {
    this.yaw = turn(this.yaw, Math.atan2(dx, dz), 7, dt);
    if (d > far || !this.w.room.clear(this.x, this.z, this.w.hero.x, this.w.hero.z)) {
      const s = this.w.room.steer(this.x, this.z);
      return this.push(s.x, s.z, speed, dt);
    }
    const away = d < near ? -1 : 0;
    this.push(dx * away - dz * side * 0.7, dz * away + dx * side * 0.7, speed, dt);
  }

  // ---- looks ----

  /** Eases a bone's rotation towards a pose. */
  protected bone(name: string, x: number, y: number, z: number, dt: number, rate = 14) {
    const r = this.rig.get(name).rotation;
    const e = 1 - Math.exp(-rate * dt);
    r.x += (x - r.x) * e;
    r.y += (y - r.y) * e;
    r.z += (z - r.z) * e;
  }
  protected walkCycle(dt: number, pace = 2.4) {
    const speed = Math.hypot(this.vx, this.vz);
    this.stride += dt * (1.5 + speed * pace);
    return { s: Math.sin(this.stride), k: clamp(speed / 2.4) };
  }
  override draw(dt: number) {
    super.draw(dt);
    if (this.dead) return;
    for (const q of this.warnings) {
      const p = clamp(q.t / q.for);
      if (q.lane) telegraphLane(this.w, q.x, q.z, q.yaw, q.lane, q.r, p);
      else telegraphCircle(this.w, q.x, q.z, q.r, p);
    }
  }
}
