// Plays one short scene on a loop, inside a real room of the player's current game.
import type { World } from "../game/core/world.ts";
import type { Enemy } from "../game/enemies/enemy.ts";
import { createGame } from "../game/main.ts";
import type { Hero } from "../game/player/hero.ts";
import { makeEnemy, type Kind } from "../game/rules/roster.ts";
import type { InputState } from "../protocol/messages.ts";
import type { Game, GameIO } from "./api.ts";
import { options } from "./options.ts";

export interface Scene {
  w: World;
  hero: Hero;
  /** Seconds since this loop began. */
  t: number;
  spawn(kind: Kind, dx: number, dz: number): Enemy;
  /** True on the one frame when `t` passes `time`. */
  at(time: number): boolean;
  /** Makes the hero attack towards a point. */
  swing(x: number, z: number): void;
  /** Scratch space, emptied every loop. */
  mem: Record<string, any>;
}
export interface Preview {
  seconds: number;
  start(s: Scene): void;
  step(s: Scene, dt: number): void;
}

const idle = (): InputState => ({ moveX: 0, moveY: 0, aimX: 0, aimY: 0, down: [], pressed: [] });

/** Puts the hero in the middle of an empty, open bit of floor. */
export function clearStage(w: World) {
  w.enemies.length = 0;
  w.shots.clear();
  w.bullets.clear();
  w.parts.list.length = 0;
  w.loot.bits.length = 0;
  w.loot.drops.length = 0;
  const h = w.hero;
  h.x = -0.5;
  h.z = -0.5;
  h.y = w.room.ground(h.x, h.z);
  h.vx = h.vz = 0;
  h.yaw = Math.PI * 0.75;
  h.hp = h.maxHp;
  h.potion = 0;
  h.arrows = Math.max(12, h.arrows);
  h.rolls = h.maxRolls;
  h.state = "move";
  h.t = 0;
  h.safe = 0;
}
export function spawnPuppet(w: World, kind: Kind, dx: number, dz: number): Enemy {
  const e = makeEnemy(w, kind, w.hero.x + dx, w.hero.z + dz);
  e.risen = 1;
  e.puppet = true;
  w.enemies.push(e);
  return e;
}

export function createPreview(io: GameIO & { pick?: number }): Game {
  const game = createGame({ ...io, seed: 12, flags: { ...io.flags, calm: true, god: true }, resume: null, threat: 0, sound: () => {}, run: () => {}, save: () => {} });
  const w = game.world;
  const show = options[io.pick ?? 0];
  // Tall narrow cards need the camera further back to fit the hero and a victim side by side.
  const frame = (width: number, height: number) => (w.stage.distance = width < height ? 13.5 : 11);
  frame(io.width, io.height);
  w.stage.fade = w.stage.fadeTarget = 0;
  let input = idle();
  let before = 0;
  const s: Scene = {
    w, hero: w.hero, t: 0, mem: {},
    spawn: (kind, dx, dz) => spawnPuppet(w, kind, dx, dz),
    at: (time) => before < time && s.t >= time,
    swing(x, z) {
      const p = w.stage.project(x, w.hero.y + 0.7, z);
      input = { ...idle(), aimX: p.x, aimY: p.y, pressed: ["attack"] };
    },
  };
  const begin = () => {
    clearStage(w);
    s.t = before = 0;
    s.mem = {};
    show?.start(s);
  };
  begin();
  // Between the hero and wherever the action is, which is to the right of the screen.
  const look = { x: w.hero.x + 1, y: w.hero.y + 0.4, z: w.hero.z - 0.75 };
  w.stage.focus.set(look.x, look.y, look.z);
  return {
    ...game,
    step(dt) {
      before = s.t;
      s.t += dt;
      show?.step(s, dt);
      game.step(dt, input);
      input.pressed.length = 0;
      if (s.t >= Math.min(6, Math.max(1, show?.seconds ?? 2))) begin();
    },
    draw(dt) {
      w.input = idle();
      w.stage.focus.set(look.x, look.y, look.z);
      game.draw(dt);
    },
  };
}
