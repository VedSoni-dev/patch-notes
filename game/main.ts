// Entry point. Builds the world, then steps and draws it.
import type { Game, GameIO, Observation } from "../runtime/api.ts";
import type { HudState, InputState } from "../protocol/messages.ts";
import { gentle } from "./core/gentle.ts";
import { damp } from "./core/math.ts";
import { World } from "./core/world.ts";
import { Loot } from "./loot/loot.ts";
import { Hero, POTION_COOLDOWN } from "./player/hero.ts";
import { card, score } from "./player/weapons.ts";
import { Room } from "./rooms/room.ts";
import { Shots } from "./rules/shots.ts";
import { BOSS_ROOM, isBossRoom } from "./rules/roster.ts";
import { Waves } from "./rules/waves.ts";

export function createGame(io: GameIO): Game {
  const w = new World(io);
  let waves: Waves;
  w.depth = Math.max(1, Math.floor(io.flags.room));
  w.hero = new Hero(w);
  w.heroes = [w.hero];
  w.shots = new Shots(w);

  /** Puts a line that has just been written onto the weapon it was written for. */
  const inscribe = (h: Hero) => {
    const line = h.weapon.uid && io.lines.find((l) => l.uid === h.weapon.uid);
    if (line) h.weapon = { ...h.weapon, line: { id: line.id, text: line.text } };
  };
  /** What friends were carrying, when a run is picked back up. */
  const guests: ReturnType<Hero["pack"]>[] = [];
  // Carry on a run that was interrupted to sew something in.
  if (io.resume) {
    try {
      const s = JSON.parse(io.resume);
      w.depth = s.depth;
      w.heat = Number(s.heat) || 0;
      Object.assign(w.stats, s.stats);
      w.hero.unpack(s.hero);
      if (Array.isArray(s.guests)) guests.push(...s.guests);
      inscribe(w.hero);
    } catch {
      w.depth = 1; // An unreadable snapshot just means a fresh run.
    }
  }

  /** Coming in over the bridge, side by side. */
  const place = (h: Hero, i: number) => {
    h.x = 9.5;
    h.z = -0.5 + [0, 0.9, -0.9, 0][i]!;
    h.y = 0;
    h.vx = -7;
    h.vz = 0;
    h.yaw = -Math.PI / 2;
    h.revive();
  };
  /** Matches the number of heroes to the number of players. */
  const seat = (n: number) => {
    while (w.heroes.length > n) w.heroes.pop();
    while (w.heroes.length < n) {
      const h = new Hero(w, w.heroes.length);
      w.heroes.push(h);
      if (guests[h.slot - 1]) h.unpack(guests[h.slot - 1]!), inscribe(h);
      h.x = w.heroes[0]!.x + 0.7 * h.slot;
      h.z = w.heroes[0]!.z;
      w.room.collide(h, h.r);
      h.y = w.room.ground(h.x, h.z);
      w.arcs.ring(h.x, h.z, 2, h.tint, 0.6, 2);
    }
  };

  const enterRoom = () => {
    w.hero = w.heroes[0]!;
    w.enemies = [];
    w.bullets.clear();
    w.shots.clear();
    w.parts.list = [];
    w.loot = new Loot(w);
    w.room = new Room(w, io.seed + w.depth * 7919, isBossRoom(w.depth));
    w.heroes.forEach((h, i) => place(h, i));
        w.stage.focus.set(5, 0, 0);
    w.stage.fade = 1;
    w.stage.fadeTarget = 0;
    io.save(JSON.stringify({ depth: w.depth, heat: w.heat, stats: w.stats, guests: w.heroes.slice(1).map((h) => h.pack()), hero: w.hero.pack() }));
    waves = new Waves(w, () => {
      w.depth++;
      enterRoom();
    });
  };
  enterRoom();

  /** Keeps bodies from standing inside each other. */
  const separate = () => {
    const list = w.enemies;
    for (let i = 0; i < list.length; i++) {
      const a = list[i]!;
      if (a.risen < 1) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j]!;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const min = a.r + b.r;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 < 1e-6 || b.risen < 1 || Math.abs(a.y - b.y) > 1) continue;
        const d = Math.sqrt(d2);
        const push = (min - d) / d / (a.mass + b.mass);
        a.x -= dx * push * b.mass;
        a.z -= dz * push * b.mass;
        b.x += dx * push * a.mass;
        b.z += dz * push * a.mass;
      }
      for (const h of w.heroes) {
        if (h.state === "roll" || h.state === "dead" || Math.abs(a.y - h.y) > 1) continue;
        const dx = h.x - a.x;
        const dz = h.z - a.z;
        const d = Math.hypot(dx, dz) || 1;
        const min = a.r + h.r;
        if (d < min) {
          h.x += (dx / d) * (min - d) * 0.7;
          h.z += (dz / d) * (min - d) * 0.7;
        }
      }
    }
    for (const h of w.heroes) w.room.collide(h, h.r);
  };

  return {
    world: w,
    step(dt: number, input: InputState, others: InputState[] = []) {
      if (w.heroes.length !== others.length + 1) seat(others.length + 1);
      const controls = [input, ...others];
      /** Runs something once for each hero, with `w.hero` and `w.input` set to theirs. */
      const each = (go: (h: Hero) => void) => {
        for (const h of [...w.heroes]) {
          w.hero = h;
          w.input = controls[h.slot] ?? input;
          go(h);
        }
        // Everything else sees the host's hero, or whoever is still up.
        w.hero = w.heroes[0]!.state === "dead" ? w.standing[0] ?? w.heroes[0]! : w.heroes[0]!;
        w.input = controls[w.hero.slot] ?? input;
      };
      each(() => {});
      // Hit-stop: the world crawls for a few frames, but input is still heard.
      if (w.stop > 0) {
        w.stop -= dt;
        dt *= 0.06;
      }
      if (w.hero.state === "dead" && w.hero.t < 1.2) dt *= 0.35;
      w.time += dt;
      if (w.standing.length) w.stats.seconds += dt;
      w.speech.left -= dt;
      w.bullets.step(dt);
      each((h) => h.update(dt));
      const lead = w.hero;
      for (const e of w.enemies) {
        w.hero = w.closest(e.x, e.z);
        e.update(dt);
      }
      w.hero = lead;
      separate();
      w.shots.step(dt);
      w.loot.step(dt);
      each((h) => (w.loot.reach(), w.room.reach(h)));
      w.enemies = w.enemies.filter((e) => !e.dead);
      w.room.step(dt);
      w.parts.step(dt);
      w.arcs.step(dt);
      w.numbers.step(dt);
      waves.step(dt);
    },

    draw(real: number) {
      const dt = w.stop > 0 ? real * 0.06 : real;
      const { stage, hero } = w;
      const up = w.standing;
      const look = stage.pick(w.input?.aimX ?? 0, w.input?.aimY ?? 0);
      const lead = hero.state === "dead" ? 0 : gentle.on ? 0.03 : 0.13;
      const boss = waves.boss && !waves.boss.dead ? waves.boss : null;
      // With friends, frame everyone.
      const mid = up.length > 1 ? { x: up.reduce((n, h) => n + h.x, 0) / up.length, y: hero.y, z: up.reduce((n, h) => n + h.z, 0) / up.length } : null;
      const spread = mid ? Math.max(...up.map((h) => Math.hypot(h.x - mid.x, h.z - mid.z))) : 0;
      stage.distance = damp(stage.distance, Math.max(boss ? 31 : 23.5, mid ? 21 + spread * 2.1 : 0), 2, real);
      // In the boss fight, keep both of them in the picture, with room above for his head.
      if (boss) stage.follow(hero.x + (boss.x - hero.x) * 0.38 - 1.1, hero.y, hero.z + (boss.z - hero.z) * 0.38 - 1.1, real);
      else if (mid) stage.follow(mid.x, mid.y, mid.z, real);
      else stage.follow(hero.x + (look.x - hero.x) * lead, hero.y, hero.z + (look.z - hero.z) * lead, real);
      stage.live.begin();
      w.room.draw(stage.live);
      w.bullets.draw();
      for (const h of w.heroes) h.draw(dt);
      for (const e of w.enemies) {
        w.hero = w.closest(e.x, e.z);
        e.draw(dt);
      }
      w.hero = hero;
      w.loot.draw();
      w.shots.draw();
      w.parts.draw(stage.live);
      w.numbers.draw(stage.live, stage);
      stage.live.end();
      stage.render(real);
    },

    hud(slot = 0): HudState {
      const h = w.heroes[slot] ?? w.hero;
      const near = w.loot.nearBy.get(h);
      const mine = near?.item.slot === "armor" ? h.armor : h.weapon;
      return {
        hp: h.hp,
        maxHp: h.maxHp,
        gold: h.gold,
        arrows: h.arrows,
        potion: 1 - h.potion / POTION_COOLDOWN,
        roll: h.rolls,
        rollMax: h.maxRolls,
        depth: w.depth,
        threat: w.threat,
        wave: waves.boss ? waves.waves : waves.wave,
        waves: waves.waves,
        left: waves.left,
        weapon: card(h.weapon),
        armor: card(h.armor),
        prompt: near ? card(near.item, mine) : null,
        hint: w.room.hintFor(h) || (waves.cleared && w.depth < BOSS_ROOM ? "The gate is open" : ""),
        boss: waves.boss && !waves.boss.dead ? { name: waves.boss.title, hp: waves.boss.hp, maxHp: waves.boss.maxHp } : null,
        speech: w.speech.left > 0 ? w.speech.text : "",
        buffs: [],
      };
    },

    resize: (a, b, c) => w.stage.resize(a, b, c),
    entities: () => w.enemies.length + w.parts.list.length + w.loot.bits.length + w.loot.drops.length + w.shots.count + w.bullets.list.length,

    observe(): Observation {
      const h = w.hero;
      const near = w.loot.nearBy.get(h);
      const better = !!near && score(near.item) > score(near.item.slot === "weapon" ? h.weapon : h.armor) * 1.03 + 1;
      const drop = w.loot.drops.find((d) => score(d.item) > score(d.item.slot === "weapon" ? h.weapon : h.armor) * 1.03 + 1);
      const g = w.room.gate;
      const goal = !waves.cleared || w.depth === BOSS_ROOM ? { x: 0, z: 0 } : drop ? { x: drop.x, z: drop.z } : Math.abs(h.x - g.x) > 0.8 ? { x: g.x, z: g.z + 1.5 } : { x: g.x, z: g.z - 4 };
      return {
        player: { x: h.x, z: h.z, hp: h.hp, maxHp: h.maxHp, dead: h.state === "dead" },
        threats: w.enemies.filter((e) => e.state !== "asleep" && e.risen >= 1).map((e) => {
          // Aim for the near side of anything big.
          const d = Math.hypot(e.x - h.x, e.z - h.z) || 1;
          const k = Math.max(0, e.r - 0.45) / d;
          return { x: e.x + (h.x - e.x) * k, z: e.z + (h.z - e.z) * k, winding: e.winding || e.state === "charge" };
        }),
        bullets: w.bullets.list.filter((b) => Math.hypot(b.x - h.x, b.z - h.z) < 2.6).map((b) => ({ x: b.x, z: b.z, dx: Math.sin(b.yaw), dz: Math.cos(b.yaw) })),
        goal,
        promptIsBetter: better,
        toScreen: (x, z) => w.stage.project(x, w.hero.y + 0.7, z),
        toMove: (dx, dz) => {
          if (Math.hypot(dx, dz) > 1.8 && !w.room.clear(h.x, h.z, h.x + dx, h.z + dz)) ({ x: dx, z: dz } = w.room.route(h.x, h.z, h.x + dx, h.z + dz));
          return { x: (dx - dz) * Math.SQRT1_2, y: (-dx - dz) * Math.SQRT1_2 };
        },
      };
    },
  };
}
