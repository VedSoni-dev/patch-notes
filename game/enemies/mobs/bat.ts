// Stitch bat. Comes in flocks, flutters just out of reach, then dives in a straight line.

import type { World } from "../../core/world.ts";
import { Tile } from "../../gfx/atlas.ts";
import { Scripted, type Script } from "../scripted.ts";

export class Bat extends Scripted {
  private side = Math.random() < 0.5 ? 1 : -1;
  private lift = 1.5;
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.setHp(15);
    this.r = 0.34;
    this.mass = 0.5;
    this.height = 1.7;
    this.worth = 1;
    const fur = 0x4a3a56;
    const g = this.rig;
    g.bone("body", "root", 0, 1.5, 0, [
      [0, 0, 0, 0.36, 0.34, 0.4, fur, Tile.moss], [0, 0.14, 0.16, 0.3, 0.26, 0.26, 0x5c4a6a, Tile.moss],
      [0.1, 0.32, 0.14, 0.09, 0.2, 0.06, fur, Tile.cloth], [-0.1, 0.32, 0.14, 0.09, 0.2, 0.06, fur, Tile.cloth],
      [0.08, 0.17, 0.3, 0.08, 0.08, 0.02, 0xff6b52, 0, 1.6], [-0.08, 0.17, 0.3, 0.08, 0.08, 0.02, 0xff6b52, 0, 1.6],
      [0.05, 0.03, 0.29, 0.04, 0.1, 0.03, 0xf4ead4], [-0.05, 0.03, 0.29, 0.04, 0.1, 0.03, 0xf4ead4],
    ]);
    for (const s of [1, -1]) {
      g.bone(`wing${s}`, "body", 0.16 * s, 0.05, 0, [[0.22 * s, 0, 0, 0.44, 0.05, 0.36, 0x6b4a72, Tile.cloth]]);
      g.bone(`tip${s}`, `wing${s}`, 0.44 * s, 0, 0, [[0.17 * s, 0, 0.02, 0.34, 0.04, 0.26, 0x8a5a86, Tile.cloth], [0.3 * s, 0, -0.12, 0.08, 0.05, 0.12, 0x2c2034]]);
    }
  }
  protected breather() {
    return 1.4 + Math.random() * 1.6;
  }
  protected roam(dt: number, d: number, dx: number, dz: number) {
    this.kite(dt, d, dx, dz, 2.6, 4.6, 3.6, this.side);
  }
  protected choose(d: number): [string, Script] | null {
    return d < 6 ? ["dive", this.dive()] : null;
  }
  private *dive(): Script {
    this.winding = true;
    this.track = 9;
    this.halt();
    yield 0.45;
    this.track = 0;
    this.winding = false;
    this.w.sound("lob", this.x, 0.5, 1.9);
    this.dash(this.yaw, 11);
    for (let k = 0; k < 9; k++) {
      this.dash(this.yaw, 11);
      if (this.strikeAt(this.x, this.z, 0.75, 9)) break;
      yield 0.045;
    }
    this.side *= -1;
    yield 0.25;
  }
  protected pose(dt: number) {
    const dive = this.act === "dive";
    const flap = Math.sin(this.w.time * (dive && !this.winding ? 34 : 17) + this.phase) * (dive && !this.winding ? 0.25 : 0.85);
    this.lift += ((dive ? (this.winding ? 2.1 : 0.75) : 1.55) - this.lift) * (1 - Math.exp(-(dive ? 16 : 5) * dt));
    this.rig.root.position.y = this.lift - 1.5 + Math.sin(this.w.time * 4 + this.phase) * 0.1;
    this.bone("body", dive && !this.winding ? 0.7 : 0.1, 0, 0, dt, 18);
    for (const s of [1, -1]) {
      this.rig.get(`wing${s}`).rotation.z = flap * s;
      this.rig.get(`tip${s}`).rotation.z = flap * 0.7 * s;
    }
  }
}
