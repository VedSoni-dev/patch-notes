// Biting crate. Sleeps disguised as an ordinary crate, then hops, then leaps with its lid open.
import { clamp, damp, ease, lerp, turn } from "../core/math.ts";
import type { World } from "../core/world.ts";
import { Tile } from "../gfx/atlas.ts";
import { CRATE_WOOD } from "../rooms/props.ts";
import { Enemy } from "./enemy.ts";
import { telegraphCircle } from "../rules/telegraph.ts";

export class Crate extends Enemy {
  private hopX = 0;
  private hopZ = 0;
  private fromX = 0;
  private fromZ = 0;
  private toX = 0;
  private toZ = 0;
  private bite = 1.2 + Math.random();
  private lift = 0;
  private lid = 0;
  constructor(w: World, x: number, z: number, asleep = false) {
    super(w, x, z);
    this.setHp(30);
    this.r = 0.46;
    this.mass = 0.85;
    this.height = 1.05;
    this.worth = 4;
    const wood = CRATE_WOOD.body;
    const dark = CRATE_WOOD.dark;
    const g = this.rig;
    const corner = (h: number, y: number) => [1, -1].flatMap((a) => [1, -1].map((b) => [a * 0.38, y, b * 0.38, 0.13, h, 0.13, dark, Tile.bark] as const));
    const teeth = (y: number, n: number, off: number) => Array.from({ length: n }, (_, i) => [-0.27 + off + i * 0.18, y, 0.35, 0.09, 0.14, 0.08, 0xf1e8d2] as const);
    g.bone("box", "root", 0, 0, 0, [
      [0, 0.24, 0, 0.8, 0.48, 0.8, wood, Tile.plank],
      [0, 0.06, 0, 0.88, 0.12, 0.88, CRATE_WOOD.band, Tile.plank],
      ...corner(0.5, 0.26),
    ]);
    g.bone("mouth", "box", 0, 0.5, 0, [[0, 0, 0, 0.66, 0.03, 0.66, 0x5a0f1c, Tile.cloth, 0.25], ...teeth(0.06, 4, 0)]);
    g.bone("tongue", "box", 0, 0.5, 0, [[0, 0.03, 0.2, 0.24, 0.07, 0.6, 0xd8415a, Tile.cloth, 0.15]]);
    g.bone("lid", "box", 0, 0.5, -0.4, [
      [0, 0.15, 0.4, 0.8, 0.3, 0.8, wood, Tile.plank],
      [0, 0.29, 0.4, 0.88, 0.12, 0.88, CRATE_WOOD.band, Tile.plank],
      [0, 0.36, 0.4, 0.62, 0.03, 0.62, 0xa87444, Tile.plank],
      ...corner(0.32, 0.16).map((b) => [b[0], b[1], b[2] + 0.4, b[3], b[4], b[5], b[6], b[7]] as const),
    ]);
    g.bone("fangs", "lid", 0, 0, 0.4, [...teeth(-0.06, 3, 0.09), [0.2, 0.12, 0.42, 0.12, 0.1, 0.03, 0xffd23c, 0, 2], [-0.2, 0.12, 0.42, 0.12, 0.1, 0.03, 0xffd23c, 0, 2]]);
    if (asleep) {
      this.state = "asleep";
      this.risen = 1;
      this.yaw = 0;
      this.mass = 50;
    } else this.enter("sit");
  }
  get hidden() {
    return this.state === "asleep";
  }
  wake() {
    if (this.state !== "asleep") return;
    this.mass = 0.85;
    this.enter("sit");
    this.squash.v += 12;
    this.w.sound("bite", this.x, 1, 1.3);
    this.w.parts.burst(this.x, 0.8, this.z, { color: [0x8a5a34, 0xffd23c], count: 14, speed: 3, up: 5, size: 0.12 });
  }
  protected onHurt() {
    this.wake();
    if (this.stun > 0 && this.state !== "leap") this.enter("sit");
  }
  protected think(dt: number, d: number, dx: number, dz: number) {
    const { w } = this;
    this.bite -= dt;
    const brake = (r: number) => {
      this.vx = damp(this.vx, 0, r, dt);
      this.vz = damp(this.vz, 0, r, dt);
    };
    if (this.state === "asleep") {
      brake(20);
      if (d < 2.7) this.wake();
    } else if (this.state === "hop") {
      this.vx = this.hopX * 4.6;
      this.vz = this.hopZ * 4.6;
      if (this.t > 0.42) {
        this.enter("sit");
        this.squash.v -= 7;
        w.parts.burst(this.x, 0.05, this.z, { color: 0x8f8886, count: 4, speed: 1.6, up: 1.5, size: 0.1, life: 0.4 });
        w.sound("hop", this.x, 0.35);
      }
    } else if (this.state === "wind") {
      this.winding = true;
      brake(12);
      this.yaw = turn(this.yaw, Math.atan2(dx, dz), 12, dt);
      if (this.t > 0.48) {
        const reach = Math.min(d + 0.2, 3.9);
        this.fromX = this.x;
        this.fromZ = this.z;
        this.toX = this.x + dx * reach;
        this.toZ = this.z + dz * reach;
        this.enter("leap");
        this.squash.v += 9;
        w.sound("lob", this.x, 0.8, 1.3);
      }
    } else if (this.state === "leap") {
      const p = 0.44;
      this.vx = (this.toX - this.fromX) / p;
      this.vz = (this.toZ - this.fromZ) / p;
      if (this.t > p) {
        this.vx *= 0.15;
        this.vz *= 0.15;
        this.enter("chomp");
        this.squash.v -= 11;
        w.sound("bite", this.x);
        w.room.trample(this, 0.7, this.vx, this.vz);
        w.stage.shake(0.14);
        w.parts.burst(this.x, 0.1, this.z, { color: [0x8f8886, 0x746e70], count: 9, speed: 3, up: 3, size: 0.13, life: 0.5 });
        if (Math.hypot(w.hero.x - this.x, w.hero.z - this.z) < 1.15) w.hero.hurt(this.power(14), this.x, this.z);
      }
    } else if (this.state === "chomp") {
      brake(9);
      if (this.t > 0.6) {
        this.enter("sit");
        this.bite = 1.1 + Math.random() * 1.2;
      }
    } else {
      brake(12);
      this.yaw = turn(this.yaw, Math.atan2(dx, dz), 10, dt);
      if (d < 3.6 && this.bite <= 0) {
        this.enter("wind");
        w.sound("windup", this.x, 0.5, 1.9);
      } else if (this.t > 0.2) {
        const s = w.room.steer(this.x, this.z);
        const away = d < 1.6 ? -0.8 : 1;
        this.hopX = s.x * away;
        this.hopZ = s.z * away;
        this.yaw = Math.atan2(s.x, s.z);
        this.enter("hop");
        this.squash.v += 5;
      }
    }
  }
  protected pose(dt: number) {
    let lift = 0;
    let open = 0.08 + Math.max(0, Math.sin(this.w.time * 5 + this.phase)) * 0.12;
    let lean = 0;
    if (this.state === "asleep") open = 0;
    else if (this.state === "hop") {
      const p = clamp(this.t / 0.42);
      lift = Math.sin(p * Math.PI) * 0.55;
      lean = lerp(-0.25, 0.25, p);
      open = 0.35 * Math.sin(p * Math.PI);
    } else if (this.state === "wind") {
      const p = ease.outCubic(clamp(this.t / 0.42));
      this.squash.target = -0.7 * p;
      lean = -0.22 * p;
      open = 0.35 * p + Math.sin(this.w.time * 50) * 0.05;
      telegraphCircle(this.w, this.x + Math.sin(this.yaw) * 2.4, this.z + Math.cos(this.yaw) * 2.4, 1.0, clamp(this.t / 0.48));
    } else if (this.state === "leap") {
      const p = clamp(this.t / 0.44);
      lift = Math.sin(p * Math.PI) * 1.25;
      lean = lerp(-0.5, 0.55, p);
      open = 1.35 * ease.outCubic(clamp(p * 1.8));
    } else if (this.state === "chomp") open = this.t < 0.08 ? 0 : 0.2 * ease.outBounce(clamp((this.t - 0.08) / 0.3));
    if (this.state !== "wind") this.squash.target = 0;
    this.lift = damp(this.lift, lift, 40, dt);
    this.lid = damp(this.lid, open, this.state === "chomp" ? 60 : 24, dt);
    this.rig.root.position.y = this.lift;
    this.rig.get("box").rotation.x = lean;
    this.rig.get("lid").rotation.x = -this.lid;
    const t = this.rig.get("tongue");
    t.visible = this.lid > 0.15;
    t.rotation.x = -this.lid * 0.4 + Math.sin(this.w.time * 12) * 0.1;
    for (const n of ["mouth", "fangs"]) this.rig.get(n).visible = this.state !== "asleep";
  }
}
