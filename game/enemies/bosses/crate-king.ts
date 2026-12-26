// The Crate King. The biggest crate there is, with a crown. Lands on you, then sends the family.
import { clamp, damp, ease, lerp, turn } from "../../core/math.ts";
import type { World } from "../../core/world.ts";
import { Tile } from "../../gfx/atlas.ts";
import { Crate } from "../crate.ts";
import type { Script } from "../scripted.ts";
import { Boss } from "./boss.ts";

const GOLD = 0xffc52e;

export class CrateKing extends Boss {
  readonly title = "The Crate King";
  protected readonly hello = "KNEEL. Or stand there. I can't see down that far.";
  private lift = 0;
  private lid = 0;
  private full = 0;
  private family = 5;
  protected readonly moves = { stomp: () => this.stomp(), tax: () => this.tax(), swallow: () => this.swallow() };
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.toughen(1450);
    this.r = 1.25;
    this.height = 2.9;
    const g = this.rig;
    const wood = 0x8a5230;
    const dark = 0x5c3520;
    const posts = (h: number, y: number, oz: number) => [1, -1].flatMap((a) => [1, -1].map((b) => [a * 1.08, y, b * 1.08 + oz, 0.32, h, 0.32, dark, Tile.bark] as const));
    const teeth = (y: number, n: number, o: number, z: number) => Array.from({ length: n }, (_, i) => [-0.8 + o + i * 0.4, y, z, 0.24, 0.38, 0.2, 0xf1e8d2, Tile.rough] as const);
    g.bone("box", "root", 0, 0, 0, [[0, 0.7, 0, 2.2, 1.4, 2.2, wood, Tile.plank], [0, 0.14, 0, 2.4, 0.28, 2.4, dark, Tile.bark], [0, 1.2, 0, 2.3, 0.18, 2.3, GOLD, Tile.metal, 0.15], ...posts(1.4, 0.74, 0)]);
    g.bone("mouth", "box", 0, 1.42, 0, [[0, 0, 0, 1.86, 0.06, 1.86, 0x5a0f1c, Tile.cloth, 0.3], ...teeth(0.18, 5, 0, 0.98)]);
    g.bone("tongue", "box", 0, 1.46, 0.1, [[0, 0.05, 0.5, 0.7, 0.16, 1.7, 0xd8415a, Tile.cloth, 0.2], [0, 0.05, 1.36, 0.5, 0.14, 0.3, 0xe85a70, Tile.cloth, 0.2]]);
    g.bone("lid", "box", 0, 1.42, -1.1, [[0, 0.42, 1.1, 2.2, 0.8, 2.2, wood, Tile.plank], [0, 0.82, 1.1, 2.36, 0.2, 2.36, dark, Tile.bark], ...posts(0.84, 0.44, 1.1), ...teeth(-0.12, 4, 0.2, 2.06),
      [0.5, 0.4, 2.24, 0.4, 0.3, 0.06, GOLD, 0, 1.5], [-0.5, 0.4, 2.24, 0.4, 0.3, 0.06, GOLD, 0, 1.5], [0.5, 0.38, 2.28, 0.14, 0.2, 0.04, 0x2a1408], [-0.5, 0.38, 2.28, 0.14, 0.2, 0.04, 0x2a1408]]);
    g.bone("crown", "lid", 0, 0.98, 1.1, [[0, 0.1, 0, 1.2, 0.24, 1.2, GOLD, Tile.metal, 0.35], ...[[-0.5, 0.5], [0.5, 0.5], [-0.5, -0.5], [0.5, -0.5], [0, 0.5], [0, -0.5], [0.5, 0], [-0.5, 0]].map(([a, b], i) => [a!, 0.36, b!, 0.2, i < 4 ? 0.44 : 0.3, 0.2, GOLD, Tile.metal, 0.35] as const), [0, 0.14, 0.62, 0.2, 0.2, 0.06, 0xd8415a, Tile.gem, 1]]);
  }
  protected override softness() {
    return this.full > 0 ? 1.6 : 1;
  }
  protected roam(dt: number, _d: number, dx: number, dz: number) {
    this.push(0, 0, 0, dt, 8);
    this.yaw = turn(this.yaw, Math.atan2(dx, dz), 3.4, dt);
  }
  private *stomp(): Script {
    const { w } = this;
    for (let n = 0; n < 3 + this.heat; n++) {
      this.winding = true;
      this.track = 7;
      const air = 0.62 - this.heat * 0.05;
      yield 0.34;
      const tx = clamp(w.hero.x + w.hero.vx * 0.25, -9, 9);
      const tz = clamp(w.hero.z + w.hero.vz * 0.25, -7.5, 7.5);
      this.warnCircle(tx, tz, 2.1, air);
      this.winding = false;
      this.track = 0;
      this.squash.v += 9;
      w.sound("lob", this.x, 1, 0.5);
      const fx = this.x;
      const fz = this.z;
      for (let t = 0; t < air; t += 0.025) {
        this.vx = (tx - fx) / air;
        this.vz = (tz - fz) / air;
        this.lift = Math.sin((t / air) * Math.PI) * 3.6;
        yield 0.025;
      }
      this.lift = 0;
      this.halt();
      this.squash.v -= 12;
      w.stage.shake(0.7);
      w.sound("slam", this.x, 1.3, 0.6);
      w.arcs.ring(this.x, this.z, 2.8, GOLD, 0.4, 2);
      this.strikeAt(this.x, this.z, 2.1, 22);
      w.bullets.ring(this.x, this.z, 12 + n * 2, n * 0.3, { speed: 4.8, damage: this.power(9), color: GOLD });
      yield 0.34;
    }
  }
  /** Throws coins everywhere, then lets some of the smaller crates out. */
  private *tax(): Script {
    const { w } = this;
    this.winding = true;
    this.track = 5;
    yield 0.7;
    this.winding = false;
    for (let k = 0; k < 34; k++) {
      w.bullets.fire(this.x, this.z, this.toHero() + (Math.random() - 0.5) * 1.9, { speed: 4 + Math.random() * 3.2, damage: this.power(8), color: GOLD, size: 0.27, life: 4 });
      if (k % 3 === 0) w.sound("gold", this.x, 0.4, 0.7);
      yield 0.05;
    }
    // Only a few of the family in the whole fight, so it stays about the king.
    const kids = w.enemies.length < 3 ? Math.min(this.family, 1 + this.heat) : 0;
    this.family -= kids;
    for (let k = 0; k < kids; k++) {
      const e = new Crate(w, this.x + Math.sin(this.yaw + k - 0.5) * 1.8, this.z + Math.cos(this.yaw + k - 0.5) * 1.8);
      e.risen = 0.7;
      e.vx = Math.sin(this.yaw + k - 0.5) * 9;
      e.vz = Math.cos(this.yaw + k - 0.5) * 9;
      w.enemies.push(e);
      w.sound("bite", this.x, 0.7, 1.3);
      yield 0.22;
    }
  }
  /** Breathes in. Run the other way, or roll. */
  private *swallow(): Script {
    const { w } = this;
    this.winding = true;
    this.track = 6;
    this.halt();
    w.say("Open wide.", 1.4);
    yield 0.6;
    for (let t = 0; t < 1.7; t += 0.04) {
      const h = w.hero;
      const dx = this.x - h.x;
      const dz = this.z - h.z;
      const d = Math.hypot(dx, dz) || 1;
      if (h.state !== "roll") (h.vx += (dx / d) * 34 * 0.04), (h.vz += (dz / d) * 34 * 0.04);
      const a = Math.random() * 6.28;
      w.parts.burst(this.x + Math.sin(a) * 6, 0.8, this.z + Math.cos(a) * 6, { color: [0xe8dcc4, GOLD], count: 1, speed: 0.2, up: 0.2, gravity: 0, size: 0.1, life: 0.5, glow: 0.8, drag: 0, dirX: -Math.sin(a) * 11, dirZ: -Math.cos(a) * 11 });
      yield 0.04;
    }
    this.winding = false;
    this.act = "bite";
    const got = this.strikeAt(this.x + Math.sin(this.yaw) * 1.2, this.z + Math.cos(this.yaw) * 1.2, 2.4, 30);
    w.sound("bite", this.x, 1.4, 0.5);
    w.stage.shake(0.5);
    if (got) {
      w.hero.vx += Math.sin(this.yaw) * 18;
      w.hero.vz += Math.cos(this.yaw) * 18;
      yield 0.4;
    } else {
      // Bit his own tongue.
      this.full = 2.1;
      w.say("OW. Ow.", 1.6);
      yield 2.1;
    }
  }
  override update(dt: number) {
    this.full -= dt;
    super.update(dt);
  }
  protected pose(dt: number) {
    const t = this.w.time;
    let open = 0.1 + Math.max(0, Math.sin(t * 3 + this.phase)) * 0.1;
    if (this.act === "stomp") open = this.lift > 0.3 ? 0.6 : 0.1;
    if (this.act === "tax") open = this.winding ? 0 : 0.95 + Math.sin(t * 30) * 0.1;
    if (this.act === "swallow") open = 1.35;
    if (this.act === "bite") open = this.full > 0 ? 0.5 + Math.sin(t * 16) * 0.12 : 0;
    this.lid = damp(this.lid, open, this.act === "bite" ? 40 : 14, dt);
    this.rig.root.position.y = this.lift;
    this.rig.get("lid").rotation.x = -this.lid;
    this.squash.target = this.winding && this.act === "stomp" ? -0.55 * ease.outCubic(clamp((this.actT % 1.3) / 0.34)) : Math.sin(t * 2.4) * 0.03;
    this.bone("box", this.lift > 0 ? lerp(-0.2, 0.2, 0.5) : 0, 0, this.full > 0 ? Math.sin(t * 9) * 0.07 : 0, dt);
    this.rig.get("crown").rotation.z = Math.sin(t * 2) * 0.06;
    const g = this.rig.get("tongue");
    g.visible = this.lid > 0.3;
    g.rotation.x = -this.lid * 0.25 + Math.sin(t * 10) * 0.08;
  }
}
