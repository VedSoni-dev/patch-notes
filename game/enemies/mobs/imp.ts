// Candle imp. Keeps its distance, spits fans of wax, and blinks away when you get close.
import { ease, clamp } from "../../core/math.ts";
import type { World } from "../../core/world.ts";
import { Tile } from "../../gfx/atlas.ts";
import { Scripted, type Script } from "../scripted.ts";

export class Imp extends Scripted {
  private side = Math.random() < 0.5 ? 1 : -1;
  private blinkAt = 0;
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.setHp(26);
    this.r = 0.34;
    this.mass = 0.8;
    this.height = 1.35;
    this.worth = 3;
    const wax = 0xefe2c4;
    const g = this.rig;
    g.bone("body", "root", 0, 0.34, 0, [
      [0, 0.28, 0, 0.4, 0.62, 0.4, wax, Tile.rough], [0, 0.02, 0, 0.5, 0.12, 0.5, 0xd8c8a4, Tile.rough],
      [0.19, 0.42, 0.06, 0.08, 0.3, 0.1, 0xf8efd8], [-0.18, 0.36, -0.1, 0.08, 0.36, 0.1, 0xf8efd8],
      [0.1, 0.4, 0.205, 0.09, 0.12, 0.02, 0x2c1c18], [-0.1, 0.4, 0.205, 0.09, 0.12, 0.02, 0x2c1c18],
      [0, 0.23, 0.205, 0.2, 0.06, 0.02, 0x7a2418, 0, 0.4],
    ]);
    g.bone("flame", "body", 0, 0.62, 0, [[0, 0.06, 0, 0.05, 0.14, 0.05, 0x2c1c18], [0, 0.2, 0, 0.22, 0.24, 0.22, 0xff7a1c, 0, 1.4], [0, 0.36, 0, 0.13, 0.2, 0.13, 0xffc23c, 0, 1.5]]);
    for (const s of [1, -1]) {
      g.bone(`arm${s}`, "body", 0.23 * s, 0.38, 0, [[0.03 * s, -0.12, 0, 0.09, 0.28, 0.1, wax, Tile.rough]]);
      g.bone(`leg${s}`, "root", 0.11 * s, 0.32, 0, [[0, -0.14, 0.02, 0.12, 0.3, 0.16, 0xd8c8a4, Tile.rough]]);
    }
  }
  protected breather() {
    return 1.3 + Math.random() * 0.9;
  }
  protected roam(dt: number, d: number, dx: number, dz: number) {
    this.kite(dt, d, dx, dz, 4, 8, 2.7, this.side);
  }
  protected choose(d: number): [string, Script] | null {
    if (d < 2.6 && this.w.time > this.blinkAt) return ["blink", this.blink()];
    if (!this.w.room.clear(this.x, this.z, this.w.hero.x, this.w.hero.z)) return null;
    return ["spit", this.spit()];
  }
  private *spit(): Script {
    this.track = 8;
    this.winding = true;
    this.w.sound("windup", this.x, 0.4, 1.6);
    yield 0.55;
    this.winding = false;
    const volleys = this.w.depth > 4 ? 2 : 1;
    for (let k = 0; k < volleys; k++) {
      this.w.bullets.fan(this.x, this.z, this.toHero(), k % 2 ? 4 : 3, 0.62, { speed: 6.2, damage: this.power(8), color: 0xff8a3c });
      this.w.sound("lob", this.x, 0.5, 1.5);
      this.squash.v += 6;
      yield 0.3;
    }
  }
  private *blink(): Script {
    this.blinkAt = this.w.time + 4;
    this.winding = true;
    this.halt();
    yield 0.22;
    this.winding = false;
    const puff = () => this.w.parts.burst(this.x, 0.6, this.z, { color: [0xff8a3c, 0xefe2c4], count: 14, speed: 2.4, up: 3, size: 0.13, life: 0.6, glow: 1 });
    puff();
    const s = this.w.room.randomSpot(4.5);
    this.x = s.x;
    this.z = s.z;
    this.y = this.w.room.ground(s.x, s.z);
    puff();
    this.squash.v += 9;
    this.w.sound("spawn", this.x, 0.4, 1.8);
    yield 0.35;
  }
  protected pose(dt: number) {
    const { s, k } = this.walkCycle(dt, 3.6);
    const spit = this.act === "spit";
    const p = this.winding ? ease.outCubic(clamp(this.actT / 0.5)) : 0;
    this.rig.get("body").position.y = 0.34 + Math.abs(s) * 0.08 * k;
    this.bone("body", spit ? (this.winding ? -0.35 * p : 0.4) : 0.1 * k, 0, s * 0.08 * k, dt, 20);
    const f = this.rig.get("flame");
    f.scale.setScalar(1 + Math.sin(this.w.time * 17 + this.phase) * 0.12 + p * 0.9);
    f.rotation.z = Math.sin(this.w.time * 6 + this.phase) * 0.14 - this.vx * 0.05;
    for (const q of [1, -1]) {
      this.bone(`arm${q}`, spit ? -2.2 * p - 0.6 : s * 0.5 * k * q, 0, 0.3 * q, dt, 18);
      this.bone(`leg${q}`, s * 0.8 * k * q, 0, 0, dt, 24);
    }
  }
}
