// Night librarian. Stays at the back, sends homing books, and puts her friends back together. Find her first.
import { clamp, ease } from "../../core/math.ts";
import type { World } from "../../core/world.ts";
import { rgb } from "../../gfx/batch.ts";
import { Tile } from "../../gfx/atlas.ts";
import type { Enemy } from "../enemy.ts";
import { Scripted, type Script } from "../scripted.ts";

export class Librarian extends Scripted {
  private side = Math.random() < 0.5 ? 1 : -1;
  private mending: Enemy | null = null;
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.setHp(40);
    this.r = 0.4;
    this.height = 1.9;
    this.worth = 5;
    const robe = 0x2f6a5c;
    const g = this.rig;
    g.bone("body", "root", 0, 0.2, 0, [
      [0, 0.4, 0, 0.72, 0.8, 0.62, robe, Tile.cloth], [0, 0.04, 0, 0.86, 0.12, 0.76, 0x23524a, Tile.cloth], [0, 0.94, 0, 0.56, 0.44, 0.42, 0x3a7d6c, Tile.cloth], [0, 0.9, 0.22, 0.2, 0.5, 0.03, 0xe6d9bd, Tile.cloth],
    ]);
    g.bone("head", "body", 0, 1.2, 0.02, [
      [0, 0.18, 0, 0.38, 0.38, 0.36, 0xcfd8c0, Tile.skin], [0, 0.38, -0.03, 0.44, 0.12, 0.42, 0x8a8f96, Tile.cloth], [0, 0.52, -0.08, 0.22, 0.2, 0.22, 0x8a8f96, Tile.cloth],
      [0.1, 0.2, 0.19, 0.14, 0.14, 0.02, 0xe0a848, Tile.metal], [-0.1, 0.2, 0.19, 0.14, 0.14, 0.02, 0xe0a848, Tile.metal], [0.1, 0.2, 0.202, 0.08, 0.08, 0.02, 0x9affd8, 0, 1.3], [-0.1, 0.2, 0.202, 0.08, 0.08, 0.02, 0x9affd8, 0, 1.3],
    ]);
    for (const s of [1, -1]) g.bone(`arm${s}`, "body", 0.34 * s, 1.02, 0, [[0.03 * s, -0.2, 0, 0.18, 0.46, 0.2, robe, Tile.cloth], [0.03 * s, -0.47, 0, 0.12, 0.12, 0.12, 0xcfd8c0, Tile.skin]]);
    for (let i = 0; i < 3; i++) g.bone(`book${i}`, "root", 0, 1.2, 0, [[0, 0, 0, 0.34, 0.1, 0.26, [0x8a2433, 0x2f4a8a, 0x8a6a24][i]!, Tile.cloth], [0.02, 0, 0, 0.32, 0.06, 0.24, 0xf0e6c8]]);
  }
  protected breather() {
    return 1.3 + Math.random() * 0.8;
  }
  protected roam(dt: number, d: number, dx: number, dz: number) {
    this.kite(dt, d, dx, dz, 5.5, 9.5, 2.4, this.side);
  }
  protected choose(): [string, Script] | null {
    const hurt = this.w.enemies.filter((e) => e !== this && !e.dead && !e.boss && e.hp < e.maxHp * 0.7 && Math.hypot(e.x - this.x, e.z - this.z) < 8).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
    if (hurt && Math.random() < 0.6) return ["mend", this.mend(hurt)];
    return ["books", this.books()];
  }
  private *books(): Script {
    this.winding = true;
    this.track = 7;
    this.w.sound("windup", this.x, 0.5, 1.1);
    yield 0.65;
    this.winding = false;
    for (let k = 0; k < (this.w.depth > 6 ? 4 : 3); k++) {
      this.w.bullets.fire(this.x, this.z, this.toHero() + (k - 1) * 0.7, { speed: 4.4, damage: this.power(9), color: 0x62e0b4, size: 0.36, homing: 1.7, life: 4 });
      this.w.sound("lob", this.x, 0.5, 1.2);
      yield 0.18;
    }
  }
  private *mend(e: Enemy): Script {
    this.mending = e;
    this.halt();
    this.w.sound("potion", this.x, 0.5, 0.7);
    for (let k = 0; k < 12 && !e.dead; k++) {
      e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.035);
      yield 0.12;
    }
    this.mending = null;
  }
  protected override drop(rest?: number) {
    this.mending = null;
    super.drop(rest);
  }
  protected override onHurt() {
    if (this.stun > 0.15 && this.act === "mend") this.drop(1);
    super.onHurt();
  }
  protected pose(dt: number) {
    const t = this.w.time;
    const cast = this.act !== "";
    const p = cast ? ease.outCubic(clamp(this.actT / 0.4)) : 0;
    this.rig.get("body").position.y = 0.2 + Math.sin(t * 2.4 + this.phase) * 0.06;
    this.bone("body", 0.08, 0, Math.sin(t * 1.7 + this.phase) * 0.04, dt);
    for (const s of [1, -1]) this.bone(`arm${s}`, -2.3 * p - 0.2, 0, 0.25 * s, dt, 14);
    for (let i = 0; i < 3; i++) {
      const a = t * (this.winding ? 7 : 1.6) + (i / 3) * Math.PI * 2;
      const q = this.rig.get(`book${i}`);
      const r = 0.72 - p * 0.15;
      q.position.set(Math.sin(a) * r, 1.15 + Math.sin(t * 3 + i * 2) * 0.12 + p * 0.5, Math.cos(a) * r);
      q.rotation.set(0.4, a, 0.3);
    }
  }
  override draw(dt: number) {
    super.draw(dt);
    const e = this.mending;
    if (!e || e.dead) return;
    for (let i = 0; i < 9; i++) {
      const p = (i / 9 + this.w.time * 1.3) % 1;
      const s = 0.13;
      this.w.stage.live.box(this.x + (e.x - this.x) * p, this.y + 1.6 + (e.y - this.y) * p + Math.sin(p * Math.PI) * 0.8, this.z + (e.z - this.z) * p, s, s, s, rgb(0x62e0b4), 0, 1.5);
    }
  }
}
