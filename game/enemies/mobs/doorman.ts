// Doorman. Carries a whole door. Nothing gets through the front, so go around, or wait for the shove.
import { angleDiff, clamp, ease, turn } from "../../core/math.ts";
import type { World } from "../../core/world.ts";
import { Tile } from "../../gfx/atlas.ts";
import type { Hit } from "../enemy.ts";
import { Scripted, type Script } from "../scripted.ts";

export class Doorman extends Scripted {
  /** Seconds the door stays knocked aside. */
  private open = 0;
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.setHp(58);
    this.r = 0.5;
    this.mass = 2.2;
    this.height = 1.8;
    this.worth = 5;
    const g = this.rig;
    const coat = 0x3f5a78;
    g.bone("body", "root", 0, 0.62, 0, [
      [0, 0.32, 0, 0.66, 0.66, 0.44, coat, Tile.cloth], [0, 0.02, 0, 0.7, 0.16, 0.48, 0x2c4058, Tile.cloth],
      [0, 0.36, 0.23, 0.08, 0.5, 0.03, 0xe0a848, Tile.metal], [0.36, 0.6, 0, 0.2, 0.12, 0.4, 0xe0a848, Tile.metal], [-0.36, 0.6, 0, 0.2, 0.12, 0.4, 0xe0a848, Tile.metal],
    ]);
    g.bone("head", "body", 0, 0.68, 0, [
      [0, 0.2, 0, 0.42, 0.4, 0.4, 0xd8a884, Tile.skin], [0, 0.45, 0, 0.5, 0.18, 0.48, 0x2c4058, Tile.cloth], [0, 0.37, 0.24, 0.44, 0.05, 0.16, 0x1c2a3a],
      [0.1, 0.22, 0.205, 0.07, 0.07, 0.02, 0x241a2c], [-0.1, 0.22, 0.205, 0.07, 0.07, 0.02, 0x241a2c], [0, 0.09, 0.21, 0.28, 0.08, 0.03, 0x5c3b22],
    ]);
    for (const s of [1, -1]) g.bone(`leg${s}`, "root", 0.17 * s, 0.6, 0, [[0, -0.2, 0, 0.24, 0.42, 0.26, 0x2c3440, Tile.cloth], [0, -0.48, 0.04, 0.26, 0.2, 0.34, 0x241a1c, Tile.cloth]]);
    g.bone("arm", "body", 0, 0.34, 0, [[0.4, 0, 0.22, 0.18, 0.18, 0.5, coat, Tile.cloth], [-0.4, 0, 0.22, 0.18, 0.18, 0.5, coat, Tile.cloth]]);
    g.bone("door", "arm", 0, 0, 0.52, [
      [0, 0.06, 0, 1.24, 1.72, 0.14, 0x9a6438, Tile.plank], [0, 0.94, 0, 1.36, 0.14, 0.2, 0x6d4527, Tile.bark], [0, -0.8, 0, 1.36, 0.12, 0.2, 0x6d4527, Tile.bark],
      [0.62, 0.06, 0, 0.14, 1.8, 0.2, 0x6d4527, Tile.bark], [-0.62, 0.06, 0, 0.14, 1.8, 0.2, 0x6d4527, Tile.bark],
      [0.4, 0.02, 0.1, 0.12, 0.12, 0.1, 0xe0a848, Tile.metal, 0.4], [0, 0.55, 0.09, 0.5, 0.3, 0.04, 0xeee4d2, Tile.cloth], [0, 0.55, 0.12, 0.36, 0.06, 0.02, 0xc8483c],
    ]);
  }
  private get shut() {
    return this.open <= 0 && this.act !== "shove";
  }
  override damage(amount: number, hit: Hit) {
    const front = Math.abs(angleDiff(this.yaw, Math.atan2(-hit.dx, -hit.dz))) < 1.05;
    if (this.shut && front && !hit.quiet && amount < 9000 && this.risen >= 1) {
      const { w } = this;
      this.squash.v -= 3;
      w.sound("crack", this.x, 0.6, 1.4);
      w.parts.burst(this.x + Math.sin(this.yaw) * 0.7, 0.9, this.z + Math.cos(this.yaw) * 0.7, { color: [0x9a6438, 0xe0a848], count: 6, speed: 2.4, up: 2.5, size: 0.1, life: 0.4 });
      w.numbers.add("0", this.x, this.y + this.height + 0.3, this.z, 0x9fb4d0, 0.8);
      // Finishers knock the door aside for a moment.
      if (hit.heavy) this.open = 1.5, w.sound("slam", this.x, 0.6, 1.5);
      return;
    }
    super.damage(amount, hit);
  }
  protected breather() {
    return 1 + Math.random() * 0.8;
  }
  protected roam(dt: number, d: number, dx: number, dz: number) {
    this.open -= dt;
    this.yaw = turn(this.yaw, Math.atan2(dx, dz), this.open > 0 ? 1 : 3.2, dt);
    const s = this.w.room.steer(this.x, this.z);
    this.push(s.x, s.z, this.open > 0 ? 0 : d > 1.7 ? 2.2 : 0.4, dt);
  }
  protected choose(d: number): [string, Script] | null {
    return d < 3.4 && this.open <= 0 && this.ahead(0.5) ? ["shove", this.shove()] : null;
  }
  private *shove(): Script {
    this.winding = true;
    this.track = 5;
    this.halt();
    this.warnLane(this.yaw, 4.2, 1.3, 0.6);
    this.w.sound("windup", this.x, 0.6, 0.8);
    yield 0.6;
    this.winding = false;
    this.track = 0;
    this.w.sound("charge", this.x, 0.6, 1.3);
    for (let k = 0; k < 7; k++) {
      this.dash(this.yaw, 9);
      if (this.strikeAt(this.x + Math.sin(this.yaw) * 0.6, this.z + Math.cos(this.yaw) * 0.6, 1.05, 16)) {
        this.w.hero.vx += Math.sin(this.yaw) * 13;
        this.w.hero.vz += Math.cos(this.yaw) * 13;
        break;
      }
      yield 0.05;
    }
    this.halt();
    yield 0.75; // Overextended, and wide open.
  }
  protected pose(dt: number) {
    const { s, k } = this.walkCycle(dt, 2.2);
    const shove = this.act === "shove";
    const p = shove ? ease.outCubic(clamp(this.actT / 0.5)) : 0;
    this.rig.get("body").position.y = 0.62 + Math.abs(s) * 0.05 * k;
    this.bone("body", shove ? (this.winding ? -0.3 * p : 0.4) : 0.12 * k, 0, 0, dt, 16);
    this.bone("arm", 0, 0, 0, dt);
    this.rig.get("arm").position.z = shove ? (this.winding ? -0.22 * p : 0.4) : 0;
    this.bone("door", this.open > 0 ? -0.2 : 0, this.open > 0 ? 1.5 : 0, this.open > 0 ? 0.2 : 0, dt, 12);
    this.rig.get("door").position.x = this.open > 0 ? 0.75 : 0;
    this.bone("head", 0, Math.sin(this.w.time * 1.4 + this.phase) * 0.2, 0, dt, 6);
    for (const q of [1, -1]) this.bone(`leg${q}`, s * 0.6 * k * q, 0, 0, dt, 24);
  }
}
