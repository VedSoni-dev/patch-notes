import { range } from "../../core/math.ts";
import { Tile } from "../../gfx/atlas.ts";
import { rgb } from "../../gfx/batch.ts";
import { Chandelier, Scenery } from "../gadgets.ts";
import { H, W } from "../layout.ts";
import { Plan } from "../plan.ts";
import type { RoomKind } from "./kind.ts";

/** Somebody laid the tables and never came back. The lights are held up by rope. */
export const banquet: RoomKind = {
  id: "banquet",
  name: "The Last Banquet",
  tip: "Hit a winch to drop its chandelier. Mind your own head.",
  look: {
    stone: 0x8a5a48, stoneDark: 0x5c3640, path: 0xe8d8b8, cobble: 0x7a2c34, chisel: 0xc79a5a, wild: 0x7a2c34, wildTile: "dirt", moss: 0x8a6a4a, blade: 0xc8a060, leaf: 0x9a7a3a,
    log: 0x4a2c24, logEnd: 0xb0703a, timber: 0x7a4a2c, cloth: 0x8a1f34, trim: 0xf0c050, wall: [Tile.plank, Tile.plank, Tile.brick], lamp: 0xffb050,
    mood: { sky: 0x180a10, deep: 0x240e18, sun: 0xffcf98, fill: 0xa88098, ground: 0x6a3a30 }, shaft: 0xffc070,
  },
  layout(seed) {
    const p = new Plan(seed);
    p.each((i, j) => {
      // Straight, square and symmetrical, unlike everywhere else.
      const corner = (i > 20 && (j < 4 || j > 14)) || (i > 17 && j > 17) || (i < 2 && j > 17);
      if (!corner) p.set(i, j, 0, "check");
    });
    p.rect(0, 5, 3, 13, 0.5, "terrace");
    p.rect(0, 7, 1, 11, 1, "chisel");
    p.rect(4, 9, 20, 9, 0, "carpet");
    p.rect(4, 8, 20, 8, 0, "carpet");
    p.rect(4, 10, 20, 10, 0, "carpet");
    const l = p.finish("carpet", 20, 7);
    return l;
  },
  furnish(room, d, b) {
    const { r, w } = room;
    // Two long tables with the food still on them.
    for (const [i0, i1, j] of [[4, 11, 5], [5, 15, 14]] as const) {
      const x0 = room.cx(i0) - 0.5;
      const x1 = room.cx(i1) + 0.5;
      const z = room.cz(j);
      for (let i = i0; i <= i1; i++) room.block(i, j);
      b.box((x0 + x1) / 2, 0.82, z, x1 - x0, 0.14, 1.3, rgb(0x6a3a22), Tile.plank);
      b.box((x0 + x1) / 2, 0.905, z, x1 - x0 + 0.1, 0.03, 0.6, rgb(0x9a2438), Tile.cloth);
      for (const e of [x0, x1]) b.box(e, 0.66, z, 0.04, 0.5, 0.6, rgb(0x9a2438), Tile.cloth);
      for (let x = x0 + 0.5; x < x1; x += 2.3) for (const s of [-1, 1]) b.box(x, 0.38, z + s * 0.42, 0.2, 0.76, 0.2, rgb(0x4a2c24), Tile.bark);
      for (let x = x0 + 0.5; x < x1; x += 0.9) {
        const q = r();
        for (const s of [-1, 1]) b.box(x, 0.93, z + s * 0.45, 0.36, 0.04, 0.32, rgb(0xe8e4dc), Tile.metal), b.box(x + 0.03, 0.98, z + s * 0.45, 0.18, 0.08, 0.16, rgb([0xc8742e, 0xa83a2a, 0x7a9a3a, 0xe8c050][Math.floor(r() * 4)]!), Tile.rough);
        if (q < 0.3) d.candles(x, 0.92, z);
        else if (q < 0.5) b.box(x, 1.1, z, 0.6, 0.36, 0.4, rgb(0xb0622a), Tile.rough), b.box(x + 0.36, 1.12, z, 0.24, 0.12, 0.12, rgb(0xf0e2c4));
        else if (q < 0.7) for (let k = 0; k < 5; k++) b.box(x + range(r, -0.16, 0.16), 1 + k * 0.05, z + range(r, -0.12, 0.12), 0.17, 0.17, 0.17, rgb(k % 2 ? 0x8a3a8a : 0xc83a3a), Tile.gem);
        else b.box(x, 1.06, z, 0.13, 0.3, 0.13, rgb(0xe8b84a), Tile.metal, 0.1), b.box(x, 1.24, z, 0.24, 0.16, 0.24, rgb(0xe8b84a), Tile.metal, 0.1);
      }
      for (let i = i0; i <= i1; i++) for (const s of [-1, 1]) if (r() < 0.72) room.put("chair", room.cx(i) + range(r, -0.12, 0.12), z + s * 1.16, s > 0 ? Math.PI : 0);
    }
    // The throne, and whoever stopped using it.
    const tx = room.cx(0) + 0.1;
    const tz = room.cz(9);
    room.block(0, 9);
    b.box(tx, 1.4, tz, 1, 0.8, 1.3, rgb(0xc79a3a), Tile.metal, 0.1);
    b.box(tx - 0.4, 2.6, tz, 0.3, 2.6, 1.5, rgb(0xc79a3a), Tile.metal, 0.1);
    b.box(tx - 0.22, 2.6, tz, 0.1, 2.2, 1.1, rgb(0x8a1f34), Tile.cloth);
    for (const s of [-1, 1]) b.box(tx + 0.1, 1.95, tz + s * 0.62, 0.9, 0.3, 0.24, rgb(0xc79a3a), Tile.metal, 0.1), b.box(tx - 0.4, 4.05, tz + s * 0.55, 0.36, 0.5, 0.36, rgb(0xffd257), Tile.gem, 0.6);
    d.bones(tx + 0.1, 1.8, tz);
    // Stained glass.
    for (const [side, at] of [[true, 3], [true, 15], [false, 5], [false, 10]] as const)
      for (let y = 0; y < 9; y++)
        for (let k = 0; k < 6; k++) {
          const u = k - 2.5;
          if (y > 5 && Math.abs(u) > (9 - y) * 0.9) continue;
          const petal = Math.hypot(u, y - 5.5);
          const c = petal < 1.3 ? 0xffe08a : petal < 2.4 ? 0xe84a5a : (k + y) % 3 ? 0x4a6ae8 : 0x9a4ad8;
          const o = u * 0.42;
          if (side) b.box(-W / 2 + 0.08, 2.1 + y * 0.42, room.cz(at) + o, 0.1, 0.36, 0.36, rgb(c), Tile.gem, 0.75);
          else b.box(room.cx(at) + o, 2.1 + y * 0.42, -H / 2 + 0.08, 0.36, 0.36, 0.1, rgb(c), Tile.gem, 0.75);
        }
    for (const [i, j] of [[4, 1], [11, 1], [19, 4], [18, 16]] as const) if (room.open(i, j)) room.block(i, j), d.brazier(room.cx(i), 0, room.cz(j));
    // Each winch stands clear of what it drops.
    for (const [i, j, x, z] of [[12, 3, 8.5, 9], [19, 13, 15.5, 11], [3, 15, 7, 11.5]] as const) room.add(new Chandelier(w, room.cx(i), room.cz(j), x - W / 2, z - H / 2));
    room.heap(1, 2, 1, 3);
    room.heap(2, 16, 1, 3);
    room.heap(19, 6, 1, 2);
    room.add(new Scenery(w, () => {}));
  },
};
