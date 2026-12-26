// Mortar toad. Sits still, swells up, and drops a pattern of embers where you're about to be.
import { clamp, ease, turn } from "../../core/math.ts";
import type { World } from "../../core/world.ts";
import { Tile } from "../../gfx/atlas.ts";
import { Scripted, type Script } from "../scripted.ts";

export class Toad extends Scripted {
  private lift = 0;
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.setHp(66);
    this.r = 0.6;
    this.mass = 2.6;
    this.height = 1.3;
    this.worth = 6;
    const skin = 0x9a4a34;
    const g = this.rig;
    g.bone("body", "root", 0, 0.42, 0, [
      [0, 0, 0, 1.1, 0.62, 1.1, skin, Tile.rough], [0, 0.34, -0.12, 0.86, 0.2, 0.76, 0x7a3626, Tile.rough], [0, -0.18, 0.1, 1.0, 0.3, 1.02, 0xd89a6a, Tile.rough],
      [0.3, 0.42, 0.36, 0.26, 0.26, 0.26, skin, Tile.rough], [-0.3, 0.42, 0.36, 0.26, 0.26, 0.26, skin, Tile.rough], [0.3, 0.45, 0.5, 0.16, 0.12, 0.03, 0xffc23c, 0, 1.2], [-0.3, 0.45, 0.5, 0.16, 0.12, 0.03, 0xffc23c, 0, 1.2],
      [0.2, 0.47, -0.2, 0.2, 0.12, 0.2, 0xb0583c, Tile.rough], [-0.26, 0.45, -0.32, 0.16, 0.12, 0.16, 0xb0583c, Tile.rough],
    ]);
    g.bone("throat", "body", 0, -0.02, 0.48, [[0, 0, 0.06, 0.7, 0.34, 0.2, 0xff8a3c, Tile.gem, 0.5]]);
    for (const s of [1, -1]) {
      g.bone(`leg${s}`, "root", 0.52 * s, 0.2, -0.24, [[0.06 * s, 0, 0, 0.34, 0.36, 0.6, 0x7a3626, Tile.rough], [0.1 * s, -0.15, 0.34, 0.36, 0.1, 0.36, skin, Tile.rough]]);
      g.bone(`arm${s}`, "root", 0.46 * s, 0.2, 0.42, [[0, 0, 0, 0.2, 0.36, 0.22, skin, Tile.rough], [0, -0.15, 0.1, 0.3, 0.1, 0.3, 0x7a3626, Tile.rough]]);
    }
  }
  protected breather() {
    return 1.5 + Math.random();
  }
  protected roam(dt: number, _d: number, dx: number, dz: number) {
    this.push(0, 0, 0, dt, 10);
    this.yaw = turn(this.yaw, Math.atan2(dx, dz), 3, dt);
  }
  protected choose(d: number): [string, Script] | null {
    if (d < 2.6 || d > 11) return ["leap", this.leap(d < 2.6)];
    return ["mortar", this.mortar()];
  }
  private *mortar(): Script {
    this.winding = true;
    this.track = 4;
    this.w.sound("windup", this.x, 0.7, 0.6);
    yield 0.85;
    this.winding = false;
    const { hero, shots } = this.w;
    const side = Math.random() * 6.28;
    const spots = [[0, 0], ...[0, 1, 2].map((k) => [Math.sin(side + k * 2.1) * 2.5, Math.cos(side + k * 2.1) * 2.5])];
    for (const [ox, oz] of spots) {
      shots.ember(this.x, this.y + 1.2, this.z, hero.x + hero.vx * 0.4 + ox!, hero.z + hero.vz * 0.4 + oz!, this.power(13));
      this.w.sound("lob", this.x, 0.7, 0.7);
      this.squash.v -= 7;
      yield 0.14;
    }
  }
  private *leap(away: boolean): Script {
    this.winding = true;
    yield 0.35;
    this.winding = false;
    const s = this.w.room.steer(this.x, this.z);
    const k = away ? -1 : 1;
    this.squash.v += 9;
    for (let t = 0; t < 0.5; t += 0.04) {
      this.vx = s.x * 6 * k;
      this.vz = s.z * 6 * k;
      this.lift = Math.sin((t / 0.5) * Math.PI) * 1.3;
      yield 0.04;
    }
    this.lift = 0;
    this.halt();
    this.squash.v -= 10;
    this.w.stage.shake(0.12);
    this.w.sound("hop", this.x, 0.8, 0.5);
    this.strikeAt(this.x, this.z, 1.1, 10);
  }
  protected pose(dt: number) {
    const mortar = this.act === "mortar";
    const p = mortar && this.winding ? ease.outCubic(clamp(this.actT / 0.8)) : 0;
    this.rig.root.position.y = this.lift;
    this.squash.target = p * 0.35 - (this.act === "leap" && this.winding ? 0.7 : 0);
    this.bone("body", mortar ? -0.55 * p : Math.sin(this.w.time * 2 + this.phase) * 0.03, 0, 0, dt, 12);
    const t = this.rig.get("throat");
    t.scale.setScalar(1 + p * 1.1 + Math.max(0, Math.sin(this.w.time * 3 + this.phase)) * 0.15);
    for (const s of [1, -1]) this.bone(`leg${s}`, this.lift > 0.1 ? 1 : 0, 0, 0, dt, 20);
  }
}
