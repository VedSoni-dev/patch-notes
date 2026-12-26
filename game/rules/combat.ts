// How the player's weapon connects with things.
import { angleDiff } from "../core/math.ts";
import type { World } from "../core/world.ts";
import type { Enemy } from "../enemies/enemy.ts";
import { STYLES, type Step } from "../player/weapons.ts";
import type { Hero } from "../player/hero.ts";

export function strike(w: World, e: Enemy, base: number, dx: number, dz: number, knock: number, heavy: boolean) {
  const perks = w.hero.weapon.perks;
  const crit = Math.random() < (perks.includes("crit") ? 0.25 : 0.06);
  const amount = base * (crit ? 2 : 1) * (0.92 + Math.random() * 0.16);
  if (perks.includes("ember")) e.burn = 2.6;
  if (perks.includes("frost")) {
    e.chill = 1.8;
    w.parts.burst(e.x, 0.8, e.z, { color: [0x9fe0ff, 0xe6fbff], count: 5, speed: 2, up: 3, size: 0.1, glow: 1 });
  }
  const wasAlive = !e.dead;
  e.damage(amount, { dx, dz, knock, crit, heavy });
  w.hitstop(heavy ? 0.085 : crit ? 0.075 : 0.042);
  w.stage.shake(heavy ? 0.3 : 0.15, dx, dz);
  w.sound(crit ? "crit" : heavy ? "hitbig" : "hit", e.x);
  w.stage.flash(e.x - dx * 0.4, e.y + 1, e.z - dz * 0.4, 0xfff0b0, heavy ? 8 : 4, 0.12);
  w.parts.burst(e.x - dx * e.r, 0.8, e.z - dz * e.r, { color: [0xffffff, 0xe6f22e], count: heavy ? 12 : 7, speed: 5, up: 3, size: 0.09, life: 0.3, glow: 1.3, gravity: 6, dirX: dx * 4, dirZ: dz * 4 });
  if (wasAlive && e.dead && perks.includes("leech")) w.hero.heal(4);
}

/** Called every frame of the active part of a swing. `done` stops double hits. */
export function swingHits(w: World, h: Hero, s: Step, done: Set<object>) {
  const st = STYLES[h.weapon.kind];
  const base = h.weapon.damage * s.mul;
  const slam = s.move === "slam";
  const heavy = slam || s.move === "spin";
  const ox = h.x + (slam ? Math.sin(h.yaw) * 1.4 : 0);
  const oz = h.z + (slam ? Math.cos(h.yaw) * 1.4 : 0);
  const reach = slam ? st.reach * 0.85 : st.reach;
  const wide = heavy ? Math.PI : 1.35;
  const inside = (x: number, z: number, r: number) => {
    const d = Math.hypot(x - ox, z - oz);
    return d < reach + r && (d < 0.7 || Math.abs(angleDiff(h.yaw, Math.atan2(x - ox, z - oz))) < wide);
  };
  const first = done.size === 0;
  for (const e of [...w.enemies]) {
    if (e.dead || e.risen < 1 || done.has(e) || Math.abs(e.y - h.y) > 1.7 || !inside(e.x, e.z, e.r)) continue;
    done.add(e);
    let dx = e.x - h.x;
    let dz = e.z - h.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    strike(w, e, base, dx, dz, st.knock * (heavy ? 1.5 : 1), heavy);
  }
  for (const p of [...w.room.props]) {
    if (!inside(p.x, p.z, p.r)) continue;
    const l = Math.hypot(p.x - h.x, p.z - h.z) || 1;
    w.room.breakProp(p, (p.x - h.x) / l, (p.z - h.z) / l);
    if (!p.fragile) w.hitstop(0.03);
  }
  for (const g of w.room.gadgets) {
    if (!g.reach || done.has(g) || !inside(g.x, g.z, g.reach)) continue;
    done.add(g);
    const l = Math.hypot(g.x - h.x, g.z - h.z) || 1;
    g.hit((g.x - h.x) / l, (g.z - h.z) / l, heavy);
  }
  if (first && slam && h.weapon.perks.includes("echo")) w.shots.echo(ox, oz, base * 0.6);
}
