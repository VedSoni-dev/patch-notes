// The Archivist. Hangs in the middle of the room and fills it with pages. Find the quiet spots.
import { clamp, ease, TAU } from "../../core/math.ts";
import type { World } from "../../core/world.ts";
import { Tile } from "../../gfx/atlas.ts";
import { Imp } from "../mobs/imp.ts";
import type { Script } from "../scripted.ts";
import { Boss } from "./boss.ts";

const MINT = 0x62e0b4;

export class Archivist extends Boss {
  readonly title = "The Archivist";
  protected readonly hello = "Quiet, please. Forever.";
  private spin = 0;
  private open = 0;
  private helpers = 4;
  protected readonly moves = { spiral: () => this.spiral(), volumes: () => this.volumes(), hush: () => this.hush() };
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.toughen(1350);
    this.r = 0.9;
    this.height = 3.4;
    const g = this.rig;
    const robe = 0x24433f;
    g.bone("body", "root", 0, 1.1, 0, [
      [0, 0.2, 0, 0.9, 1.1, 0.7, robe, Tile.cloth], [0, -0.5, 0, 1.2, 0.5, 0.96, 0x1b3330, Tile.cloth], ...[-0.4, -0.13, 0.13, 0.4].map((q, i) => [q, -0.92 - (i % 2) * 0.14, 0, 0.24, 0.5, 0.6, i % 2 ? robe : 0x1b3330, Tile.cloth] as const),
      [0, 0.9, 0, 1.3, 0.34, 0.8, 0x2f5a54, Tile.cloth], [0, 0.4, 0.36, 0.24, 1.1, 0.04, 0xe6d9bd, Tile.cloth], [0, 0.72, 0.4, 0.3, 0.3, 0.06, 0xe0a848, Tile.metal, 0.3],
    ]);
    g.bone("head", "body", 0, 1.12, 0.04, [
      [0, 0.26, -0.04, 0.72, 0.7, 0.66, robe, Tile.cloth], [0, 0.22, 0.28, 0.5, 0.48, 0.06, 0x0c1614], [0.12, 0.26, 0.32, 0.12, 0.16, 0.03, MINT, 0, 1.8], [-0.12, 0.26, 0.32, 0.12, 0.16, 0.03, MINT, 0, 1.8],
      [0, 0.66, -0.14, 0.5, 0.24, 0.5, 0x1b3330, Tile.cloth], [0, 0.82, -0.3, 0.28, 0.2, 0.3, 0x1b3330, Tile.cloth],
    ]);
    for (const s of [1, -1]) g.bone(`arm${s}`, "body", 0.62 * s, 0.86, 0, [[0.05 * s, -0.36, 0, 0.36, 0.8, 0.4, robe, Tile.cloth], [0.05 * s, -0.84, 0, 0.44, 0.2, 0.46, 0x2f5a54, Tile.cloth], [0.05 * s, -1.02, 0, 0.18, 0.2, 0.16, 0xcfd8c0, Tile.skin]]);
    for (let i = 0; i < 8; i++) g.bone(`book${i}`, "root", 0, 1.6, 0, [[0, 0, 0, 0.62, 0.16, 0.46, [0x8a2433, 0x2f4a8a, 0x8a6a24, 0x5a3a7a][i % 4]!, Tile.cloth], [0.03, 0, 0, 0.58, 0.1, 0.43, 0xf0e6c8, Tile.books], [-0.3, 0, 0, 0.05, 0.18, 0.47, 0xe0a848, Tile.metal]]);
  }
  protected override softness() {
    return this.open > 0 ? 1.6 : 1;
  }
  protected roam(dt: number, d: number, dx: number, dz: number) {
    this.kite(dt, d, dx, dz, 3.5, 7, 2.3, 1);
  }
  private *spiral(): Script {
    const { w } = this;
    this.halt();
    this.winding = true;
    w.sound("windup", this.x, 0.9, 0.9);
    yield 0.8;
    this.winding = false;
    const way = Math.random() < 0.5 ? 1 : -1;
    const arms = 3 + this.heat;
    for (let k = 0; k < 44; k++) {
      w.bullets.ring(this.x, this.z, arms, k * 0.155 * way, { speed: 4.4, damage: this.power(8), color: MINT });
      if (this.heat > 1 && k % 11 === 0) w.bullets.fan(this.x, this.z, this.toHero(), 3, 0.4, { speed: 6.5, damage: this.power(9) });
      if (k % 5 === 0) w.sound("tick", this.x, 0.35, 0.9);
      yield 0.095;
    }
    // Out of pages. This is when to get close.
    this.open = 1.9;
    yield 1.9;
  }
  private *volumes(): Script {
    const { w } = this;
    for (let n = 0; n < 2 + this.heat; n++) {
      this.winding = true;
      this.track = 6;
      yield 0.5;
      this.winding = false;
      for (let i = 0; i < 5; i++) w.bullets.fire(this.x, this.z, this.toHero() + (i - 2) * 0.55, { speed: 3.8 + i * 0.2, damage: this.power(10), color: 0xc88dff, size: 0.42, homing: 1.35, life: 4.2 });
      w.sound("lob", this.x, 0.8, 0.8);
      yield 0.55;
    }
  }
  /** Rings with one opening that keeps moving round. Blinks to a new place between them. */
  private *hush(): Script {
    const { w } = this;
    w.say("Shhh.", 1.4);
    let hole = this.toHero();
    for (let n = 0; n < 3 + this.heat; n++) {
      this.winding = true;
      this.halt();
      yield 0.5;
      this.winding = false;
      hole += (Math.random() < 0.5 ? 1 : -1) * 0.8;
      w.bullets.ring(this.x, this.z, 30, 0, { speed: 5, damage: this.power(9), color: MINT }, hole, 0.42);
      w.sound("swingbig", this.x, 0.7, 0.7);
      w.stage.shake(0.2);
      yield 0.55;
    }
    // Only a few helpers in the whole fight, so it stays about the boss.
    for (let k = 0; k < 1 + this.heat && this.helpers > 0 && w.enemies.length < 3; k++) {
      this.helpers--;
      const s = w.room.randomSpot(4);
      w.enemies.push(new Imp(w, s.x, s.z));
    }
    const puff = () => w.parts.burst(this.x, 1.4, this.z, { color: [MINT, 0xf0e6c8], count: 30, speed: 3, up: 4, size: 0.18, life: 0.8, glow: 0.9, spread: 1 });
    puff();
    const s = w.room.randomSpot(5);
    this.x = s.x;
    this.z = s.z;
    puff();
    w.sound("spawn", this.x, 0.8, 1.2);
    yield 0.5;
  }
  override update(dt: number) {
    this.open -= dt;
    super.update(dt);
  }
  protected pose(dt: number) {
    const t = this.w.time;
    const cast = this.act !== "" && this.act !== "arrive";
    const p = cast ? ease.outCubic(clamp(this.actT / 0.5)) : 0;
    const tired = this.open > 0;
    this.spin += dt * (this.act === "spiral" && !tired ? 5 : tired ? 0.5 : 1.2);
    this.rig.get("body").position.y = 1.1 + Math.sin(t * 1.7) * 0.12 + (tired ? -0.35 : cast ? 0.4 : 0.1);
    this.bone("body", tired ? 0.4 : 0.05, 0, Math.sin(t * 1.3) * 0.04, dt, 8);
    this.bone("head", tired ? 0.5 : 0, Math.sin(t * 0.8) * 0.15, 0, dt, 8);
    for (const s of [1, -1]) this.bone(`arm${s}`, tired ? 0.2 : -1.6 * p, 0, (0.25 + p * 0.9) * s, dt, 9);
    for (let i = 0; i < 8; i++) {
      const a = this.spin + (i / 8) * TAU;
      const r = 1.5 + p * 0.5 + Math.sin(t * 2 + i) * 0.1;
      const b = this.rig.get(`book${i}`);
      b.position.set(Math.sin(a) * r, tired ? 0.3 : 1.5 + Math.sin(t * 2.2 + i * 1.7) * 0.35, Math.cos(a) * r);
      b.rotation.set(tired ? 0 : 0.5, a, Math.sin(t * 3 + i) * 0.3);
    }
  }
}
