import { range } from "../../core/math.ts";
import { Tile } from "../../gfx/atlas.ts";
import { rgb } from "../../gfx/batch.ts";
import { Belts, falls, FoundryLever, Press, Scenery } from "../gadgets.ts";
import { GATE, H, W } from "../layout.ts";
import { Plan } from "../plan.ts";
import type { RoomKind } from "./kind.ts";

/** A production line. You, and everyone else, are the product. */
export const foundry: RoomKind = {
  id: "foundry",
  name: "The Press Line",
  tip: "Belts carry you under the presses. The lever drops them all at once.",
  look: {
    stone: 0x6a6470, stoneDark: 0x3f3a46, path: 0x5a5560, cobble: 0x4e4a56, chisel: 0xc8902a, wild: 0x4a4450, wildTile: "dirt", moss: 0x8a5a2a, blade: 0xffa040, leaf: 0x9a6a2a,
    log: 0x4a4650, logEnd: 0xc8702a, timber: 0x5a5058, cloth: 0xe8a02a, trim: 0x2a262e, wall: [Tile.metal, Tile.grate, Tile.metal], lamp: 0xff8a30, plain: true,
    mood: { sky: 0x1a0a08, deep: 0xb83a0a, sun: 0xffd0a0, fill: 0x8088a8, ground: 0x9a4a1c }, shaft: 0xff8a48,
  },
  layout(seed) {
    const p = new Plan(seed);
    p.rect(1, 1, 20, 17, 0, "grate");
    p.each((i, j) => {
      if (i + j > 33 || (i > 18 && j < 3) || (i < 3 && j > 15)) p.hole(i, j);
    });
    p.rect(0, 1, 2, 5, 0.5, "chisel");
    p.rect(0, 12, 2, 14, 0.5, "chisel");
    // Vents down to the fire.
    for (const [i, j] of [[8, 8], [8, 11], [13, 11], [2, 9]] as const) p.hole(i, j), p.hole(i, j + 1);
    p.each((i, j) => {
      if (belt(i, j)) p.set(i, j, 0, "belt");
    });
    return p.finish("grate", 18, 3);
  },
  furnish(room, d, b) {
    const { r, w } = room;
    const cells: { i: number; j: number; dx: number; dz: number }[] = [];
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const k = belt(i, j);
        if (k && room.groundAt(room.cx(i), room.cz(j)) === "belt") cells.push({ i, j, dx: k[0], dz: k[1] });
      }
    const belts = new Belts(w, cells);
    room.add(belts);
    [[10, 5], [5, 10], [11, 15]].forEach(([i, j], n) => room.add(new Press(w, room.cx(i!) + 0.5, room.cz(j!) + 0.5, n * 1.55)));
    room.add(new FoundryLever(w, room.cx(10) + 0.5, room.cz(10), belts));
    // Smokestacks and pipework across the walls, with metal pouring between them.
    for (const i of [1, 5, 9]) {
      for (let y = 0; y < 8; y++) b.box(room.cx(i), y + 0.5, -H / 2 + 0.25, 0.9, 1, 0.9, rgb(y % 3 === 2 ? 0xc8702a : 0x5a5560), Tile.metal);
      b.box(room.cx(i), 8.3, -H / 2 + 0.25, 1.2, 0.5, 1.2, rgb(0x3f3a46), Tile.metal);
    }
    for (const y of [2.2, 3.1, 5]) b.box(-W / 2 + 0.3, y, 0, 0.36, 0.36, 18, rgb(y === 3.1 ? 0xc8702a : 0x7a7584), Tile.metal);
    for (let j = 1; j < 19; j += 4) b.box(-W / 2 + 0.34, 3, room.cz(j), 0.5, 3.4, 0.5, rgb(0x46414c), Tile.metal);
    for (let k = 0; k < 9; k++) b.box(k * 0.7 - 11, 5.9, -H / 2 + 0.1, 0.36, 0.7, 0.1, rgb(k % 2 ? 0xe8b02e : 0x2a262e));
    // A furnace with its mouth open.
    const fz = room.cz(9) - 0.5;
    b.box(-W / 2 + 0.1, 2, fz, 0.8, 4, 5, rgb(0x3a343e), Tile.metal);
    b.box(-W / 2 + 0.5, 1.3, fz, 0.12, 2, 3, rgb(0xff6a14), Tile.lava, 1.3);
    for (let k = 0; k < 6; k++) b.box(-W / 2 + 0.6, 0.6 + k * 0.32, fz, 0.1, 0.09, 3.2, rgb(0x2a262e), Tile.metal);
    b.box(-W / 2 + 0.55, 2.5, fz, 0.3, 0.36, 3.6, rgb(0xc8702a), Tile.metal);
    d.lamps.push({ x: -W / 2 + 1.4, y: 1.4, z: fz, flame: false, seed: 1 }, { x: room.cx(7), y: 2, z: -H / 2 + 1.4, flame: false, seed: 2 }, { x: room.cx(3), y: 2, z: -H / 2 + 1.4, flame: false, seed: 3 });
    // Gears on the wall that actually turn.
    room.add(new Scenery(w, (q, t) => {
      for (const i of [3, 7]) falls(q, t, room.cx(i), -H / 2 + 0.3, 6.5, 0, 1.1, false, 0xff6a14, 0xffd257, 0.9);
      for (const [y, z, s, v] of [[5.6, -6.6, 1.6, 0.5], [5, -4.3, 1, -0.8], [5.4, 6.5, 1.8, 0.4], [5.8, 3.9, 1.1, -0.66]] as const)
        for (let k = 0; k < 10; k++) {
          const a = t * v + (k / 10) * 6.283;
          q.box(-W / 2 + 0.35, y + Math.cos(a) * s, z + Math.sin(a) * s, 0.24, 0.42, 0.42, rgb(0xc8902a), Tile.metal, 0.05);
          q.box(-W / 2 + 0.3, y + Math.cos(a) * s * 0.5, z + Math.sin(a) * s * 0.5, 0.18, s * 0.42, s * 0.42, rgb(0x8a6020), Tile.metal);
        }
    }, (dt) => {
      if (Math.random() < dt * 7) w.parts.burst(room.cx(Math.random() < 0.5 ? 3 : 7), 0.3, -H / 2 + 0.8, { color: [0xffd257, 0xff7a2a], count: 3, speed: 2.4, up: 3.5, size: 0.08, life: 0.7, glow: 2 });
      if (Math.random() < dt * 4) w.parts.burst(room.cx([1, 5, 9][Math.floor(Math.random() * 3)]!), 8.6, -H / 2 + 0.2, { color: [0x5a5560, 0x3f3a46], count: 1, speed: 0.3, up: 1.4, gravity: -0.5, size: 0.5, life: 2.4, world: true });
    }));
    room.heap(1, 2, 1, 2);
    room.heap(1, 13, 2, 0);
    if (room.open(17, 12)) room.put("barrel", room.cx(17), room.cz(12));
    for (const i of GATE) if (i % 2 && r() < 0.6) room.put("barrel", room.cx(i) + range(r, -0.1, 0.1), room.cz(3) + 7);
  },
};

/** The belt runs clockwise in a square, two wide. Returns which way it goes here. */
function belt(i: number, j: number): readonly [number, number] | null {
  const [x0, x1, z0, z1] = [5, 16, 5, 15];
  if (i < x0 || i > x1 + 1 || j < z0 || j > z1 + 1) return null;
  const top = j <= z0 + 1;
  const bottom = j >= z1;
  const left = i <= x0 + 1;
  const right = i >= x1;
  if (top && !right) return [1, 0];
  if (right && !bottom) return [0, 1];
  if (bottom && !left) return [-1, 0];
  if (left) return [0, -1];
  return null;
}
