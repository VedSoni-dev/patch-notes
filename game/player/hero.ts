// The player: movement, dodge roll, three-hit combo, bow, potion, and all of their animation.
import { Matrix4, Vector3 } from "three";
import { Rig } from "../anim/rig.ts";
import { angleDiff, clamp, damp, ease, lerp, Spring, turn } from "../core/math.ts";
import type { World } from "../core/world.ts";
import { Tile } from "../gfx/atlas.ts";
import { rgb } from "../gfx/batch.ts";
import { swingHits } from "../rules/combat.ts";
import { RAGS, STARTER, STYLES, weaponBoxes, type ArmorItem, type Step, type WeaponItem } from "./weapons.ts";

/** One colour per player. */
export const TINTS = [0xe6f22e, 0x5ad1ff, 0xff8ad8, 0x8dff6a];
const DARKER = [0xcdd81f, 0x3fb0dd, 0xdd6cba, 0x6fdd50];
const SPEED = 5.7;
const ROLL = { time: 0.42, speed: 12.5, safe: 0.32, refill: 1.35 };
export const POTION_COOLDOWN = 18;

type State = "move" | "attack" | "roll" | "shoot" | "dead";

export class Hero {
  x = 0;
  z = 0;
  /** Feet height. Follows the floor, and falls off ledges. */
  y = 0;
  private fall = 0;
  vx = 0;
  vz = 0;
  yaw = Math.PI * 0.25;
  r = 0.36;
  hp = 100;
  gold = 0;
  arrows = 12;
  potion = 0; // cooldown left
  rolls = 2;
  safe = 0; // invulnerable time left
  state: State = "move";
  t = 0; // time in state
  weapon: WeaponItem = STARTER;
  armor: ArmorItem = RAGS;
  readonly rig = new Rig();
  private combo = 0;
  private comboIdle = 0;
  private queued = false;
  private struck = false;
  private hits = new Set<object>();
  /** Remembers a press for a moment, so rolls and shots tapped early still come out. */
  private wantRoll = 0;
  private wantShot = 0;
  private rollX = 0;
  private rollZ = 1;
  private stride = 0;
  private speedNow = 0;
  private flash = 0;
  private squash = new Spring(260, 15);
  private headLag = new Spring(120, 10);
  private lean = 0;
  private side = 0;
  private scarf: Vector3[] = [];
  private w: World;

  /** Which player this is. 0 is the host. */
  readonly slot: number;
  readonly tint: number;
  constructor(w: World, slot = 0) {
    this.w = w;
    this.slot = slot;
    this.tint = TINTS[slot % TINTS.length]!;
    this.buildRig();
    this.equip(STARTER);
  }

  get maxHp() {
    return 100 + this.armor.hp;
  }
  get maxRolls() {
    return 2 + this.armor.rolls;
  }

  equip(item: WeaponItem | ArmorItem) {
    if (item.slot === "weapon") {
      this.weapon = item;
      this.rig.get("weaponR").setBoxes(weaponBoxes(item));
      this.rig.get("weaponL").setBoxes(item.kind === "choppers" ? weaponBoxes(item, true) : []);
    } else {
      const before = this.maxHp;
      this.armor = item;
      this.hp = clamp(this.hp + Math.max(0, this.maxHp - before), 1, this.maxHp);
      this.dress();
    }
  }

  /** What carries over from room to room, as plain data. */
  pack() {
    const { hp, gold, arrows, weapon, armor } = this;
    return { hp, gold, arrows, weapon, armor };
  }
  unpack(p: Partial<ReturnType<Hero["pack"]>>) {
    if (p.armor) this.equip(p.armor);
    if (p.weapon) this.equip(p.weapon);
    this.gold = p.gold ?? this.gold;
    this.arrows = p.arrows ?? this.arrows;
    this.hp = clamp(p.hp ?? this.maxHp, 1, this.maxHp);
  }

  /** Recent healing. The more there's been in the last few seconds, the less the next bit does. */
  private glut = 0;
  heal(n: number) {
    const tired = clamp(1 - Math.max(0, this.glut - this.maxHp * 0.22) / (this.maxHp * 0.45), 0.12, 1);
    const real = Math.min(n * tired, this.maxHp - this.hp);
    if (real < 0.5) return;
    this.glut += real;
    this.hp += real;
    this.w.stats.healed += real;
    this.w.numbers.add(`+${Math.round(real)}`, this.x, this.y + 1.9, this.z, 0x6fe36a, 1.1);
  }

  hurt(damage: number, fromX: number, fromZ: number): boolean {
    if (this.state === "dead" || this.safe > 0) return false;
    const w = this.w;
    // However angry the dungeon gets, one hit never takes more than a third of your health.
    damage = Math.min(damage, this.maxHp * 0.34);
    if (!w.io.flags.god) this.hp -= damage;
    w.stats.taken += damage;
    this.safe = 0.55;
    this.flash = 1;
    this.squash.v -= 7;
    const dx = this.x - fromX;
    const dz = this.z - fromZ;
    const l = Math.hypot(dx, dz) || 1;
    this.vx += (dx / l) * 8;
    this.vz += (dz / l) * 8;
    w.stage.shake(0.45, dx / l, dz / l);
    w.stage.hurt = 1;
    w.hitstop(0.07);
    w.sound("hurt", this.x);
    w.numbers.add(String(Math.round(damage)), this.x, this.y + 1.8, this.z, 0xff4a3d, 1.15);
    w.parts.burst(this.x, 0.9, this.z, { color: [0xeee4d2, 0xa08d7c, this.tint], count: 10, speed: 3, up: 4, size: 0.1, dirX: (dx / l) * 3, dirZ: (dz / l) * 3 });
    if (this.hp <= 0) this.die(dx / l, dz / l);
    return true;
  }

  private die(dx: number, dz: number) {
    const w = this.w;
    this.hp = 0;
    this.enter("dead");
    w.hitstop(0.35);
    w.stage.zoom(1);
    w.stage.shake(0.9);
    w.sound("death");
    this.rig.shatter(w.parts, dx, dz, 3);
    w.parts.burst(this.x, 0.8, this.z, { color: [this.tint, 0xeee4d2], count: 40, speed: 5, up: 7, size: 0.14, life: 1.6, glow: 0.8 });
    w.arcs.ring(this.x, this.z, 4, this.tint, 0.7);
    // With friends still up, this is only a nap.
    if (w.standing.length) w.say("One down.", 2);
    else w.io.run("died", { ...w.stats, depth: w.depth });
  }
  /** Back on their feet, between waves. */
  revive() {
    if (this.state !== "dead") return;
    this.hp = this.maxHp * 0.45;
    this.enter("move");
    this.safe = 2;
    this.squash.v += 9;
    const { w } = this;
    const f = w.standing.find((h) => h !== this);
    if (f) (this.x = f.x + 0.8), (this.z = f.z + 0.4), w.room.collide(this, this.r);
    this.y = w.room.ground(this.x, this.z);
    w.arcs.ring(this.x, this.z, 2.2, this.tint, 0.7, 2);
    w.sound("potion", this.x);
  }

  private enter(s: State) {
    this.state = s;
    this.t = 0;
  }

  private step3(): Step {
    return STYLES[this.weapon.kind].combo[this.combo]!;
  }

  private attack() {
    this.enter("attack");
    this.queued = false;
    this.struck = false;
    this.hits.clear();
    this.w.stats.swings++;
    // Aim at the pointer, then lean towards an enemy that is close to that line.
    const a = this.w.stage.pick(this.w.input.aimX, this.w.input.aimY);
    let yaw = Math.atan2(a.x - this.x, a.z - this.z);
    let best = 0.6;
    const reach = STYLES[this.weapon.kind].reach + 1.6;
    for (const e of this.w.enemies) {
      const d = Math.hypot(e.x - this.x, e.z - this.z);
      if (d > reach || e.dead) continue;
      const ey = Math.atan2(e.x - this.x, e.z - this.z);
      const off = Math.abs(angleDiff(yaw, ey)) + d * 0.05;
      if (off < best) (best = off), (yaw = ey);
    }
    this.yaw = yaw;
  }

  private startRoll(mx: number, mz: number) {
    if (this.rolls < 1) return;
    this.rolls--;
    this.enter("roll");
    const l = Math.hypot(mx, mz);
    this.rollX = l > 0.1 ? mx / l : Math.sin(this.yaw);
    this.rollZ = l > 0.1 ? mz / l : Math.cos(this.yaw);
    this.yaw = Math.atan2(this.rollX, this.rollZ);
    this.safe = Math.max(this.safe, ROLL.safe);
    this.combo = 0;
    this.squash.v -= 4;
    this.w.stats.rolls++;
    this.w.sound("roll", this.x);
    this.w.parts.burst(this.x, 0.1, this.z, { color: [0x9f9894, 0x857f7e], count: 9, speed: 2.5, up: 2, size: 0.13, life: 0.5, dirX: -this.rollX * 2, dirZ: -this.rollZ * 2 });
  }

  update(dt: number) {
    const { w } = this;
    const inp = w.input;
    this.t += dt;
    this.safe = Math.max(0, this.safe - dt);
    this.flash = damp(this.flash, 0, 14, dt);
    if (this.state === "dead") return;
    this.potion = Math.max(0, this.potion - dt);
    this.glut = Math.max(0, this.glut - dt * this.maxHp * 0.07);
    this.rolls = Math.min(this.maxRolls, this.rolls + dt / ROLL.refill);

    // Screen directions to world directions for the fixed camera.
    const k = Math.SQRT1_2;
    let mx = (inp.moveX - inp.moveY) * k;
    let mz = (-inp.moveX - inp.moveY) * k;
    const ml = Math.hypot(mx, mz);
    if (ml > 1) (mx /= ml), (mz /= ml);

    const press = (a: "attack" | "shoot" | "roll" | "potion") => inp.pressed.includes(a);
    const want = press("attack") || inp.down.includes("attack");
    if (press("potion")) this.drink();

    this.wantRoll = press("roll") ? 0.22 : this.wantRoll - dt;
    this.wantShot = press("shoot") ? 0.4 : this.wantShot - dt;
    // A roll cancels anything except another roll.
    if (this.wantRoll > 0 && this.state !== "roll") {
      this.wantRoll = 0;
      this.startRoll(mx, mz);
    }

    const top = SPEED * (1 + this.armor.speed);
    let tx = 0;
    let tz = 0;
    let grip = 14;

    if (this.state === "roll") {
      const p = this.t / ROLL.time;
      const s = ROLL.speed * (1 - ease.inQuad(p) * 0.72);
      this.vx = this.rollX * s;
      this.vz = this.rollZ * s;
      grip = 0;
      if (Math.random() < dt * 40) w.parts.burst(this.x, 0.1, this.z, { color: 0x8f8886, count: 1, speed: 0.8, up: 1.2, size: 0.12, life: 0.4 });
      if (press("attack")) this.queued = true;
      if (p >= 1) {
        this.squash.v += 4;
        this.enter("move");
        if (this.queued) this.attack();
      }
    } else if (this.state === "attack") {
      const s = this.step3();
      if (press("attack") && this.t > s.wind * 0.5) this.queued = true;
      const fx = Math.sin(this.yaw);
      const fz = Math.cos(this.yaw);
      if (this.t < s.wind) {
        tx = -fx * 0.8 + mx * 1.4;
        tz = -fz * 0.8 + mz * 1.4;
      } else if (this.t < s.wind + s.act) {
        if (!this.struck) {
          this.struck = true;
          this.vx = fx * s.lunge;
          this.vz = fz * s.lunge;
          this.strikeEffects(s);
        }
        grip = 5;
        swingHits(w, this, s, this.hits);
      } else {
        grip = 10;
        tx = mx * top * 0.35;
        tz = mz * top * 0.35;
        const over = this.t - s.wind - s.act;
        if (over > s.rec * 0.45 && (this.queued || want)) {
          this.combo = (this.combo + 1) % 3;
          this.attack();
        } else if (over > s.rec) {
          this.enter("move");
          this.combo = (this.combo + 1) % 3;
          this.comboIdle = 0.45;
        }
      }
    } else if (this.state === "shoot") {
      tx = mx * top * 0.4;
      tz = mz * top * 0.4;
      if (!this.struck && this.t > 0.13) {
        this.struck = true;
        w.shots.arrow(this.x, this.z, this.yaw, this.weapon.damage * 1.15);
        this.vx -= Math.sin(this.yaw) * 3;
        this.vz -= Math.cos(this.yaw) * 3;
        w.sound("arrow", this.x);
      }
      if (this.t > 0.32) this.enter("move");
    } else {
      tx = mx * top;
      tz = mz * top;
      this.comboIdle -= dt;
      if (this.comboIdle <= 0) this.combo = 0;
      if (ml > 0.1) this.yaw = turn(this.yaw, Math.atan2(mx, mz), 16, dt);
      if (want) this.attack();
      else if ((this.wantShot > 0 || inp.down.includes("shoot")) && this.arrows > 0) {
        this.wantShot = 0;
        this.arrows--;
        w.stats.shots++;
        this.struck = false;
        const a = w.stage.pick(inp.aimX, inp.aimY);
        this.yaw = Math.atan2(a.x - this.x, a.z - this.z);
        this.enter("shoot");
      }
    }

    if (grip > 0) {
      this.vx = damp(this.vx, tx, grip, dt);
      this.vz = damp(this.vz, tz, grip, dt);
    }
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    w.room.collide(this, this.r);
    this.speedNow = Math.hypot(this.vx, this.vz);
    if (this.speedNow > 3) w.room.trample(this, this.r, this.vx, this.vz);
    this.settle(dt);
  }

  /** Steps up smoothly, falls off ledges, and splashes in water. */
  private settle(dt: number) {
    const { w } = this;
    const g = w.room.ground(this.x, this.z);
    if (this.y > g + 0.02) {
      this.fall -= 26 * dt;
      this.y = Math.max(g, this.y + this.fall * dt);
      if (this.y === g && this.fall < -4) {
        this.squash.v -= 6;
        w.sound("hop", this.x, 0.7);
        w.parts.burst(this.x, 0.05, this.z, { color: [0x9f9894, 0x857f7e], count: 7, speed: 2.4, up: 1.6, size: 0.12, life: 0.4 });
      }
    } else {
      this.y = damp(this.y, g, 20, dt);
      this.fall = 0;
    }
    if (this.speedNow > 1 && w.room.wet(this.x, this.z) && Math.random() < dt * 26) {
      w.parts.burst(this.x, 0.35, this.z, { color: [0xbfe6f4, 0x7fc0dc], count: 2, speed: 1.8, up: 3, size: 0.09, life: 0.45, spread: 0.4 });
      if (Math.random() < 0.3) w.arcs.ring(this.x, this.z, 0.8, 0x9fd8ee, 0.5, 0.5, 0.38);
    }
  }

  private drink() {
    if (this.potion > 0 || this.hp >= this.maxHp) return;
    this.potion = POTION_COOLDOWN;
    this.heal(this.maxHp * 0.6);
    this.squash.v += 6;
    this.w.stats.potions++;
    this.w.sound("potion", this.x);
    this.w.arcs.ring(this.x, this.z, 1.8, 0x6fe36a, 0.6);
    this.w.parts.burst(this.x, 0.4, this.z, { color: [0x6fe36a, 0xb6ffb0], count: 22, speed: 1.4, up: 3.5, gravity: 1, size: 0.09, life: 1, glow: 1.5, spread: 0.8 });
  }

  private strikeEffects(s: Step) {
    const { w } = this;
    const st = STYLES[this.weapon.kind];
    const fast = this.weapon.kind === "choppers";
    const base = { x: this.x, z: this.z, y: 0.85, yaw: this.yaw, color: this.tint, inner: 0.75, outer: st.reach };
    w.sound(s.move === "slam" ? "swingbig" : "swing", this.x, 0.9, st.pitch * (1 + this.combo * 0.08));
    this.squash.v += 3;
    if (s.move === "right") w.arcs.slash({ ...base, from: -1.75, to: 1.35, tilt: 0.16, life: fast ? 0.2 : 0.27 });
    if (s.move === "left") w.arcs.slash({ ...base, from: 1.75, to: -1.35, tilt: -0.14, life: fast ? 0.2 : 0.27 });
    if (s.move === "spin") w.arcs.slash({ ...base, from: -1.4, to: 5.2, life: 0.36, outer: st.reach + 0.3, power: 1.5 });
    if (s.move === "slam") {
      w.arcs.slash({ ...base, y: 0.55, from: 2.5, to: -0.1, tilt: Math.PI / 2, power: 1.6, life: 0.3, outer: st.reach });
      const px = this.x + Math.sin(this.yaw) * 1.5;
      const pz = this.z + Math.cos(this.yaw) * 1.5;
      w.arcs.ring(px, pz, st.reach * 0.95, this.tint, 0.42);
      w.stage.shake(this.weapon.kind === "maul" ? 0.55 : 0.36);
      w.stage.zoom(0.45);
      w.stage.flash(px, this.y + 0.8, pz, this.tint, 12);
      w.sound("slam", px, this.weapon.kind === "maul" ? 1.2 : 0.85);
      w.parts.burst(px, 0.1, pz, { color: [0x8f8886, 0x746e70, 0x9f9894], count: 18, speed: 4.5, up: 5, size: 0.17, tile: Tile.rough });
    }
  }

  // ---- looks ----

  private buildRig() {
    const g = this.rig;
    const skin = 0xe8b58c;
    const bone = 0xeee4d2;
    g.bone("body", "root", 0, 0.62, 0);
    g.bone("torso", "body", 0, -0.04, 0);
    g.bone("neck", "torso", 0, 0.56, 0, [
      [0, 0, 0, 0.54, 0.15, 0.48, this.tint, Tile.cloth, 0.12],
      [0.1, -0.09, 0.24, 0.2, 0.2, 0.07, DARKER[this.slot % DARKER.length]!, Tile.cloth, 0.12],
    ]);
    g.bone("head", "neck", 0, 0.06, 0, [
      [0, 0.25, 0.02, 0.46, 0.42, 0.42, skin, Tile.skin],
      [0, 0.5, -0.02, 0.58, 0.12, 0.56, bone, Tile.cloth],
      [0, 0.25, -0.25, 0.58, 0.46, 0.1, bone, Tile.cloth],
      [0.27, 0.25, -0.02, 0.07, 0.46, 0.5, bone, Tile.cloth],
      [-0.27, 0.25, -0.02, 0.07, 0.46, 0.5, bone, Tile.cloth],
      [0, 0.45, 0.25, 0.58, 0.08, 0.06, 0xd8ccb6, Tile.cloth],
      [0.12, 0.25, 0.235, 0.09, 0.14, 0.02, 0x241a2c],
      [-0.12, 0.25, 0.235, 0.09, 0.14, 0.02, 0x241a2c],
      [0.14, 0.28, 0.246, 0.035, 0.05, 0.01, 0xffffff, 0, 0.4],
      [-0.1, 0.28, 0.246, 0.035, 0.05, 0.01, 0xffffff, 0, 0.4],
      [0.12, 0.36, 0.24, 0.12, 0.035, 0.02, 0x6d4527],
      [-0.12, 0.35, 0.24, 0.12, 0.035, 0.02, 0x6d4527],
      [0.12, 0.5, -0.1, 0.26, 0.125, 0.24, 0xcdbf9f, Tile.cloth],
      [-0.2, 0.3, -0.28, 0.2, 0.2, 0.06, 0x3f6a78, Tile.cloth],
    ]);
    for (const s of [1, -1]) {
      const n = s > 0 ? "L" : "R";
      g.bone(`arm${n}`, "torso", 0.4 * s, 0.46, 0, [
        [0, -0.12, 0, 0.21, 0.32, 0.23, 0x8d7b6c, Tile.cloth],
        [0, -0.33, 0, 0.19, 0.18, 0.2, 0x7a4f2e, Tile.cloth],
        [0, -0.45, 0, 0.17, 0.1, 0.18, skin, Tile.skin],
      ]);
      g.bone(`weapon${n}`, `arm${n}`, 0, -0.47, 0.02);
      g.bone(`leg${n}`, "root", 0.16 * s, 0.56, 0, [
        [0, -0.17, 0, 0.23, 0.36, 0.25, 0x4f4350, Tile.cloth],
        [0, -0.44, 0.03, 0.26, 0.24, 0.33, 0x6d4527, Tile.cloth],
      ]);
    }
    g.bone("bow", "armL", 0, -0.47, 0.05, [
      [0, 0, 0.1, 0.08, 0.36, 0.08, 0x7a4f2e, Tile.plank],
      [0, 0.28, 0.04, 0.07, 0.24, 0.07, 0x8a6240, Tile.plank],
      [0, -0.28, 0.04, 0.07, 0.24, 0.07, 0x8a6240, Tile.plank],
      [0, 0.43, -0.05, 0.06, 0.12, 0.06, this.tint, 0, 0.6],
      [0, -0.43, -0.05, 0.06, 0.12, 0.06, this.tint, 0, 0.6],
      [0, 0, -0.07, 0.02, 0.86, 0.02, 0xffffff, 0, 0.3],
    ]);
    this.dress();
    for (let i = 0; i < 6; i++) this.scarf.push(new Vector3(0, 1, 0));
  }

  private dress() {
    const c = this.armor.color;
    const plate = this.armor.rarity > 0 || this.armor !== RAGS;
    this.rig.get("torso").setBoxes([
      [0, 0.27, 0, 0.58, 0.5, 0.36, c, plate ? Tile.metal : Tile.cloth],
      [0, 0.02, 0, 0.64, 0.16, 0.42, c, Tile.cloth],
      [0, 0.1, 0, 0.62, 0.09, 0.4, 0x5c3b22, Tile.plank],
      [0, 0.1, 0.2, 0.13, 0.12, 0.04, 0xe0a848, Tile.metal, 0.15],
      [0.16, 0.36, 0.18, 0.18, 0.18, 0.02, 0x3f6a78, Tile.cloth],
      [-0.18, 0.24, 0.18, 0.15, 0.13, 0.02, 0x8a2433, Tile.cloth],
      [-0.1, 0.36, -0.18, 0.22, 0.2, 0.02, 0xb98a3c, Tile.cloth],
      ...(plate ? ([[0.36, 0.47, 0, 0.26, 0.14, 0.34, c, Tile.metal], [-0.36, 0.47, 0, 0.26, 0.14, 0.34, c, Tile.metal]] as const) : []),
    ]);
  }

  private pose(dt: number) {
    const g = this.rig;
    const run = clamp(this.speedNow / SPEED);
    this.stride += dt * (5 + this.speedNow * 2.1);
    const sw = Math.sin(this.stride);
    const time = this.w.time;
    const [body, torso, head, armR, armL, legR, legL, wr, wl, bow] = ["body", "torso", "head", "armR", "armL", "legR", "legL", "weaponR", "weaponL", "bow"].map((n) => g.get(n)) as [any, any, any, any, any, any, any, any, any, any];
    const rate = 1 - Math.exp(-24 * dt);
    const to = (o: { rotation: { x: number; y: number; z: number } }, x: number, y: number, z: number, k = rate) => {
      o.rotation.x += (x - o.rotation.x) * k;
      o.rotation.y += (y - o.rotation.y) * k;
      o.rotation.z += (z - o.rotation.z) * k;
    };
    body.rotation.x = 0;
    let bodyY = 0.62 + Math.abs(sw) * 0.07 * run + Math.sin(time * 2.6) * 0.012 * (1 - run);
    bow.visible = this.state === "shoot";
    wr.visible = this.state !== "shoot";
    wl.visible = this.state !== "shoot";

    // Lean into the direction of travel, relative to where we're facing.
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const forward = (this.vx * fx + this.vz * fz) / SPEED;
    const strafe = (this.vx * fz - this.vz * fx) / SPEED;
    this.lean = damp(this.lean, clamp(forward, -1, 1.4) * 0.2, 12, dt);
    this.side = damp(this.side, clamp(strafe, -1, 1) * -0.16, 12, dt);
    this.headLag.target = -this.lean * 0.7;
    this.headLag.step(dt);

    if (this.state === "attack") {
      const s = this.step3();
      const wind = clamp(this.t / s.wind);
      const act = clamp((this.t - s.wind) / (s.act * 1.25));
      const rec = clamp((this.t - s.wind - s.act * 1.25) / Math.max(0.05, s.rec));
      const go = this.t >= s.wind;
      const q = ease.outCubic(act);
      const settle = ease.inOut(rec) * 0.45;
      if (s.move === "right" || s.move === "left") {
        const m = s.move === "right" ? 1 : -1;
        const a = go ? lerp(-2.05, 1.55, q) : lerp(0, -2.05, ease.outCubic(wind));
        const arm = m > 0 ? armR : armL;
        const useL = this.weapon.kind === "choppers" && m < 0;
        const lead = useL ? armL : armR;
        // The sword hand swings on its own side; a left cut is a backhand.
        to(lead, -1.5 + settle, a * m * (useL ? 1 : m > 0 ? 1 : 0.95), 0.1 * m, go ? 1 : 0.55);
        const off = lead === armR ? armL : armR;
        to(off, 0.5, 0, lead === armR ? 0.7 : -0.7);
        to(useL ? wl : wr, 1.45, 0, 0, 0.7);
        to(torso, 0.12 + (go ? 0.1 : -0.08), a * m * 0.42, 0, go ? 0.8 : 0.5);
        void arm;
      } else if (s.move === "slam") {
        const up = ease.outBack(wind);
        const a = go ? lerp(-3.9, -0.55, ease.outQuint(act)) : lerp(-1.2, -3.9, up);
        to(armR, a, 0.18, -0.1, go ? 1 : 0.6);
        to(armL, a, -0.18, 0.1, go ? 1 : 0.6);
        to(wr, 1.25, 0.15, 0, 0.7);
        to(wl, 1.25, -0.15, 0, 0.7);
        to(torso, go ? lerp(-0.35, 0.62, q) * (1 - settle) : -0.35 * up, 0, 0, 0.8);
        bodyY += go ? (1 - q) * 0.34 - 0.1 * q * (1 - rec) : 0.34 * Math.sin(wind * Math.PI * 0.5);
      } else {
        body.rotation.y = go ? lerp(0.8, -Math.PI * 2, ease.outQuad(act)) * -1 : 0;
        to(armR, -1.5, -1.5, 0, 0.8);
        to(armL, -1.5, 1.5, 0, 0.8);
        to(wr, 1.5, 0, 0, 0.8);
        to(wl, 1.5, 0, 0, 0.8);
        to(torso, 0.15, 0, 0);
      }
      to(legR, 0.55, 0, 0);
      to(legL, -0.6, 0, 0);
    } else if (this.state === "roll") {
      const p = clamp(this.t / ROLL.time);
      body.rotation.x = ease.inOut(p) * Math.PI * 2;
      bodyY = 0.46 + Math.sin(p * Math.PI) * 0.22;
      const tuck = Math.sin(p * Math.PI);
      to(torso, 0.7 * tuck, 0, 0, 0.6);
      to(armR, -1.1, 0.5, 0, 0.6);
      to(armL, -1.1, -0.5, 0, 0.6);
      to(wr, 0.2, 0.5, 0, 0.6);
      to(wl, 0.2, -0.5, 0, 0.6);
      legR.rotation.x = body.rotation.x - 1.2 * tuck;
      legL.rotation.x = body.rotation.x - 0.9 * tuck;
    } else if (this.state === "shoot") {
      const pull = this.t < 0.13 ? this.t / 0.13 : Math.max(0, 1 - (this.t - 0.13) * 9);
      to(armL, -1.55, 0.25, 0, 0.7);
      to(armR, -1.5 + pull * 0.1, 0.55 - pull * 0.75, 0, 0.7);
      to(bow, 1.55, 0, 0, 0.8);
      to(torso, 0.02 - pull * 0.08, 0.25, 0);
      to(legR, 0.35, 0, 0);
      to(legL, -0.35, 0, 0);
    } else {
      body.rotation.y = 0;
      to(torso, this.lean + Math.sin(time * 2.6) * 0.02, sw * 0.14 * run, this.side);
      to(armR, lerp(-0.25, sw * 0.75 - 0.3, run), lerp(0, 0.1, run), -0.14);
      to(armL, lerp(0.08, -sw * 0.95, run), 0, 0.14);
      to(wr, lerp(-0.55, -0.35, run), lerp(0.25, 0, run), lerp(-0.1, 0.15, run));
      to(wl, lerp(-0.55, -0.35, run), lerp(-0.25, 0, run), 0);
      to(legR, -sw * 0.95 * run, 0, 0, 0.8);
      to(legL, sw * 0.95 * run, 0, 0, 0.8);
    }
    // Legs live on the root, so carry them through the roll.
    const rollLift = this.state === "roll" ? bodyY - 0.62 : 0;
    legR.position.y = legL.position.y = 0.56 + rollLift;
    body.position.y = bodyY;
    to(head, this.headLag.x - torso.rotation.x * 0.6, -torso.rotation.y * 0.75 + (this.state === "move" ? Math.sin(time * 0.9) * 0.12 * (1 - run) : 0), 0);
    this.squash.step(dt);
    g.squash(clamp(this.squash.x * 0.5, -0.32, 0.32));
    g.root.position.set(this.x, this.y, this.z);
    g.root.rotation.y = this.yaw;
  }

  draw(dt: number) {
    if (this.state === "dead") return;
    this.pose(dt);
    const { w } = this;
    const b = w.stage.live;
    const blink = this.safe > 0 && this.state !== "roll" && Math.floor(this.safe * 22) % 2 === 0;
    this.rig.draw(b, blink ? 0.35 : this.flash * 0.9);
    this.drawScarf(dt);
    w.stage.heroLight.position.set(this.x + 0.8, this.y + 3.2, this.z + 0.8);
  }

  private anchor = new Vector3();
  private m = new Matrix4();
  private drawScarf(dt: number) {
    const neck = this.rig.get("neck");
    this.anchor.set(-0.12, 0, -0.28).applyMatrix4(neck.matrixWorld);
    const s = this.scarf;
    const time = this.w.time;
    const bx = -Math.sin(this.yaw);
    const bz = -Math.cos(this.yaw);
    s[0]!.copy(this.anchor);
    if (s[1]!.distanceTo(s[0]!) > 3) for (const p of s) p.copy(this.anchor);
    const LEN = 0.17;
    for (let i = 1; i < s.length; i++) {
      const p = s[i]!;
      const prev = s[i - 1]!;
      p.y -= 1.5 * dt;
      p.x += bx * dt * 0.9 + Math.sin(time * 6 + i * 0.9) * dt * 0.35;
      p.z += bz * dt * 0.9 + Math.cos(time * 5 + i * 0.9) * dt * 0.35;
      const dx = p.x - prev.x;
      const dy = p.y - prev.y;
      const dz = p.z - prev.z;
      const l = Math.hypot(dx, dy, dz) || 1;
      p.set(prev.x + (dx / l) * LEN, Math.max(this.y + 0.12, prev.y + (dy / l) * LEN), prev.z + (dz / l) * LEN);
      this.m.lookAt(p, prev, UP);
      this.m.setPosition((p.x + prev.x) / 2, (p.y + prev.y) / 2, (p.z + prev.z) / 2);
      this.w.stage.live.add(this.m, 0, 0, 0, 0.2 - i * 0.008, 0.07, LEN * 1.25, rgb(i % 2 ? this.tint : DARKER[this.slot % DARKER.length]!), Tile.cloth, 0.22);
    }
  }
}
const UP = new Vector3(0, 1, 0);
