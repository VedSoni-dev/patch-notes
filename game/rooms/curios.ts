// Oddities that can turn up in any room. Walk up and press the use button.
import { Matrix4 } from "three";
import { ease } from "../core/math.ts";
import type { World } from "../core/world.ts";
import type { Enemy } from "../enemies/enemy.ts";
import { TRAIT_LIST } from "../enemies/traits.ts";
import { Tile } from "../gfx/atlas.ts";
import { rgb, type BoxBatch } from "../gfx/batch.ts";
import type { Hero } from "../player/hero.ts";
import { rollItem } from "../player/weapons.ts";
import { draft, makeEnemy } from "../rules/roster.ts";
import { Gadget, near, READY, wound } from "./gadgets.ts";

const m = new Matrix4();
const PRICE = 15;

/** Fifteen gold a wish. It grants something, but not always what you'd have asked for. */
export class Well extends Gadget {
  private left = 3;
  private glow = 0;
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.r = 0.85;
  }
  override offer(h: Hero) {
    return !this.left ? "" : h.gold < PRICE ? `Wishing well: needs ${PRICE} gold` : `E: toss in ${PRICE} gold`;
  }
  override use(h: Hero) {
    const { w } = this;
    if (!this.left || h.gold < PRICE) return;
    h.gold -= PRICE;
    this.left--;
    this.glow = 1;
    w.sound("gold", this.x, 1, 0.7);
    w.sound("legend", this.x, 0.8, 1.3);
    w.arcs.ring(this.x, this.z, 2.4, 0x7fe8ff, 0.6, 2);
    w.parts.burst(this.x, 1, this.z, { color: [0x7fe8ff, 0xe8fbff], count: 26, speed: 1.6, up: 6, size: 0.11, life: 1, glow: 1.6 });
    const luck = w.rng();
    const say = (t: string, c: number) => w.numbers.add(t, this.x, this.y + 3, this.z, c, 1.2);
    if (luck < 0.3) h.hp = Math.min(h.maxHp, h.hp + h.maxHp * 0.35), say("Health", 0x6fe36a);
    else if (luck < 0.45) w.loot.gold(this.x, this.z + 1.2, 40), say("Jackpot", 0xffc52e);
    else if (luck < 0.6) (h.arrows = Math.min(40, h.arrows + 20)), say("Arrows", READY);
    else if (luck < 0.86) w.loot.item(rollItem(w.rng, w.depth + 1, 0.4, w.io.lines), this.x, this.z + 1.4);
    else if (w.enemies.length) {
      say("Splash", 0x7fe8ff);
      for (const e of near(w, this.x, this.z, 7)) (e.chill = 4), wound(w, e, 0.4, 0, 0, 3);
    } else say("Nothing", 0x9a94a4);
  }
  override step(dt: number) {
    this.glow = Math.max(0, this.glow - dt);
  }
  override draw(b: BoxBatch) {
    const { x, y, z } = this;
    const stone = rgb(0x9a94a4);
    for (let k = 0; k < 12; k++) {
      m.makeRotationY((k / 12) * Math.PI * 2).setPosition(x, y, z);
      b.add(m, 0, 0.32, 0.74, 0.42, 0.64, 0.28, stone, Tile.cobble);
      b.add(m, 0, 0.68, 0.74, 0.46, 0.12, 0.38, rgb(0xb4aebc), Tile.rough);
    }
    b.box(x, y + 0.46, z, 1.1, 0.04, 1.1, rgb(this.left ? 0x4fd0ea : 0x2a4a58), Tile.water, this.left ? 0.7 + this.glow : 0);
    for (const s of [-1, 1]) b.box(x + s * 0.78, y + 1.3, z, 0.14, 1.5, 0.14, rgb(0x6d4527), Tile.bark);
    b.box(x, y + 1.86, z, 1.5, 0.12, 0.12, rgb(0x6d4527), Tile.bark);
    for (const s of [-1, 1]) {
      m.makeRotationX(s * 0.62).setPosition(x, y + 2.22, z + s * 0.36);
      b.add(m, 0, 0, 0, 2, 0.12, 0.92, rgb(0xa5432f), Tile.plank);
    }
    for (let k = 0; k < this.left; k++) {
      m.makeRotationY(this.w.time * 2 + k).setPosition(x + Math.sin(this.w.time + k * 2.1) * 0.35, y + 0.9 + Math.sin(this.w.time * 2 + k) * 0.08, z + Math.cos(this.w.time + k * 2.1) * 0.35);
      b.add(m, 0, 0, 0, 0.15, 0.15, 0.05, rgb(0xffc52e), Tile.gem, 0.8);
    }
  }
}

/** The good things in it are guarded by everything else in it. */
export class CursedChest extends Gadget {
  private state: "shut" | "fight" | "won" = "shut";
  private t = 0;
  private guards: Enemy[] = [];
  constructor(w: World, x: number, z: number) {
    super(w, x, z);
    this.r = 0.6;
  }
  override offer() {
    return this.state === "shut" ? "E: open the cursed chest" : this.state === "fight" ? "Beat its guards to claim it" : "";
  }
  override use() {
    if (this.state !== "shut") return;
    const { w } = this;
    this.state = "fight";
    this.t = 0;
    w.sound("legend", this.x, 1, 0.5);
    w.sound("wave", this.x);
    w.stage.shake(0.5);
    w.arcs.ring(this.x, this.z, 4, 0xb06aff, 0.7, 2);
    w.parts.burst(this.x, 1, this.z, { color: [0xb06aff, 0x3a1a5a], count: 40, speed: 4, up: 6, size: 0.17, life: 1.1, glow: 1 });
    const kinds = draft(w.depth, 1, w.threat, w.rng).slice(0, 3 + Math.min(2, Math.floor(w.depth / 3)));
    kinds.forEach((kind, i) => {
      const s = w.room.randomSpot(3);
      const e = makeEnemy(w, kind, s.x, s.z);
      if (i < 1 + (w.depth > 3 ? 1 : 0)) e.makeElite(TRAIT_LIST.filter((q) => q !== "splitter")[Math.floor(w.rng() * (TRAIT_LIST.length - 1))]!);
      this.guards.push(e);
      w.enemies.push(e);
      w.arcs.ring(s.x, s.z, 1.5, 0xb06aff, 0.5, 1.6);
    });
  }
  override step(dt: number) {
    this.t += dt;
    if (this.state !== "fight" || this.guards.some((e) => !e.dead)) return;
    const { w } = this;
    this.state = "won";
    this.t = 0;
    w.sound("clear", this.x);
    w.arcs.ring(this.x, this.z, 3, 0xffc52e, 0.7, 2.2);
    w.parts.burst(this.x, 0.8, this.z, { color: [0xffc52e, 0xfff0c8, 0xb06aff], count: 50, speed: 3.5, up: 7, size: 0.12, life: 1.2, glow: 1.5 });
    w.loot.gold(this.x, this.z + 1, 25);
    w.loot.item(rollItem(w.rng, w.depth + 1, 0.8, w.io.lines), this.x, this.z + 1.2);
  }
  override draw(b: BoxBatch) {
    const { x, y, z } = this;
    const open = this.state === "won" ? ease.outBounce(Math.min(1, this.t / 0.6)) : this.state === "fight" ? 0.12 + Math.sin(this.w.time * 24) * 0.05 : 0;
    const wood = rgb(0x4a2a5a);
    const gold = rgb(0xd9a23a);
    b.box(x, y + 0.32, z, 1.2, 0.6, 0.8, wood, Tile.plank);
    for (const s of [-1, 1]) b.box(x + s * 0.5, y + 0.33, z, 0.14, 0.64, 0.86, gold, Tile.metal);
    if (open > 0.1) b.box(x, y + 0.6, z, 1, 0.06, 0.62, rgb(this.state === "won" ? 0xffd257 : 0xb06aff), 0, 1.6);
    m.makeRotationX(-open * 1.7).setPosition(x, y + 0.64, z - 0.4);
    b.add(m, 0, 0.17, 0.4, 1.2, 0.34, 0.8, wood, Tile.plank);
    for (const s of [-1, 1]) b.add(m, s * 0.5, 0.18, 0.4, 0.14, 0.38, 0.86, gold, Tile.metal);
    b.add(m, 0, 0.02, 0.82, 0.24, 0.3, 0.08, rgb(this.state === "won" ? 0xffd257 : 0xb06aff), Tile.gem, 1);
    if (this.state === "won") return;
    for (let k = 0; k < 8; k++) {
      const a = this.w.time * 0.9 + (k / 8) * Math.PI * 2;
      b.box(x + Math.sin(a) * 1.05, y + 0.2 + Math.sin(this.w.time * 2 + k) * 0.12, z + Math.cos(a) * 1.05, 0.12, 0.12, 0.12, rgb(0xb06aff), 0, 1.2);
    }
  }
}
