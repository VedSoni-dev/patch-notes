// Lantern ghoul. Long slow arms up close, lobbed embers from further away.
import { clamp, damp, ease, lerp, turn } from "../core/math.ts";
import type { World } from "../core/world.ts";
import { Tile } from "../gfx/atlas.ts";
import { Enemy } from "./enemy.ts";

const REACH = 2.15;

export class Ghoul extends Enemy {
  private lob = 1.5 + Math.random() * 2;
  private walk = Math.random() * 6;
  private struck = false;
  private strafe = Math.random() < 0.5 ? 1 : -1;
  private swing = new (class { x = 0; v = 0 })();
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.setHp(40);
    this.r = 0.42;
    this.height = 2.05;
    this.worth = 3;
    const g = this.rig;
    const rag = 0x55604a;
    const skin = 0xa7ad8c;
    g.bone("hips", "root", 0, 0.78, 0, [[0, 0, 0, 0.36, 0.18, 0.26, 0x454e3e, Tile.cloth]]);
    g.bone("torso", "hips", 0, 0.05, 0, [
      [0, 0.28, 0, 0.42, 0.5, 0.28, rag, Tile.cloth],
      [0, 0.5, 0, 0.58, 0.16, 0.3, 0x626e55, Tile.cloth],
      [0.12, 0.02, 0.12, 0.14, 0.3, 0.05, 0x626e55, Tile.cloth],
      [-0.13, -0.02, 0.12, 0.12, 0.36, 0.05, rag, Tile.cloth],
      [0, 0, -0.14, 0.26, 0.4, 0.05, 0x626e55, Tile.cloth],
    ]);
    const iron = 0x4d4353;
    const posts = [1, -1].flatMap((a) => [1, -1].map((b) => [a * 0.21, -0.32, b * 0.21, 0.07, 0.4, 0.07, iron, Tile.metal] as const));
    g.bone("chain", "torso", 0, 0.98, 0.1, [[0, 0, 0, 0.12, 0.1, 0.12, iron, Tile.metal]]);
    g.bone("lantern", "chain", 0, 0, 0, [
      [0, -0.08, 0, 0.34, 0.08, 0.34, iron, Tile.metal],
      [0, -0.13, 0, 0.46, 0.07, 0.46, iron, Tile.metal],
      [0, -0.52, 0, 0.5, 0.08, 0.5, iron, Tile.metal],
      [0, -0.32, 0, 0.42, 0.34, 0.42, 0xff8420, Tile.gem, 1.3],
      [0.09, -0.27, 0.215, 0.07, 0.1, 0.02, 0x3a1505],
      [-0.09, -0.27, 0.215, 0.07, 0.1, 0.02, 0x3a1505],
      [0, -0.41, 0.215, 0.18, 0.05, 0.02, 0x3a1505],
      ...posts,
    ]);
    for (const s of [1, -1]) {
      const n = s > 0 ? "L" : "R";
      g.bone(`arm${n}`, "torso", 0.35 * s, 0.5, 0, [[0, -0.24, 0, 0.14, 0.5, 0.15, skin, Tile.rough]]);
      g.bone(`fore${n}`, `arm${n}`, 0, -0.48, 0, [
        [0, -0.24, 0, 0.13, 0.5, 0.14, skin, Tile.rough],
        [0, -0.54, 0, 0.24, 0.16, 0.2, 0x959b7c, Tile.rough],
        [0.08, -0.7, 0.02, 0.05, 0.2, 0.06, 0xd8d3b8],
        [0, -0.72, 0.02, 0.05, 0.22, 0.06, 0xd8d3b8],
        [-0.08, -0.7, 0.02, 0.05, 0.2, 0.06, 0xd8d3b8],
      ]);
      g.bone(`leg${n}`, "root", 0.12 * s, 0.76, 0, [
        [0, -0.34, 0, 0.13, 0.68, 0.14, 0x3f4538, Tile.cloth],
        [0, -0.7, 0.07, 0.17, 0.12, 0.3, 0x35302f, Tile.rough],
      ]);
    }
  }
  protected onHurt() {
    // A solid hit interrupts the wind-up.
    if ((this.state === "wind" || this.state === "aim") && this.stun > 0.3) this.enter("walk");
  }
  protected think(dt: number, d: number, dx: number, dz: number) {
    const { w } = this;
    this.lob -= dt;
    const face = Math.atan2(dx, dz);
    const brake = () => {
      this.vx = damp(this.vx, 0, 9, dt);
      this.vz = damp(this.vz, 0, 9, dt);
    };
    if (this.state === "wind") {
      this.winding = true;
      brake();
      if (this.t < 0.38) this.yaw = turn(this.yaw, face, 9, dt);
      if (this.t > 0.55) {
        this.enter("swipe");
        this.struck = false;
        this.vx = Math.sin(this.yaw) * 6;
        this.vz = Math.cos(this.yaw) * 6;
        w.sound("swing", this.x, 0.7, 0.65);
        w.arcs.slash({ x: this.x, y: 0.95, z: this.z, yaw: this.yaw, from: -1.5, to: 1.5, inner: 0.8, outer: REACH, color: 0xff6b3a, power: 1.3, life: 0.3 });
      }
    } else if (this.state === "swipe") {
      brake();
      if (!this.struck && this.t < 0.16 && d < REACH + 0.25 && Math.cos(face - this.yaw) > 0.1) {
        this.struck = true;
        w.hero.hurt(this.power(13), this.x, this.z);
      }
      if (this.t > 0.7) this.enter("walk");
    } else if (this.state === "aim") {
      this.winding = true;
      brake();
      this.yaw = turn(this.yaw, face, 9, dt);
      if (this.t > 0.6) {
        this.enter("thrown");
        this.lob = 3.2 + Math.random() * 1.8;
        w.shots.ember(this.x + dx * 0.5, this.y + 1.7, this.z + dz * 0.5, w.hero.x + w.hero.vx * 0.35, w.hero.z + w.hero.vz * 0.35, this.power(12));
        w.sound("lob", this.x);
      }
    } else if (this.state === "thrown") {
      brake();
      if (this.t > 0.4) this.enter("walk");
    } else {
      const s = w.room.steer(this.x, this.z);
      this.yaw = turn(this.yaw, d < 6 ? face : Math.atan2(s.x, s.z), 7, dt);
      const hang = d > 3.4 && d < 6 ? 0.55 : 1;
      const side = d < 6 ? this.strafe * 0.5 : 0;
      this.vx = damp(this.vx, (s.x * hang - s.z * side) * 2.5, 6, dt);
      this.vz = damp(this.vz, (s.z * hang + s.x * side) * 2.5, 6, dt);
      if (d < REACH - 0.25) this.enter("wind"), w.sound("windup", this.x, 0.6, 1.2);
      else if (d > 4 && d < 10 && this.lob <= 0 && w.room.clear(this.x, this.z, w.hero.x, w.hero.z)) this.enter("aim"), w.sound("windup", this.x, 0.6, 1.5);
    }
  }
  protected pose(dt: number) {
    const g = this.rig;
    const speed = Math.hypot(this.vx, this.vz);
    this.walk += dt * (1.5 + speed * 2.3);
    const s = Math.sin(this.walk);
    const k = clamp(speed / 2.5);
    const at = (n: string) => g.get(n).rotation;
    const go = (n: string, x: number, y: number, z: number, rate = 14) => {
      const r = at(n);
      const e = 1 - Math.exp(-rate * dt);
      r.x += (x - r.x) * e;
      r.y += (y - r.y) * e;
      r.z += (z - r.z) * e;
    };
    // The head is a lantern on a hook, so it swings behind everything the body does.
    const l = this.swing;
    l.v += (-l.x * 60 - l.v * 3.2 + s * 9 * k) * dt;
    l.x += l.v * dt;
    const drag = this.state === "swipe" && this.t < 0.1 ? 1 : 0;
    l.v += drag * dt * 60;
    at("lantern").set(l.x * 0.7, 0, l.x * 0.5);
    g.get("hips").position.y = 0.78 + Math.abs(s) * 0.06 * k;
    if (this.state === "wind") {
      const p = ease.outCubic(clamp(this.t / 0.5));
      go("torso", -0.25 * p, -0.75 * p, 0, 18);
      go("armR", lerp(-0.4, -1.5, p), -1.7 * p, -0.4, 18);
      go("foreR", -0.5, 0, 0, 18);
      go("armL", -0.7, 0.2, 0.3);
    } else if (this.state === "swipe") {
      const p = ease.outQuint(clamp(this.t / 0.2));
      const back = ease.inOut(clamp((this.t - 0.35) / 0.35));
      go("torso", 0.45 * (1 - back), lerp(-0.75, 0.9, p) * (1 - back), 0, 40);
      go("armR", -1.5 + back * 1.1, lerp(-1.7, 1.3, p) * (1 - back), 0, 40);
      go("foreR", -0.1, 0, 0, 40);
      go("armL", 0.4, 0, 0.5);
    } else if (this.state === "aim") {
      const p = ease.outCubic(clamp(this.t / 0.55));
      go("torso", -0.42 * p, 0, 0);
      go("armR", -2.7 * p, 0, -0.25);
      go("armL", -2.7 * p, 0, 0.25);
      go("foreR", -0.6, 0, 0);
      go("foreL", -0.6, 0, 0);
    } else if (this.state === "thrown") {
      go("torso", 0.5, 0, 0, 30);
      go("armR", -0.7, 0, 0, 30);
      go("armL", -0.7, 0, 0, 30);
    } else {
      go("torso", 0.2 + Math.sin(this.w.time * 2 + this.phase) * 0.04, s * 0.12 * k, 0);
      go("armR", -0.5 + s * 0.3 * k, 0, -0.12);
      go("armL", -0.5 - s * 0.3 * k, 0, 0.12);
      go("foreR", -0.55 + Math.sin(this.w.time * 3 + this.phase) * 0.1, 0, 0);
      go("foreL", -0.55 + Math.cos(this.w.time * 3 + this.phase) * 0.1, 0, 0);
    }
    go("legR", -s * 0.6 * k, 0, 0, 30);
    go("legL", s * 0.6 * k, 0, 0, 30);
  }
}
