// Notice board totem. Doesn't move, spins slowly, and won't stop posting bullets.
import type { World } from "../../core/world.ts";
import { Tile } from "../../gfx/atlas.ts";
import { Scripted, type Script } from "../scripted.ts";

export class Totem extends Scripted {
  private spin = Math.random() * 6;
  private rate = 0.5;
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.setHp(60);
    this.r = 0.52;
    this.mass = 60;
    this.height = 2.3;
    this.worth = 5;
    const g = this.rig;
    g.bone("base", "root", 0, 0, 0, [[0, 0.16, 0, 1, 0.32, 1, 0x6d6673, Tile.rough], [0, 0.4, 0, 0.74, 0.18, 0.74, 0x857f8c, Tile.chisel]]);
    for (let i = 0; i < 3; i++) {
      const c = [0x8a7a74, 0x7a6f80, 0x937f6c][i]!;
      g.bone(`tier${i}`, "root", 0, 0.76 + i * 0.52, 0, [
        [0, 0, 0, 0.72 - i * 0.05, 0.48, 0.72 - i * 0.05, c, Tile.rough],
        ...[0, 1, 2, 3].flatMap((k) => {
          const a = (k / 4) * Math.PI * 2;
          const o = 0.37 - i * 0.025;
          return [[Math.sin(a) * o, 0.02, Math.cos(a) * o, k % 2 ? 0.04 : 0.24, 0.2, k % 2 ? 0.24 : 0.04, 0xff6b52, Tile.gem, 1.1]] as const;
        }),
      ]);
    }
    g.bone("cap", "root", 0, 2.25, 0, [[0, 0, 0, 0.86, 0.14, 0.86, 0x6d6673, Tile.rough], [0, 0.16, 0, 0.3, 0.24, 0.3, 0xffc52e, Tile.gem, 0.7]]);
  }
  protected breather() {
    return 1.5;
  }
  protected roam(dt: number) {
    this.push(0, 0, 0, dt, 12);
  }
  protected choose(): [string, Script] {
    return Math.random() < 0.55 ? ["spiral", this.spiral()] : ["rings", this.rings()];
  }
  private *spiral(): Script {
    this.winding = true;
    this.w.sound("windup", this.x, 0.6, 0.9);
    yield 0.8;
    this.winding = false;
    const arms = this.w.depth > 5 ? 3 : 2;
    const way = Math.random() < 0.5 ? 1 : -1;
    for (let k = 0; k < 26; k++) {
      this.w.bullets.ring(this.x, this.z, arms, this.spin * way + k * 0.24 * way, { speed: 4.6, damage: this.power(8) });
      if (k % 4 === 0) this.w.sound("tick", this.x, 0.3, 0.8);
      yield 0.11;
    }
  }
  private *rings(): Script {
    this.winding = true;
    yield 0.8;
    this.winding = false;
    for (let k = 0; k < 3; k++) {
      this.w.bullets.ring(this.x, this.z, 13, k * 0.24, { speed: 4.2 + k * 0.5, damage: this.power(8) });
      this.w.sound("lob", this.x, 0.5, 0.8);
      this.squash.v -= 6;
      yield 0.6;
    }
  }
  protected pose(dt: number) {
    this.rate += ((this.act ? (this.winding ? 9 : 4.5) : 0.6) - this.rate) * (1 - Math.exp(-3 * dt));
    this.spin += dt * this.rate;
    for (let i = 0; i < 3; i++) this.rig.get(`tier${i}`).rotation.y = this.spin * (i % 2 ? -1 : 1) - this.yaw;
    this.rig.get("cap").rotation.y = -this.yaw + this.spin * 0.4;
    this.rig.get("cap").position.y = 2.25 + (this.winding ? Math.sin(this.w.time * 50) * 0.03 : 0);
  }
}
