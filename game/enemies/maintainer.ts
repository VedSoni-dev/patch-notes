// The Maintainer. Boss, rival developer, owner of a crane. He reads his attacks out like release notes.
import { Matrix4 } from "three";
import { clamp, damp, ease, lerp, pick, turn } from "../core/math.ts";
import type { World } from "../core/world.ts";
import { Tile } from "../gfx/atlas.ts";
import { rgb } from "../gfx/batch.ts";
import { gear } from "./bosses/boss.ts";
import { telegraphCircle } from "../rules/telegraph.ts";
import { Beetle } from "./beetle.ts";
import { Crate } from "./crate.ts";
import { Enemy, type Hit } from "./enemy.ts";
import { Ghoul } from "./ghoul.ts";

const SAY = {
  hello: ["You again. I had just finished mopping.", "Oh good, the user is here.", "I've read your patches. All of them. I have notes."],
  patch: ["Known issue: the floor. Fixed.", "Shipping this straight to production.", "Rolling out spikes to 100% of users.", "You'll thank me for this one. You won't, but you'll say it."],
  call: ["Interns! Deal with this.", "I'm escalating this ticket.", "Let me add some people to this thread."],
  stuck: ["That's jammed. Don't touch it. DON'T TOUCH IT.", "It worked on my floor.", "Hold on. Hold on."],
  hurt: ["That was load-bearing!", "I'm logging that as a bug.", "Unprofessional."],
  dead: ["Fine. FINE. You maintain it, then."],
};

interface Key { x: number; z: number; dx: number; dz: number; t: number }
interface Wave { x: number; z: number; r: number; hit: boolean }

export class Maintainer extends Enemy {
  override boss = true;
  readonly title = "The Maintainer";
  private load = { x: 0, y: 4, z: 0, spin: 0 };
  private aimX = 0;
  private aimZ = 0;
  private rest = 2.2;
  private last = "";
  private keys: Key[] = [];
  private waves: Wave[] = [];
  private patched = 0;
  private left = 0; // volleys or slams left in this attack
  private fired = false;
  private step = 0;
  private quip = 4;
  private m = new Matrix4();

  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.r = 1.25;
    this.mass = 400;
    this.height = 4.6;
    this.worth = 60;
    this.hp = this.maxHp = Math.round((2600 + Math.min(20, w.io.patches.length) * 50) * (1 + w.threat * 0.18) * gear(w) * (1 + (w.heroes.length - 1) * 0.6));
    this.enter("arrive");
    this.build();
    this.load.x = x;
    this.load.z = z + 1;
  }
  /** How angry he is: 0, 1 or 2. */
  private get heat() {
    const f = this.hp / this.maxHp;
    return f > 0.66 ? 0 : f > 0.33 ? 1 : 2;
  }
  protected override softness() {
    return this.state === "stuck" ? 1.6 : 1;
  }
  protected override onHurt() {
    if (this.quip <= 0 && Math.random() < 0.1) (this.quip = 14), this.w.say(pick(Math.random, SAY.hurt), 2.4);
  }
  override makeElite() {}

  protected override die(hit: Hit) {
    const { w } = this;
    w.say(SAY.dead[0]!, 7);
    super.die({ ...hit, knock: 14 });
    w.hitstop(0.45);
    w.stage.shake(1);
    w.stage.zoom(1);
    w.sound("bossdown", this.x);
    for (let k = 0; k < 4; k++) w.arcs.ring(this.x, this.z, 4 + k * 2.4, k % 2 ? 0xff6b52 : 0xe6f22e, 0.6 + k * 0.25, 2);
    w.parts.burst(this.x, 2, this.z, { color: [0xff6b52, 0xffc52e, 0x8a2433, 0xeee4d2], count: 160, speed: 8, up: 11, size: 0.24, life: 2.4, glow: 0.8, spread: 2.5 });
  }

  protected think(dt: number, d: number, dx: number, dz: number) {
    const { w } = this;
    this.rest -= dt;
    this.quip -= dt;
    this.fly(dt);
    const face = Math.atan2(dx, dz);
    const stop = (r = 7) => {
      this.vx = damp(this.vx, 0, r, dt);
      this.vz = damp(this.vz, 0, r, dt);
    };
    switch (this.state) {
      case "arrive":
        stop();
        if (this.t > 0.4 && !this.fired) (this.fired = true), w.say(pick(Math.random, SAY.hello), 3.4);
        if (this.t > 2.4) this.enter("walk");
        return;
      case "raise": {
        // The block goes up, then hangs over where you are until the last moment.
        this.winding = true;
        stop();
        this.yaw = turn(this.yaw, face, 6, dt);
        const lock = this.slamTime() * 0.72;
        if (this.t < lock) {
          this.aimX = damp(this.aimX, w.hero.x, 9, dt);
          this.aimZ = damp(this.aimZ, w.hero.z, 9, dt);
        }
        if (this.t > this.slamTime()) this.enter("drop");
        return;
      }
      case "drop":
        stop();
        if (this.t > 0.13) this.land();
        return;
      case "stuck":
        stop();
        if (this.t > 1.9) this.calm(0.5);
        return;
      case "keys":
        this.winding = true;
        stop();
        if (this.t < 0.5) this.yaw = turn(this.yaw, face, 9, dt);
        if (this.t > 0.62 && !this.fired) {
          this.fired = true;
          const n = 5 + this.heat * 2;
          const spread = 0.24;
          for (let k = 0; k < n; k++) {
            const a = this.yaw + (k - (n - 1) / 2) * spread + (this.left % 2 ? spread / 2 : 0);
            this.keys.push({ x: this.x + Math.sin(a) * 1.4, z: this.z + Math.cos(a) * 1.4, dx: Math.sin(a), dz: Math.cos(a), t: 0 });
          }
          w.sound("keys", this.x);
          w.stage.shake(0.12);
        }
        if (this.t > 0.95) {
          this.fired = false;
          if (--this.left > 0) this.t = 0.2;
          else this.calm();
        }
        return;
      case "sweep":
        this.winding = this.t < 0.85;
        stop();
        if (this.t > 0.85 && !this.fired) {
          this.fired = true;
          this.waves.push({ x: this.x, z: this.z, r: 1.2, hit: false });
          w.sound("slam", this.x, 1.1, 0.8);
          w.stage.shake(0.5);
          w.parts.burst(this.x, 0.1, this.z, { color: [0x857f7e, 0xff6b52], count: 40, speed: 7, up: 4, size: 0.2, tile: Tile.rough });
        }
        if (this.t > 1.35) {
          this.fired = false;
          if (--this.left > 0) this.t = 0.35;
          else this.calm();
        }
        return;
      case "patch":
        stop();
        this.winding = this.t < 1.2;
        if (this.t > 1.2 && !this.fired) {
          this.fired = true;
          this.load.x = this.aimX;
          this.load.z = this.aimZ;
          this.load.y = 0.6;
          w.room.spike(this.aimX, this.aimZ, 3 + (this.heat ? 1 : 0));
          w.arcs.ring(this.aimX, this.aimZ, 3.6, 0xff6b52, 0.7, 2.2);
          w.stage.flash(this.aimX, 1, this.aimZ, 0xff6b52, 40, 0.4);
          w.stage.shake(0.6);
          w.sound("slam", this.aimX, 1.1, 0.7);
          w.sound("equip", this.aimX, 0.7, 0.6);
          w.parts.burst(this.aimX, 0.2, this.aimZ, { color: [0xff6b52, 0x4a2a34], count: 40, speed: 5, up: 7, size: 0.18, glow: 0.8 });
        }
        if (this.t > 2) this.calm();
        return;
      case "call":
        stop();
        if (this.t > 0.9 && !this.fired) {
          this.fired = true;
          const kinds = [Ghoul, Crate, Beetle];
          for (let k = 0; k < 2 + this.heat; k++) {
            const s = w.room.randomSpot(4);
            const e = new kinds[(k + this.patched) % 3]!(w, s.x, s.z);
            w.enemies.push(e);
            w.arcs.ring(s.x, s.z, 1.3, 0xff6b52, 0.5, 1.4);
          }
          w.sound("spawn", this.x);
        }
        if (this.t > 1.5) this.calm();
        return;
      default: {
        this.yaw = turn(this.yaw, face, 4, dt);
        const s = w.room.steer(this.x, this.z);
        const pace = d > 3 ? 2.1 + this.heat * 0.5 : 0;
        this.vx = damp(this.vx, s.x * pace, 4, dt);
        this.vz = damp(this.vz, s.z * pace, 4, dt);
        if (this.rest <= 0) this.choose(d);
      }
    }
  }
  private slamTime() {
    return 1.15 - this.heat * 0.17;
  }
  private calm(extra = 0) {
    this.enter("walk");
    this.fired = false;
    this.rest = (1.25 - this.heat * 0.3 + Math.random() * 0.4) * (1 - Math.min(0.6, this.w.threat * 0.06)) + extra;
  }
  private choose(d: number) {
    const { w } = this;
    const f = this.hp / this.maxHp;
    const begin = (s: string, times = 1) => {
      this.last = s;
      this.left = times;
      this.fired = false;
      this.enter(s);
      this.aimX = w.hero.x;
      this.aimZ = w.hero.z;
      w.sound("windup", this.x, 1, 0.6);
    };
    // Three times a fight he patches the floor, then calls for help.
    if (this.patched < 6 && f < [0.82, 0.7, 0.55, 0.45, 0.3, 0.2][this.patched]!) {
      const floor = this.patched++ % 2 === 0;
      w.say(pick(Math.random, floor ? SAY.patch : SAY.call));
      return begin(floor ? "patch" : "call");
    }
    const options = ["raise", "keys", "sweep"].filter((s) => s !== this.last);
    if (d < 3.4 && this.last !== "sweep") return begin("sweep", this.heat > 1 ? 2 : 1);
    const s = pick(Math.random, options);
    begin(s, s === "keys" ? 1 + this.heat : s === "raise" ? 1 + (this.heat > 1 ? 1 : 0) : 1 + (this.heat > 0 ? 1 : 0));
  }
  /** The block hits the floor. */
  private land() {
    const { w } = this;
    const x = this.aimX;
    const z = this.aimZ;
    w.arcs.ring(x, z, 3.2, 0xff6b52, 0.5, 2.2);
    w.stage.shake(0.75);
    w.stage.flash(x, 1, z, 0xff8a5a, 34, 0.25);
    w.sound("slam", x, 1.3, 0.62);
    w.parts.burst(x, 0.1, z, { color: [0x857f7e, 0x6d6570, 0xff6b52], count: 44, speed: 6, up: 7, size: 0.24, tile: Tile.rough });
    if (Math.hypot(w.hero.x - x, w.hero.z - z) < 1.95) w.hero.hurt(26, x, z);
    for (const e of [...w.enemies]) if (e !== this && Math.hypot(e.x - x, e.z - z) < 2) e.damage(40, { dx: 0, dz: 0, knock: 0 });
    if (--this.left > 0) {
      this.enter("raise");
      this.t = 0.3;
    } else {
      this.enter("stuck");
      if (this.quip <= 0) (this.quip = 12), w.say(pick(Math.random, SAY.stuck), 2.2);
    }
  }

  /** Keys in flight and shockwaves on the floor. */
  private fly(dt: number) {
    const { w } = this;
    const h = w.hero;
    this.keys = this.keys.filter((k) => {
      k.t += dt;
      k.x += k.dx * 8.6 * dt;
      k.z += k.dz * 8.6 * dt;
      if (Math.hypot(h.x - k.x, h.z - k.z) < 0.55 && h.hurt(11, k.x - k.dx, k.z - k.dz)) return false;
      if (w.room.solid(k.x, k.z, 0.6)) {
        w.parts.burst(k.x, 0.8, k.z, { color: 0xc9b06a, count: 4, speed: 2, up: 2, size: 0.08, life: 0.3 });
        return false;
      }
      return k.t < 3.4;
    });
    this.waves = this.waves.filter((v) => {
      v.r += 7.4 * dt;
      const d = Math.hypot(h.x - v.x, h.z - v.z);
      if (!v.hit && Math.abs(d - v.r) < 0.42 && h.hurt(17, v.x, v.z)) v.hit = true;
      return v.r < 15;
    });
  }

  // ---- looks ----

  private build() {
    const g = this.rig;
    const coat = 0x8a2433;
    const dark = 0x611827;
    const bone = 0xe9dfca;
    const slabs = Array.from({ length: 8 }, (_, k) => {
      const a = (k / 8) * Math.PI * 2;
      return [Math.sin(a) * 0.72, -0.75, Math.cos(a) * 0.62, 0.56, 1.7, 0.42, k % 2 ? coat : dark, Tile.cloth] as const;
    });
    g.bone("hips", "root", 0, 1.75, 0, [
      [0, -0.2, 0, 1.25, 0.9, 1.0, dark, Tile.cloth], ...slabs,
      [0, 0.28, 0, 1.42, 0.24, 1.2, 0x4a3324, Tile.plank], [0, 0.28, 0.62, 0.34, 0.3, 0.08, 0xe0a848, Tile.metal, 0.2],
    ]);
    g.bone("ring", "hips", -0.5, 0.15, 0.68, [
      [0, -0.16, 0, 0.4, 0.4, 0.06, 0xb9a15c, Tile.metal],
      ...[-0.2, -0.07, 0.07, 0.2].flatMap((x, k) => [[x, -0.55 - (k % 2) * 0.12, 0.04, 0.08, 0.5, 0.06, 0xc9b06a, Tile.metal], [x + 0.05, -0.74 - (k % 2) * 0.12, 0.04, 0.14, 0.08, 0.05, 0xc9b06a, Tile.metal]] as const),
    ]);
    g.bone("torso", "hips", 0, 0.35, 0, [
      [0, 0.6, 0, 1.35, 1.2, 0.86, coat, Tile.cloth], [0, 0.6, 0.44, 0.42, 1.16, 0.05, bone, Tile.cloth],
      [0.3, 0.62, 0.45, 0.24, 1.18, 0.07, dark, Tile.cloth], [-0.3, 0.62, 0.45, 0.24, 1.18, 0.07, dark, Tile.cloth],
      [0, 1.2, 0, 1.7, 0.3, 1.0, dark, Tile.cloth], [0.62, 1.34, 0, 0.6, 0.18, 0.9, 0xe0a848, Tile.metal], [-0.62, 1.34, 0, 0.6, 0.18, 0.9, 0xe0a848, Tile.metal],
      [0, 0.95, 0.48, 0.1, 0.1, 0.04, 0xe0a848, Tile.metal], [0, 0.65, 0.48, 0.1, 0.1, 0.04, 0xe0a848, Tile.metal], [0, 0.35, 0.48, 0.1, 0.1, 0.04, 0xe0a848, Tile.metal],
    ]);
    g.bone("head", "torso", 0, 1.42, 0.06, [
      [0, 0.32, 0, 0.56, 0.6, 0.52, bone, Tile.skin], [0, 0.66, -0.02, 0.6, 0.1, 0.58, 0x9a8f80, Tile.cloth], [0, 0.4, -0.26, 0.6, 0.44, 0.08, 0x9a8f80, Tile.cloth],
      [0.14, 0.36, 0.28, 0.2, 0.18, 0.03, 0xe0a848, Tile.metal], [-0.14, 0.36, 0.28, 0.2, 0.18, 0.03, 0xe0a848, Tile.metal], [0, 0.38, 0.28, 0.1, 0.04, 0.03, 0xe0a848, Tile.metal],
      [0.14, 0.36, 0.297, 0.13, 0.11, 0.02, 0xff8a6a, 0, 1.1], [-0.14, 0.36, 0.297, 0.13, 0.11, 0.02, 0xff8a6a, 0, 1.1],
      [0.03, 0.14, 0.27, 0.24, 0.04, 0.02, 0x4a2a24], [0.15, 0.17, 0.27, 0.05, 0.05, 0.02, 0x4a2a24],
      [0.14, 0.51, 0.275, 0.2, 0.05, 0.03, 0x9a8f80], [-0.14, 0.49, 0.275, 0.2, 0.05, 0.03, 0x9a8f80],
    ]);
    g.bone("armL", "torso", 0.9, 1.15, 0, [[0, -0.4, 0, 0.42, 0.95, 0.44, coat, Tile.cloth], [0, -0.86, 0, 0.48, 0.16, 0.5, 0xe0a848, Tile.metal]]);
    g.bone("foreL", "armL", 0, -0.92, 0, [[0, -0.32, 0, 0.34, 0.6, 0.36, dark, Tile.cloth], [0, -0.72, 0, 0.3, 0.26, 0.3, bone, Tile.skin]]);
    // The other arm is a crane.
    g.bone("crane", "torso", -0.95, 1.25, 0, [
      [0, 0, 0, 0.62, 0.62, 0.62, 0x6d6673, Tile.metal], [0, 0, 0.36, 0.3, 0.3, 0.16, 0xe0a848, Tile.metal],
      [0, 0.75, 0, 0.36, 1.6, 0.36, 0x9a6438, Tile.plank], [0.2, 0.75, 0, 0.07, 1.6, 0.2, 0x56525f, Tile.metal], [-0.2, 0.75, 0, 0.07, 1.6, 0.2, 0x56525f, Tile.metal],
    ]);
    g.bone("boom", "crane", 0, 1.55, 0, [
      [0, 0, 0, 0.46, 0.46, 0.46, 0x6d6673, Tile.metal], [0, 0, 0.95, 0.32, 0.32, 1.7, 0x9a6438, Tile.plank], [0, 0.2, 0.95, 0.1, 0.1, 1.6, 0x56525f, Tile.metal], [0, 0, 1.82, 0.4, 0.44, 0.24, 0x6d6673, Tile.metal],
    ]);
    g.bone("tip", "boom", 0, -0.2, 1.82);
  }

  protected pose(dt: number) {
    const g = this.rig;
    const { w } = this;
    const speed = Math.hypot(this.vx, this.vz);
    this.step += dt * (1.2 + speed * 1.7);
    const s = Math.sin(this.step);
    const k = clamp(speed / 2);
    const go = (n: string, x: number, y: number, z: number, rate = 8) => {
      const r = g.get(n).rotation;
      const e = 1 - Math.exp(-rate * dt);
      r.x += (x - r.x) * e;
      r.y += (y - r.y) * e;
      r.z += (z - r.z) * e;
    };
    const breathe = Math.sin(w.time * 1.7) * 0.03;
    g.get("hips").position.y = 1.75 + Math.abs(s) * 0.12 * k;
    go("hips", 0, 0, s * 0.05 * k);
    go("ring", s * 0.25 * k + breathe * 2, 0, s * 0.3 * k + Math.sin(w.time * 2.3) * 0.08, 14);
    const st = this.state;
    if (st === "raise") {
      const p = ease.outCubic(clamp(this.t / 0.6));
      go("torso", -0.22 * p, 0.12, 0), go("crane", -0.35, 0, 0.1), go("boom", -0.75 * p, 0, 0), go("armL", -0.5, 0, 0.4), go("foreL", -0.8, 0, 0), go("head", 0.25, 0, 0);
    } else if (st === "drop") go("torso", 0.5, -0.1, 0, 30), go("crane", 0.6, 0, 0, 30), go("boom", 0.5, 0, 0, 30);
    else if (st === "stuck") {
      const tug = Math.sin(this.t * 13) * 0.1;
      go("torso", 0.42 + tug, -0.15, 0, 16), go("crane", 0.5 - tug, 0, 0.1, 16), go("boom", 0.45, 0, 0), go("armL", -1.2, -0.5, 0), go("foreL", -0.7, 0, 0), go("head", -0.2, Math.sin(this.t * 5) * 0.4, 0);
    } else if (st === "keys") {
      const p = this.fired ? 1 : 0;
      go("torso", p ? 0.2 : -0.12, p ? -0.55 : 0.6, 0, 16), go("armL", p ? -1.7 : -2.3, p ? -0.5 : 1.0, 0.2, 20), go("foreL", p ? -0.05 : -1.1, 0, 0, 20), go("head", 0, p ? 0.4 : -0.5, 0, 14), go("crane", 0, 0, 0.1), go("boom", 0.1, 0, 0);
    } else if (st === "sweep") {
      const p = clamp(this.t / 0.8);
      if (this.fired) go("torso", 0.55, 0, 0, 30), go("armL", 0.2, 0, 0.5, 26), go("crane", 0.5, 0, 0, 26), go("boom", 0.7, 0, 0, 26);
      else go("torso", -0.35 * p, Math.sin(this.t * 60) * 0.03 * p, 0, 12), go("armL", -2.7 * p, 0, 0.35, 12), go("crane", -0.7 * p, 0, 0, 12), go("boom", -0.7 * p, 0, 0, 12);
    } else if (st === "patch" || st === "call") {
      const p = ease.outCubic(clamp(this.t / 0.7));
      go("torso", -0.15 * p, 0, 0), go("armL", -2.6 * p, 0, 0.25), go("foreL", -0.35, 0, 0), go("head", -0.25, 0, 0), go("crane", -0.3, 0.35 * p, 0), go("boom", -0.35 * p, 0, 0);
    }
    else go("torso", 0.06 + breathe, s * 0.1 * k, 0), go("armL", -0.15 - s * 0.35 * k, 0, 0.14), go("foreL", -0.35, 0, 0), go("head", 0.12 - breathe, 0, 0), go("crane", breathe, 0, 0.05), go("boom", 0.05 + breathe, 0, 0);
    this.moveLoad(dt);
    if (st === "raise") telegraphCircle(w, this.aimX, this.aimZ, 1.95, clamp(this.t / this.slamTime()));
    if (st === "patch" && !this.fired) telegraphCircle(w, this.aimX, this.aimZ, 2.3, clamp(this.t / 1.2));
    if (st === "sweep" && !this.fired) telegraphCircle(w, this.x, this.z, 2.1, clamp(this.t / 0.85));
  }

  /** Where the block on the end of the chain is. */
  private moveLoad(dt: number) {
    const l = this.load;
    const st = this.state;
    const time = this.w.time;
    const ahead = 2.5;
    let x = this.x + Math.sin(this.yaw - 0.42) * ahead;
    let z = this.z + Math.cos(this.yaw - 0.42) * ahead;
    let y = this.y + 3.1 + Math.sin(time * 1.6) * 0.12;
    let rate = 6;
    if (st === "raise") {
      const p = ease.outCubic(clamp(this.t / (this.slamTime() * 0.7)));
      x = lerp(l.x, this.aimX, p);
      z = lerp(l.z, this.aimZ, p);
      y = lerp(3.2, 6.4, p) + (this.t > this.slamTime() * 0.8 ? 0.35 : 0);
      rate = 14;
    } else if (st === "drop") {
      l.x = this.aimX;
      l.z = this.aimZ;
      l.y = lerp(6.4, 0.75, ease.inQuad(clamp(this.t / 0.13)));
      return;
    } else if (st === "stuck") {
      x = this.aimX;
      z = this.aimZ;
      y = 0.7 + (this.t > 1.5 ? (this.t - 1.5) * 1.5 : Math.max(0, Math.sin(this.t * 13)) * 0.09);
      rate = 24;
    } else if (st === "patch") {
      x = this.aimX;
      z = this.aimZ;
      y = this.fired ? 0.7 + ease.inOut(clamp((this.t - 1.35) / 0.6)) * 2.5 : 5.2 - ease.inCubic(clamp((this.t - 0.75) / 0.45)) * 4.6;
      rate = 16;
    }
    l.x = damp(l.x, x, rate, dt);
    l.y = damp(l.y, y, rate, dt);
    l.z = damp(l.z, z, rate, dt);
    l.spin += dt * (st === "raise" ? 1.6 : 0.25);
  }

  override draw(dt: number) {
    super.draw(dt);
    const b = this.w.stage.live;
    const time = this.w.time;
    const coral = rgb(0xff6b52);
    const l = this.load;
    // Block, with coral seams.
    this.m.makeRotationY(this.state === "stuck" || this.state === "drop" ? 0.4 : l.spin).setPosition(l.x, l.y, l.z);
    b.add(this.m, 0, 0, 0, 1.5, 1.5, 1.5, rgb(0x7a7480), Tile.brick);
    for (const s of [-1, 1]) for (const t of [-1, 1]) {
      b.add(this.m, s * 0.74, 0, t * 0.74, 0.1, 1.54, 0.1, coral, 0, 0.9);
      b.add(this.m, 0, s * 0.74, t * 0.74, 1.54, 0.1, 0.1, coral, 0, 0.9);
      b.add(this.m, s * 0.74, t * 0.74, 0, 0.1, 0.1, 1.54, coral, 0, 0.9);
    }
    b.add(this.m, 0, 0.86, 0, 0.5, 0.2, 0.5, rgb(0x56525f), Tile.metal);
    // Chain from the tip of the crane to the block.
    const e = this.rig.get("tip").matrixWorld.elements;
    const n = 14;
    for (let i = 0; i <= n; i++) {
      const p = i / n;
      const sag = Math.sin(p * Math.PI) * (this.state === "raise" ? 0.05 : 0.3);
      b.box(lerp(e[12]!, l.x, p), lerp(e[13]!, l.y + 0.95, p) - sag, lerp(e[14]!, l.z, p), i % 2 ? 0.2 : 0.09, 0.13, i % 2 ? 0.09 : 0.2, rgb(0x56525f), Tile.metal);
    }
    for (const k of this.keys) {
      this.m.makeRotationY(k.t * 13).setPosition(k.x, 0.85, k.z);
      b.add(this.m, 0, 0, 0.12, 0.12, 0.1, 0.62, rgb(0xffd98a), Tile.metal, 0.7);
      b.add(this.m, 0, 0, -0.28, 0.36, 0.1, 0.3, rgb(0xffd98a), Tile.metal, 0.7);
      b.add(this.m, 0.14, 0, 0.34, 0.2, 0.1, 0.09, coral, 0, 1.4);
    }
    for (const v of this.waves) {
      const count = Math.min(90, Math.round(v.r * 8));
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        const x = v.x + Math.sin(a) * v.r;
        const z = v.z + Math.cos(a) * v.r;
        if (this.w.room.isVoid(x, z)) continue;
        const h = 0.34 + 0.16 * Math.sin(i * 2.4 + time * 22);
        b.box(x, this.w.room.ground(x, z) + h / 2, z, 0.3, h, 0.3, i % 3 ? coral : rgb(0x857f7e), Tile.rough, i % 3 ? 0.9 : 0);
      }
    }
  }
}
