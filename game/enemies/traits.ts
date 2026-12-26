// Traits for elites. Each one punishes a different way of being overpowered, and each has an answer.
import { rgb } from "../gfx/batch.ts";
import type { World } from "../core/world.ts";
import type { Enemy } from "./enemy.ts";

export type Trait = "plated" | "swift" | "volatile" | "warden" | "splitter" | "leech";
export const TRAITS: Record<Trait, { color: number; name: string; quip: string }> = {
  plated: { color: 0xc9d2e0, name: "Plated", quip: "This one's plated. No single hit gets through. Pace yourself." },
  swift: { color: 0x8dff9a, name: "Swift", quip: "I gave this one coffee." },
  volatile: { color: 0xff8a3c, name: "Volatile", quip: "Don't stand near that one when it goes." },
  warden: { color: 0x6fb8ff, name: "Warden", quip: "He covers the others. I'd start with him." },
  splitter: { color: 0xd58cff, name: "Splitter", quip: "Two for one. You're welcome." },
  leech: { color: 0xff5a7a, name: "Leech", quip: "It heals when it hits you. So don't get hit." },
};
export const TRAIT_LIST = Object.keys(TRAITS) as Trait[];

/** How far a warden's cover reaches. */
export const WARD = 4.2;
export const guarded = (w: World, e: Enemy) => w.enemies.some((o) => o !== e && !o.dead && o.trait === "warden" && Math.hypot(o.x - e.x, o.z - e.z) < WARD);

/** Drawn on top of the elite's own look, so you can tell which kind it is at a glance. */
export function drawTrait(w: World, e: Enemy) {
  if (!e.trait) return;
  const b = w.stage.live;
  const c = rgb(TRAITS[e.trait].color);
  const t = w.time;
  const r = e.r + 0.5;
  const top = e.y + e.height * 1.28 + 0.75;
  if (e.trait === "plated") for (let i = 0; i < 4; i++) {
    const a = t * 0.9 + (i / 4) * Math.PI * 2;
    b.box(e.x + Math.sin(a) * r, e.y + e.height * 0.6, e.z + Math.cos(a) * r, 0.36, 0.62, 0.36, c, 4, 0.2);
  }
  else if (e.trait === "warden") {
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2 + t * 0.4;
      const x = e.x + Math.sin(a) * WARD;
      const z = e.z + Math.cos(a) * WARD;
      if (!w.room.isVoid(x, z)) b.box(x, w.room.ground(x, z) + 0.08, z, 0.22, 0.05, 0.22, c, 0, 1);
    }
    for (const o of w.enemies) {
      if (o === e || o.dead || Math.hypot(o.x - e.x, o.z - e.z) > WARD) continue;
      for (let i = 1; i < 7; i++) {
        const p = (i / 7 + t * 0.8) % 1;
        b.box(e.x + (o.x - e.x) * p, e.y + e.height + Math.sin(p * Math.PI) * 0.5, e.z + (o.z - e.z) * p, 0.1, 0.1, 0.1, c, 0, 1.4);
      }
    }
  } else if (e.trait === "volatile") {
    const s = 0.24 + 0.1 * Math.sin(t * 13);
    b.box(e.x, top, e.z, s, s, s, c, 0, 1.6);
    if (Math.random() < 0.2) w.parts.burst(e.x, e.height, e.z, { color: 0xff8a3c, count: 1, speed: 0.6, up: 2, gravity: -1, size: 0.09, life: 0.6, glow: 1.8 });
  } else if (e.trait === "swift") {
    if (Math.random() < 0.5) w.parts.burst(e.x, 0.3, e.z, { color: TRAITS.swift.color, count: 1, speed: 0.3, up: 0.5, gravity: 0, size: 0.1, life: 0.35, glow: 1.2, spread: 0.6 });
  } else if (e.trait === "splitter") for (const s of [-1, 1]) b.box(e.x + s * (0.22 + 0.08 * Math.sin(t * 5)), top, e.z, 0.2, 0.2, 0.2, c, 0, 1.4);
  else for (const [x, y] of [[-0.1, 0], [0.1, 0], [0, -0.12]] as const) b.box(e.x + x, top + y, e.z, 0.16, 0.16, 0.16, c, 0, 1.4);
}
