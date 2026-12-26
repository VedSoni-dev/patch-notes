// What every enemy shares: moving, being hit, burning, freezing, spawning and dying.
import { Rig } from "../anim/rig.ts";
import { gentle } from "../core/gentle.ts";
import { clamp, damp, ease, Spring } from "../core/math.ts";
import type { World } from "../core/world.ts";
import { rgb } from "../gfx/batch.ts";
import { Matrix4 } from "three";
import { drawTrait, guarded, type Trait } from "./traits.ts";

export interface Hit { dx: number; dz: number; knock: number; crit?: boolean; heavy?: boolean; quiet?: boolean }

export abstract class Enemy {
  x: number;
  z: number;
  /** Feet height. Follows the floor, and falls off ledges. */
  y = 0;
  private fall = 0;
  vx = 0;
  vz = 0;
  yaw = 0;
  hp = 1;
  maxHp = 1;
  r = 0.45;
  mass = 1;
  height = 1.6;
  worth = 3;
  dead = false;
  elite = false;
  /** What makes this elite awkward to fight. See traits.ts. */
  trait: Trait | null = null;
  /** Set on the halves of a splitter, so they don't split again. */
  shard = false;
  state = "idle";
  t = 0;
  stun = 0;
  burn = 0;
  chill = 0;
  /** Rises out of the floor from 0 to 1. Can't act or be hit until it's up. */
  risen = 0;
  /** True while winding up something the player should react to. */
  winding = false;
  /** The Maintainer. Can't be shoved, stunned or outlived by accident. */
  boss = false;
  /** Stands still and does nothing by itself. Used by previews and tests. */
  puppet = false;
  /** Extra size, for swelling and shrinking. 1 is normal. */
  puppetScale = 1;
  readonly rig = new Rig();
  protected flash = 0;
  protected squash = new Spring(300, 13);
  protected rock = new Spring(170, 9);
  protected rockX = 0;
  protected rockZ = 0;
  protected phase = Math.random() * 10;
  private burnTick = 0;
  private barShown = 0;
  protected w: World;

  constructor(w: World, x: number, z: number) {
    this.w = w;
    this.x = x;
    this.z = z;
    this.y = w.room.ground(x, z);
    this.yaw = Math.atan2(w.hero.x - x, w.hero.z - z);
  }

  protected setHp(base: number) {
    this.hp = this.maxHp = Math.round(base * (1 + (this.w.depth - 1) * 0.24) * (1 + this.w.threat * 0.2));
  }
  protected power(base: number) {
    return base * (1 + (this.w.depth - 1) * 0.1) * (1 + this.w.threat * 0.08) * (this.elite ? 1.2 : 1);
  }
  makeElite(trait: Trait | null = null) {
    this.elite = true;
    this.trait = trait;
    this.hp = this.maxHp = Math.round(this.maxHp * 2.6);
    this.r *= 1.2;
    this.mass *= 1.6;
    this.worth *= 4;
  }
  protected enter(s: string) {
    this.state = s;
    this.t = 0;
    this.winding = false;
  }

  protected abstract think(dt: number, dist: number, dx: number, dz: number): void;
  protected abstract pose(dt: number): void;
  /** Extra damage taken in some states. */
  protected softness() {
    return 1;
  }
  protected onWall() {}
  protected onHurt() {}

  update(dt: number) {
    if (this.risen < 1) {
      this.risen = Math.min(1, this.risen + dt / 0.55);
      if (Math.random() < dt * 30) this.w.parts.burst(this.x, 0.1, this.z, { color: 0x857f7e, count: 1, speed: 1.6, up: 3, size: 0.13, life: 0.5, spread: 0.8 });
      return;
    }
    const slow = (this.chill > 0 ? (this.boss ? 0.8 : 0.5) : 1) * (this.trait === "swift" ? 1.4 : 1) * (1 + Math.min(0.2, this.w.threat * 0.018));
    const step = dt * slow;
    this.t += step;
    this.chill = Math.max(0, this.chill - dt);
    if (this.burn > 0) {
      this.burn -= dt;
      this.burnTick -= dt;
      if (this.burnTick <= 0) {
        this.burnTick = 0.5;
        this.w.parts.burst(this.x, this.height * 0.6, this.z, { color: [0xff8a2a, 0xffd257], count: 4, speed: 0.8, up: 2.5, gravity: -1, size: 0.1, life: 0.6, glow: 2.5, spread: 0.6 });
        this.damage(3 + this.w.depth, { dx: 0, dz: 0, knock: 0, quiet: true });
        if (this.dead) return;
      }
    }
    if (this.stun > 0) {
      this.stun -= dt;
      this.vx = damp(this.vx, 0, 7, dt);
      this.vz = damp(this.vz, 0, 7, dt);
    } else {
      const h = this.w.hero;
      const dx = h.x - this.x;
      const dz = h.z - this.z;
      const d = Math.hypot(dx, dz) || 1;
      if (this.puppet) {
        this.vx = damp(this.vx, 0, 7, dt);
        this.vz = damp(this.vz, 0, 7, dt);
      } else this.think(step, h.state === "dead" ? 99 : d, dx / d, dz / d);
    }
    this.x += this.vx * step;
    this.z += this.vz * step;
    if (this.w.room.collide(this, this.r)) this.onWall();
    const g = this.w.room.ground(this.x, this.z);
    if (this.y > g + 0.02) {
      this.fall -= 26 * dt;
      this.y = Math.max(g, this.y + this.fall * dt);
      if (this.y === g && this.fall < -5) this.squash.v -= 6;
    } else {
      this.y = damp(this.y, g, 20, dt);
      this.fall = 0;
    }
  }

  damage(amount: number, hit: Hit) {
    if (this.dead || this.risen < 1) return;
    const { w } = this;
    let n = Math.max(1, Math.round(amount * this.softness() * (guarded(w, this) ? 0.4 : 1)));
    // Plates stop any one hit from taking much, however big it is. The debug hits that clear a room ignore them.
    if (this.trait === "plated" && n < 9000) n = Math.min(n, Math.ceil(this.maxHp * 0.13));
    this.hp -= n;
    w.stats.dealt += n;
    this.barShown = 3;
    this.flash = hit.quiet ? 0.35 : this.boss ? 0.3 : 1;
    w.numbers.add(hit.crit ? `${n}!` : String(n), this.x + (this.boss ? 0.9 : 0), this.y + (this.boss ? 2.6 : this.height + 0.35), this.z + (this.boss ? 0.9 : 0), hit.quiet ? 0xff9a3c : hit.crit ? 0xffd23c : 0xffffff, hit.crit ? 1.45 : hit.heavy ? 1.2 : 0.95);
    if (!hit.quiet) {
      const k = hit.knock / this.mass;
      this.vx += hit.dx * k;
      this.vz += hit.dz * k;
      this.squash.v -= 6;
      this.rockX = hit.dx;
      this.rockZ = hit.dz;
      this.rock.v += 7;
      if (k > 3.5 && !this.boss) this.stun = Math.max(this.stun, hit.heavy ? 0.42 : 0.2);
      this.onHurt();
    }
    if (this.hp <= 0) this.die(hit);
  }

  protected die(hit: Hit) {
    const { w } = this;
    this.dead = true;
    w.stats.kills++;
    if (this.trait === "volatile") w.bullets.ring(this.x, this.z, 14, this.phase, { speed: 5, damage: this.power(9), color: 0xff8a3c });
    if (this.trait === "splitter" && !this.shard) this.split();
    this.rig.shatter(w.parts, hit.dx, hit.dz, hit.quiet ? 1 : 4 + Math.min(5, hit.knock * 0.4));
    w.arcs.ring(this.x, this.z, 1.5, 0xfff1d0, 0.3, 1);
    w.sound("kill", this.x, 1, this.elite ? 0.7 : 1);
    w.hitstop(this.elite ? 0.13 : 0.06);
    w.stage.shake(this.elite ? 0.5 : 0.2, hit.dx, hit.dz);
    if (this.elite) w.stage.zoom(0.8);
    w.loot.fromEnemy(this);
  }

  /** Two smaller, weaker copies jump out. */
  private split() {
    const Kind = this.constructor as new (w: World, x: number, z: number) => Enemy;
    for (const s of [-1, 1]) {
      const e = new Kind(this.w, this.x + s * 0.5, this.z);
      e.shard = true;
      e.risen = 0.6;
      e.puppetScale = 0.78;
      e.r *= 0.8;
      e.hp = e.maxHp = Math.max(1, Math.round(this.maxHp * 0.22));
      e.vx = s * 6;
      e.worth = 2;
      this.w.enemies.push(e);
    }
  }

  draw(dt: number) {
    this.flash = damp(this.flash, 0, 16, dt);
    this.barShown -= dt;
    this.squash.step(dt);
    this.rock.step(dt);
    this.rig.root.position.y = 0; // pose() may lift it; the rise offset is added below
    this.pose(dt);
    const s = (this.elite ? 1.28 : 1) * this.puppetScale;
    const up = ease.outBack(this.risen);
    this.rig.squash(clamp(this.squash.x * 0.5, -0.4, 0.4), s);
    const root = this.rig.root;
    root.position.set(this.x, this.y + root.position.y * s + (up - 1) * this.height * 1.1, this.z);
    // Rock away from the blow, in the enemy's own frame.
    const a = this.rock.x * 0.55;
    const c = Math.cos(this.yaw);
    const n = Math.sin(this.yaw);
    root.rotation.set((this.rockX * n + this.rockZ * c) * a, this.yaw, -(this.rockX * c - this.rockZ * n) * a);
    const b = this.w.stage.live;
    this.rig.draw(b, this.flash, this.winding ? (gentle.on ? 1.8 : 1.2 + Math.sin(this.w.time * 40) * 0.6) : 0);
    if (this.elite) this.drawElite();
    if (this.trait) drawTrait(this.w, this);
    if (this.barShown > 0 && this.hp > 0 && !this.boss) this.drawBar();
  }

  private drawElite() {
    const b = this.w.stage.live;
    for (let i = 0; i < 6; i++) {
      const a = this.w.time * 1.8 + (i / 6) * Math.PI * 2;
      const y = this.y + 0.25 + 0.15 * Math.sin(this.w.time * 3 + i);
      b.box(this.x + Math.sin(a) * (this.r + 0.45), y, this.z + Math.cos(a) * (this.r + 0.45), 0.13, 0.13, 0.13, rgb(0xff6b52), 0, 2.2);
    }
  }

  private bar = new Matrix4();
  private drawBar() {
    const { stage } = this.w;
    const m = this.bar.extractRotation(stage.camera.matrixWorld);
    m.setPosition(this.x, this.y + this.height * (this.elite ? 1.3 : 1) + 0.3, this.z);
    const w = this.elite ? 1.5 : 0.95;
    const f = clamp(this.hp / this.maxHp);
    stage.live.add(m, 0, 0, 0, w + 0.08, 0.17, 0.02, rgb(0x120d18));
    stage.live.add(m, -(w * (1 - f)) / 2, 0, 0.03, w * f, 0.1, 0.02, rgb(this.elite ? 0xff6b52 : 0xe0483c), 0, 0.9);
  }
}
