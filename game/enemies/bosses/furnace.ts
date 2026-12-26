// Old Boiler. A furnace that got up and walked. Hits like a truck, then has to vent.
import { clamp, ease, turn } from "../../core/math.ts";
import type { World } from "../../core/world.ts";
import { Tile } from "../../gfx/atlas.ts";
import type { Script } from "../scripted.ts";
import { Boss } from "./boss.ts";

export class Furnace extends Boss {
  readonly title = "Old Boiler";
  protected readonly hello = "Heating's back on.";
  private vent = 0;
  private aim = 0;
  protected readonly moves = { flood: () => this.flood(), cannon: () => this.cannon(), eruption: () => this.eruption() };
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.toughen(1700);
    this.r = 1.2;
    this.height = 3.1;
    const g = this.rig;
    const iron = 0x5a5260;
    g.bone("body", "root", 0, 0.95, 0, [
      [0, 0.7, 0, 1.8, 1.6, 1.5, iron, Tile.metal], [0, 0.7, 0, 1.94, 0.16, 1.64, 0xb9793c, Tile.metal], [0, 1.4, 0, 1.94, 0.16, 1.64, 0xb9793c, Tile.metal], [0, 0.02, 0, 1.94, 0.16, 1.64, 0xb9793c, Tile.metal],
      [0.5, 1.9, -0.3, 0.42, 0.9, 0.42, 0x453e4a, Tile.metal], [0.5, 2.36, -0.3, 0.54, 0.14, 0.54, 0xb9793c, Tile.metal], [-0.5, 1.72, -0.2, 0.34, 0.5, 0.34, 0x453e4a, Tile.metal],
      [0.34, 1.15, 0.77, 0.26, 0.2, 0.04, 0xffc23c, 0, 1.7], [-0.34, 1.15, 0.77, 0.26, 0.2, 0.04, 0xffc23c, 0, 1.7],
    ]);
    g.bone("mouth", "body", 0, 0.46, 0.76, [[0, 0, 0, 1.0, 0.56, 0.06, 0x2a1410], [0, 0, 0.02, 0.84, 0.42, 0.04, 0xff5a14, Tile.lava, 1.4], ...[-0.28, 0, 0.28].map((q) => [q, 0, 0.06, 0.08, 0.6, 0.06, 0x453e4a, Tile.metal] as const)]);
    for (const s of [1, -1]) {
      g.bone(`leg${s}`, "root", 0.56 * s, 0.8, 0, [[0, -0.3, 0, 0.44, 0.7, 0.5, 0x453e4a, Tile.metal], [0, -0.68, 0.08, 0.6, 0.24, 0.76, iron, Tile.metal]]);
      g.bone(`arm${s}`, "body", 1.02 * s, 1.0, 0.1, [[0.16 * s, -0.1, 0, 0.36, 0.36, 0.36, 0xb9793c, Tile.metal], [0.2 * s, -0.5, 0.1, 0.34, 0.7, 0.36, 0x453e4a, Tile.metal], [0.2 * s, -0.94, 0.16, 0.56, 0.4, 0.56, iron, Tile.metal]]);
    }
  }
  protected override softness() {
    return this.vent > 0 ? 1.8 : 1;
  }
  protected roam(dt: number, d: number, dx: number, dz: number) {
    this.yaw = turn(this.yaw, Math.atan2(dx, dz), 2.6, dt);
    const s = this.w.room.steer(this.x, this.z);
    this.push(s.x, s.z, d > 3 ? 1.9 + this.heat * 0.4 : 0, dt);
  }
  private *cool(): Script {
    this.vent = 2.3;
    this.halt();
    this.w.sound("potion", this.x, 0.8, 0.4);
    this.w.say("Hold on. Pressure's dropping.", 2);
    yield 2.3;
  }
  /** A hose of fire that sweeps after you. Outrun it, don't outstare it. */
  private *flood(): Script {
    const { w } = this;
    this.winding = true;
    this.track = 4;
    this.halt();
    w.sound("windup", this.x, 1, 0.5);
    yield 0.9;
    this.winding = false;
    this.track = 1.15 + this.heat * 0.25;
    for (let k = 0; k < 46; k++) {
      const a = this.yaw + Math.sin(k * 0.9) * 0.2;
      w.bullets.fire(this.x + Math.sin(this.yaw) * 1.2, this.z + Math.cos(this.yaw) * 1.2, a, { speed: 9, damage: this.power(8), color: k % 2 ? 0xff7a1c : 0xffb23c, size: 0.42, life: 1.25, accel: -2.4 });
      if (k % 5 === 0) w.sound("burst", this.x, 0.25, 1.6);
      yield 0.06;
    }
    this.track = 0;
    yield* this.cool();
  }
  private *cannon(): Script {
    const { w } = this;
    for (let n = 0; n < 3 + this.heat; n++) {
      this.winding = true;
      this.track = 7;
      yield 0.42;
      this.winding = false;
      this.aim = 0.3;
      w.bullets.fan(this.x, this.z, this.toHero(), 5 + (n % 2), 1.05, { speed: 7, damage: this.power(10), color: 0xff7a1c, size: 0.38 });
      w.sound("burst", this.x, 0.7, 0.9);
      w.stage.shake(0.25);
      yield 0.26;
    }
  }
  /** Stamps, and the floor answers. The gaps are always walkable. */
  private *eruption(): Script {
    const { w } = this;
    this.winding = true;
    this.halt();
    w.sound("windup", this.x, 1, 0.4);
    yield 0.6;
    this.winding = false;
    w.stage.shake(0.8);
    w.sound("slam", this.x, 1.3, 0.6);
    this.strikeAt(this.x, this.z, 2.4, 18);
    for (let wave = 0; wave < 3 + this.heat; wave++) {
      const spots: [number, number][] = [[w.hero.x + w.hero.vx * 0.3, w.hero.z + w.hero.vz * 0.3]];
      for (let k = 0; k < 7; k++) spots.push([-10 + Math.random() * 20, -7 + Math.random() * 15]);
      const open = spots.filter(([x, z]) => !w.room.solid(x, z, 1));
      for (const [x, z] of open) this.warnCircle(x, z, 1.45, 0.85);
      yield 0.85;
      for (const [x, z] of open) {
        w.arcs.ring(x, z, 1.7, 0xff7a1c, 0.35, 1.8);
        w.parts.burst(x, 0.1, z, { color: [0xff7a1c, 0xffc23c, 0xb02c0c], count: 14, speed: 2.4, up: 9, size: 0.18, life: 0.8, glow: 1.4 });
        this.strikeAt(x, z, 1.45, 16);
      }
      w.stage.shake(0.4);
      w.sound("burst", undefined, 0.8, 0.8);
      yield 0.28;
    }
    yield* this.cool();
  }
  override update(dt: number) {
    this.vent -= dt;
    this.aim -= dt;
    super.update(dt);
    if (this.vent > 0 && Math.random() < dt * 40) this.w.parts.burst(this.x + 0.5, 2.8, this.z, { color: [0xe8e4f0, 0xc9c2d2], count: 2, speed: 1, up: 5, gravity: -2, size: 0.26, life: 0.9, spread: 0.5 });
  }
  protected pose(dt: number) {
    const { s, k } = this.walkCycle(dt, 1.5);
    const vent = this.vent > 0;
    const wind = this.winding;
    const p = wind ? ease.outCubic(clamp(this.actT / 0.8)) : 0;
    const t = this.w.time;
    this.rig.get("body").position.y = 0.95 + Math.abs(s) * 0.09 * k - (vent ? 0.35 : 0) + (wind ? Math.sin(t * 55) * 0.03 : 0);
    this.bone("body", vent ? 0.3 : wind ? -0.22 * p : this.act === "flood" ? 0.15 : 0.04, 0, s * 0.05 * k, dt, 9);
    this.rig.get("mouth").scale.set(1, 1 + p * 0.5 + (this.act === "flood" && !wind && !vent ? 0.5 : 0) + (this.aim > 0 ? 0.6 : 0), 1);
    for (const q of [1, -1]) {
      this.bone(`arm${q}`, this.act === "eruption" ? (wind ? -2.6 * p : 0.4) : vent ? 0.3 : -s * 0.3 * k * q - 0.2, 0, (vent ? 0.1 : 0.2) * q, dt, wind ? 8 : 24);
      this.bone(`leg${q}`, s * 0.5 * k * q, 0, 0, dt, 16);
    }
  }
}
