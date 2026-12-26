// Pike rat. Fast and thin, with a very long spear. The lunge is quick, but it only goes one way.
import { clamp, ease } from "../../core/math.ts";
import type { World } from "../../core/world.ts";
import { Tile } from "../../gfx/atlas.ts";
import { Scripted, type Script } from "../scripted.ts";

export class Piker extends Scripted {
  private side = Math.random() < 0.5 ? 1 : -1;
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.setHp(32);
    this.r = 0.36;
    this.height = 1.4;
    this.worth = 3;
    const fur = 0x8a7a68;
    const g = this.rig;
    g.bone("body", "root", 0, 0.5, 0, [[0, 0.24, 0, 0.46, 0.5, 0.4, 0x5a6b4a, Tile.cloth], [0, 0, 0, 0.5, 0.14, 0.44, 0x46543a, Tile.cloth], [0, 0.1, 0, 0.48, 0.07, 0.42, 0x4a3324, Tile.plank]]);
    g.bone("head", "body", 0, 0.52, 0.04, [
      [0, 0.16, 0, 0.36, 0.32, 0.34, fur, Tile.moss], [0, 0.1, 0.24, 0.2, 0.18, 0.2, 0x9a8a78, Tile.moss], [0, 0.13, 0.35, 0.08, 0.07, 0.05, 0xe08a8a],
      [0.17, 0.36, -0.04, 0.16, 0.18, 0.05, 0xc89a8a], [-0.17, 0.36, -0.04, 0.16, 0.18, 0.05, 0xc89a8a], [0.1, 0.2, 0.175, 0.06, 0.08, 0.02, 0x1c1418], [-0.1, 0.2, 0.175, 0.06, 0.08, 0.02, 0x1c1418],
      [0, 0.01, 0.31, 0.08, 0.07, 0.03, 0xf4ead4],
    ]);
    g.bone("tail", "body", 0, 0.02, -0.2, [[0, 0, -0.22, 0.07, 0.07, 0.5, 0xc89a8a], [0, 0.05, -0.55, 0.05, 0.05, 0.3, 0xc89a8a]]);
    g.bone("arms", "body", 0, 0.32, 0.06, [
      [0.26, -0.04, 0.12, 0.12, 0.12, 0.34, fur, Tile.moss], [-0.26, -0.04, 0.02, 0.12, 0.12, 0.34, fur, Tile.moss],
      [0.2, -0.08, 0.7, 0.07, 0.07, 2.3, 0x7a5535, Tile.bark], [0.2, -0.08, 1.95, 0.18, 0.05, 0.36, 0xc9d2e0, Tile.metal, 0.15], [0.2, -0.08, 2.18, 0.08, 0.05, 0.2, 0xe8ecf4, Tile.metal, 0.3], [0.2, -0.08, 1.7, 0.12, 0.12, 0.1, 0xc8483c, Tile.cloth],
    ]);
    for (const s of [1, -1]) g.bone(`leg${s}`, "root", 0.13 * s, 0.48, 0, [[0, -0.2, 0, 0.16, 0.4, 0.18, fur, Tile.moss], [0, -0.43, 0.06, 0.18, 0.1, 0.3, 0xc89a8a]]);
  }
  protected breather() {
    return 0.9 + Math.random() * 0.7;
  }
  protected roam(dt: number, d: number, dx: number, dz: number) {
    this.kite(dt, d, dx, dz, 2.6, 4.2, 3.4, this.side);
  }
  protected choose(d: number): [string, Script] | null {
    return d < 5.4 && this.w.room.clear(this.x, this.z, this.w.hero.x, this.w.hero.z) ? ["lunge", this.lunge()] : null;
  }
  private *lunge(): Script {
    this.winding = true;
    this.halt();
    this.track = 12;
    yield 0.24;
    this.track = 0;
    this.warnLane(this.yaw, 6, 0.7, 0.36);
    this.w.sound("windup", this.x, 0.5, 1.8);
    yield 0.36;
    this.winding = false;
    this.w.sound("swing", this.x, 0.7, 1.5);
    this.w.arcs.slash({ x: this.x, y: 0.8, z: this.z, yaw: this.yaw, from: -0.16, to: 0.16, inner: 0.8, outer: 3.4, color: 0xffb0a0, power: 1.2, life: 0.22 });
    let hit = false;
    for (let k = 0; k < 6; k++) {
      this.dash(this.yaw, 13);
      for (const reach of [0.6, 1.4, 2.1]) if (!hit && this.strikeAt(this.x + Math.sin(this.yaw) * reach, this.z + Math.cos(this.yaw) * reach, 0.55, 14)) hit = true;
      yield 0.04;
    }
    this.halt();
    this.side *= -1;
    yield 0.6;
  }
  protected pose(dt: number) {
    const { s, k } = this.walkCycle(dt, 3.2);
    const l = this.act === "lunge";
    const p = l ? ease.outCubic(clamp(this.actT / 0.5)) : 0;
    this.rig.get("body").position.y = 0.5 + Math.abs(s) * 0.07 * k - (this.winding ? 0.12 * p : 0);
    this.bone("body", l ? (this.winding ? -0.15 : 0.45) : 0.16 * k, 0, 0, dt, 22);
    this.rig.get("arms").position.z = 0.06 + (l ? (this.winding ? -0.5 * p : 0.45) : 0);
    this.bone("arms", l ? 0 : -0.35, 0, 0, dt, 18);
    this.bone("head", l ? -0.2 : 0, Math.sin(this.w.time * 3 + this.phase) * 0.12, 0, dt);
    this.rig.get("tail").rotation.y = Math.sin(this.w.time * 6 + this.phase) * 0.5;
    for (const q of [1, -1]) this.bone(`leg${q}`, l && !this.winding ? 0.8 * q : s * 0.85 * k * q, 0, 0, dt, 26);
  }
}
