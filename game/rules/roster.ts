// Who shows up where. Every enemy kind is listed here with what it costs to field, and the first floor it appears on.
import type { World } from "../core/world.ts";
import { makeRng, type Rng } from "../core/math.ts";
import { Archivist } from "../enemies/bosses/archivist.ts";
import type { Boss } from "../enemies/bosses/boss.ts";
import { CrateKing } from "../enemies/bosses/crate-king.ts";
import { Furnace } from "../enemies/bosses/furnace.ts";
import { Gatekeeper } from "../enemies/bosses/gatekeeper.ts";
import { Beetle } from "../enemies/beetle.ts";
import { Crate } from "../enemies/crate.ts";
import type { Enemy } from "../enemies/enemy.ts";
import { Ghoul } from "../enemies/ghoul.ts";
import { Bat } from "../enemies/mobs/bat.ts";
import { Doorman } from "../enemies/mobs/doorman.ts";
import { Imp } from "../enemies/mobs/imp.ts";
import { Librarian } from "../enemies/mobs/librarian.ts";
import { Piker } from "../enemies/mobs/piker.ts";
import { Slime } from "../enemies/mobs/slime.ts";
import { Toad } from "../enemies/mobs/toad.ts";
import { Totem } from "../enemies/mobs/totem.ts";

/** Three floors of two rooms and a boss, and then The Maintainer. */
export const FLOOR = 3;
export const BOSS_ROOM = 10;
export const floorOf = (depth: number) => Math.min(2, Math.floor((depth - 1) / FLOOR));
export const isBossRoom = (depth: number) => depth === BOSS_ROOM || depth % FLOOR === 0;

export const KINDS = {
  ghoul: { make: Ghoul, cost: 2, floor: 0, most: 5 },
  crate: { make: Crate, cost: 2, floor: 0, most: 4 },
  beetle: { make: Beetle, cost: 3, floor: 0, most: 3 },
  bat: { make: Bat, cost: 1, floor: 0, most: 6 },
  piker: { make: Piker, cost: 2, floor: 0, most: 4 },
  imp: { make: Imp, cost: 3, floor: 0, most: 3 },
  slime: { make: Slime, cost: 3, floor: 1, most: 3 },
  doorman: { make: Doorman, cost: 4, floor: 1, most: 2 },
  librarian: { make: Librarian, cost: 4, floor: 1, most: 2 },
  totem: { make: Totem, cost: 4, floor: 1, most: 2 },
  toad: { make: Toad, cost: 4, floor: 2, most: 3 },
} as const;
export type Kind = keyof typeof KINDS;
export const makeEnemy = (w: World, kind: Kind, x: number, z: number): Enemy => new KINDS[kind].make(w, x, z);

/** Spends a budget on a mix of enemies. Each wave leans on two or three kinds, so it feels like a plan. */
export function draft(depth: number, wave: number, threat: number, r: Rng = Math.random): Kind[] {
  const floor = floorOf(depth);
  let budget = 7 + depth * 1.5 + wave * 2.5 + threat * 1.3;
  const pool = (Object.keys(KINDS) as Kind[]).filter((k) => KINDS[k].floor <= floor);
  const stars: Kind[] = [];
  while (stars.length < Math.min(pool.length, wave > 1 ? 4 : 3)) {
    // Newer kinds are more likely to be picked, so each floor feels different.
    const k = pool[Math.floor(r() * pool.length)]!;
    if (!stars.includes(k) && (KINDS[k].floor === floor || r() < 0.55)) stars.push(k);
  }
  const out: Kind[] = [];
  for (let n = 0; n < 60 && budget > 0 && out.length < 18; n++) {
    const k = stars[Math.floor(r() * stars.length)]!;
    if (out.filter((o) => o === k).length >= KINDS[k].most) continue;
    out.push(k);
    budget -= KINDS[k].cost;
  }
  return out;
}

const FLOOR_BOSSES: (new (w: World, x: number, z: number) => Boss)[] = [Gatekeeper, CrateKing, Archivist, Furnace];
/** A different line-up every run. */
export function floorBoss(w: World): Boss {
  const r = makeRng(w.io.seed + 77);
  const order = [...FLOOR_BOSSES];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return new order[floorOf(w.depth) % order.length]!(w, 0, -4.5);
}
