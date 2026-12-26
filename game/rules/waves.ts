// Runs one room: waves, bosses, the reward, and the walk through the gate.
import type { World } from "../core/world.ts";
import { Crate } from "../enemies/crate.ts";
import { Enemy } from "../enemies/enemy.ts";
import type { Boss } from "../enemies/bosses/boss.ts";
import { Maintainer } from "../enemies/maintainer.ts";
import { TRAIT_LIST, TRAITS } from "../enemies/traits.ts";
import { rollItem } from "../player/weapons.ts";
import { BOSS_ROOM, draft, floorBoss, isBossRoom, KINDS, makeEnemy, type Kind } from "./roster.ts";

export { BOSS_ROOM, type Kind } from "./roster.ts";
/** Kept for patches that make enemies themselves. */
export const make = Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.make])) as { [K in Kind]: (typeof KINDS)[K]["make"] };

/** Snapshots already used, so walking into the next room doesn't replay one. */
const used = new WeakSet<object>();

export class Waves {
  wave = 0;
  readonly waves: number;
  cleared = false;
  leaving = 0;
  private pending: { kind: Kind; at: number; elite: boolean }[] = [];
  private t = 0;
  private wait = 1.2;
  private paused = 0;
  boss: Maintainer | Boss | null = null;
  private metTraits = new Set<string>();
  /** For judging how hard the room was. */
  private before = { seconds: 0 };
  /** The lowest anyone's health has been in this room, from 0 to 1. */
  private closest = 1;
  private over = 0;
  private w: World;
  private next: () => void;
  constructor(w: World, next: () => void) {
    this.w = w;
    this.next = next;
    this.waves = 3;
    this.before = { seconds: w.stats.seconds };
    w.io.run("roomStarted", { depth: w.depth });
    if (w.io.flags.calm) return;
    if (isBossRoom(w.depth) && !w.io.flags.stress) {
      this.boss = w.depth === BOSS_ROOM ? new Maintainer(w, 0, -5.5) : floorBoss(w);
      w.enemies.push(this.boss);
      w.io.run("bossStarted", { depth: w.depth, last: w.depth === BOSS_ROOM ? 1 : 0, ...w.stats });
      if (w.depth === BOSS_ROOM) w.sound("bossup");
      return;
    }
    if (w.io.flags.stress) {
      this.stress(w.io.flags.stress);
      return;
    }
    if (this.carryOn()) return;
    const sleepers = w.depth === 1 ? 1 : 2;
    for (let i = 0; i < sleepers; i++) {
      const s = w.room.randomSpot(5);
      w.enemies.push(new Crate(w, s.x, s.z, true));
    }
  }
  /**
   * Between waves is a safe moment to sew something into the game, because nothing is happening.
   * Sends a snapshot that says which wave comes next, where the hero is, and what's on the floor.
   */
  private pause() {
    const { w } = this;
    for (const h of w.heroes) h.revive();
    const at = (n: number) => Math.round(n * 100) / 100;
    const drops = w.loot.drops.slice(-12).map((d) => ({ item: d.item, x: at(d.x), z: at(d.z) }));
    const coins = w.loot.bits.filter((b) => b.kind === "gold").length;
    w.io.save(JSON.stringify({ depth: w.depth, heat: w.heat, stats: w.stats, guests: w.heroes.slice(1).map((h) => h.pack()), hero: { ...w.hero.pack(), gold: w.hero.gold + coins }, wave: this.wave, x: at(w.hero.x), z: at(w.hero.z), drops }));
    w.io.run("waveCleared", { wave: this.wave, depth: w.depth });
  }
  /** Picks a room back up partway through. Returns false when starting it fresh. */
  private carryOn(): boolean {
    const { w } = this;
    if (!w.io.resume || used.has(w.io)) return false;
    used.add(w.io);
    try {
      const s = JSON.parse(w.io.resume);
      if (s.depth !== w.depth || !(s.wave > 0)) return false;
      this.wave = this.paused = Math.min(this.waves, s.wave);
      w.hero.x = s.x;
      w.hero.z = s.z;
      w.hero.vx = 0;
      w.hero.y = w.room.ground(s.x, s.z);
      w.stage.focus.set(s.x, w.hero.y, s.z);
      for (const d of s.drops ?? []) w.loot.item(d.item, d.x, d.z);
      return true;
    } catch {
      return false;
    }
  }

  /** Enemies still to beat, not counting ones that haven't given themselves away. */
  get left() {
    return this.pending.length + this.w.enemies.filter((e) => e.state !== "asleep").length;
  }
  private stress(n: number) {
    this.wave = this.waves;
    const kinds = Object.keys(KINDS) as Kind[];
    for (let i = 0; i < n; i++) this.spawn(kinds[i % kinds.length]!, false, 2);
  }
  private spawn(kind: Kind, elite: boolean, away = 4.5) {
    const s = this.w.room.randomSpot(away);
    const e: Enemy = makeEnemy(this.w, kind, s.x, s.z);
    if (elite) this.promote(e);
    this.w.enemies.push(e);
    this.w.sound("spawn", s.x, 0.5);
    this.w.arcs.ring(s.x, s.z, 1.3, elite ? 0xff6b52 : 0xd8dcff, 0.5, 1.2);
  }
  /** Gives an elite its trait, and has The Maintainer introduce it the first time you meet one. */
  private promote(e: Enemy) {
    const { w } = this;
    const pool = TRAIT_LIST.filter((q) => q !== "splitter" || e.constructor.name !== "Slime");
    const trait = pool[Math.floor(Math.random() * pool.length)]!;
    e.makeElite(trait);
    if (this.metTraits.has(trait)) return;
    this.metTraits.add(trait);
    w.say(TRAITS[trait].quip, 4);
  }
  private begin() {
    this.wave++;
    const d = this.w.depth;
    const { threat } = this.w;
    const list = draft(d, this.wave, threat);
    // Elites: one in the last wave to begin with, and more of them, sooner, as things heat up.
    const elites = Math.floor((this.wave === this.waves ? 1 : 0) + (d > 3 ? 1 : 0) * (this.wave > 1 ? 1 : 0) + threat / 3.5);
    this.pending = list.map((kind, i) => ({ kind, at: this.t + i * 0.24 + (i > 9 ? 3.5 : 0), elite: i < Math.min(elites, 4) }));
    this.w.io.run("waveStarted", { wave: this.wave, depth: d, ...this.w.stats });
    this.w.sound("wave");
  }
  step(dt: number) {
    const { w } = this;
    this.t += dt;
    if (!this.cleared) for (const h of w.heroes) this.closest = Math.min(this.closest, h.hp / h.maxHp);
    if (this.leaving > 0) {
      this.leaving -= dt;
      if (this.leaving <= 0) this.next();
      return;
    }
    if (w.io.flags.calm) return;
    if (this.boss) {
      // He's beaten once he's gone from the room, whatever a patch did to how dying works.
      if (this.over === 0 && !w.enemies.includes(this.boss)) {
        this.over = w.depth === BOSS_ROOM ? 2.6 : 1.4;
        w.bullets.clear();
        for (const e of [...w.enemies]) e.damage(9999, { dx: 0, dz: 1, knock: 4 });
        w.loot.gold(this.boss.x, this.boss.z, 40);
        w.sound("clear");
      } else if (this.over > 0 && w.standing.length) {
        this.over -= dt;
        if (this.over <= 0) {
          this.over = -1;
          if (w.depth === BOSS_ROOM) {
            this.cleared = true;
            w.io.run("won", { ...w.stats, depth: w.depth });
          } else this.reward();
        }
      }
      if (this.cleared) this.exit();
      return;
    }
    if (w.io.flags.stress) {
      const missing = w.io.flags.stress - w.enemies.length;
      for (let i = 0; i < Math.min(missing, 4); i++) this.spawn((Object.keys(KINDS) as Kind[])[Math.floor(Math.random() * Object.keys(KINDS).length)]!, false, 3);
      return;
    }
    while (this.pending.length && this.pending[0]!.at <= this.t) {
      const p = this.pending.shift()!;
      this.spawn(p.kind, p.elite);
    }
    if (!this.cleared && this.left === 0) {
      if (this.paused < this.wave && this.wave < this.waves) {
        this.paused = this.wave;
        this.pause();
      }
      this.wait -= dt;
      if (this.wait <= 0) {
        this.wait = 0.9;
        if (this.wave < this.waves) this.begin();
        else this.reward();
      }
    }
    if (this.cleared) this.exit();
  }
  private exit() {
    const { w } = this;
    if (!w.standing.some((h) => h.z <= w.room.gate.z - 1.6)) return;
    this.leaving = 0.55;
    w.stage.fadeTarget = 1;
    w.sound("gate", w.hero.x, 0.6, 1.4);
  }
  /** Easy rooms make the next ones harder. Close calls ease off. */
  private judge() {
    const { w } = this;
    // Judged by the closest call, not by damage taken: a build that heals everything back was never in trouble.
    const old = w.heat;
    // Somebody with a pile of patches gets no mercy. Somebody new gets a gentler climb.
    const keen = 0.35 + 0.65 * Math.min(1, w.io.threat / 3);
    const quick = w.stats.seconds - this.before.seconds < 60;
    if (this.closest > 0.6) w.heat += (quick ? 2 : 1.4) * keen;
    else if (this.closest > 0.35) w.heat += (quick ? 1.2 : 0.7) * keen;
    else if (this.closest < 0.12) w.heat -= 1.2;
    w.heat = Math.max(-1.5, Math.min(10, w.heat));
    if (w.heat > old && w.depth > 1) w.say(["Too easy? Noted.", "I'm seeing a trend. I don't care for it.", "Fine. I'll send the good ones."][Math.floor(Math.random() * 3)]!, 3);
  }
  private reward() {
    const { w } = this;
    this.cleared = true;
    this.judge();
    for (const h of w.heroes) h.revive();
    const boss = isBossRoom(w.depth);
    w.room.gateOpen = true;
    w.sound("clear");
    w.sound("gate", w.room.gate.x);
    w.stage.shake(0.3);
    const x = w.room.gate.x;
    const z = w.room.gate.z + 3.4;
    w.arcs.ring(x, z, 3, 0xffc52e, 0.8, 2);
    w.loot.gold(x, z, 14);
    w.loot.item(rollItem(w.rng, w.depth, boss ? 0.75 : 0.16 + w.depth * 0.015, w.io.lines), x - 1, z);
    w.loot.item(rollItem(w.rng, w.depth, boss ? 0.35 : 0.05, w.io.lines), x + 1, z);
    // A line that's been written once is worth finding again on later runs.
    const lines = w.io.lines;
    if (w.depth === 1 && lines.length && !w.hero.weapon.line) {
      let item = rollItem(w.rng, 2, 1);
      while (item.slot !== "weapon") item = rollItem(w.rng, 2, 1);
      const { id, text } = lines[Math.floor(w.rng() * lines.length)]!;
      w.loot.item({ ...item, line: { id, text } }, x, z + 1);
    }
    // A set amount, past the healing limit: it's a rest, not a potion.
    for (const h of w.heroes) h.hp = Math.min(h.maxHp, h.hp + h.maxHp * (boss ? 0.5 : 0.18));
    // Everyone gets something, so nobody has to fight over it.
    for (let i = 1; i < w.heroes.length; i++) w.loot.item(rollItem(w.rng, w.depth, boss ? 0.5 : 0.12, w.io.lines), x - 1 + i, z + 1.6);
    w.io.run("roomCleared", { ...w.stats, depth: w.depth });
  }
}
