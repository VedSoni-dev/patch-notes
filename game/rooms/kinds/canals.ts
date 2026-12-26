import { range } from "../../core/math.ts";
import { Tile } from "../../gfx/atlas.ts";
import { rgb } from "../../gfx/batch.ts";
import { Current, falls, Pylon, Scenery } from "../gadgets.ts";
import { H, W } from "../layout.ts";
import { Plan } from "../plan.ts";
import type { RoomKind } from "./kind.ts";

/** Stone islands in fast water, joined by planks, with coils that turn the whole lot electric. */
export const canals: RoomKind = {
  id: "canals",
  name: "The Live Canals",
  tip: "Hit a coil, then get out of the water.",
  look: {
    stone: 0x5f9a94, stoneDark: 0x2f5f66, path: 0x9ad0c0, cobble: 0x5a948e, chisel: 0x8ac8b8, wild: 0x4f8a6a, wildTile: "dirt", moss: 0x4fc090, blade: 0x5ce0b0, leaf: 0x2fa888,
    log: 0x2f4a4a, logEnd: 0xa88a5a, timber: 0x9a7a52, cloth: 0xe8903a, trim: 0xd8fff0, water: 0x1fb0b8, crystals: 0x8ff0ff, lamp: 0x7ff0e0,
    mood: { sky: 0x042428, deep: 0x085058, sun: 0xd8fff0, fill: 0x5ac0c0, ground: 0x1f5a5a }, shaft: 0x9affe8,
  },
  layout(seed) {
    const p = new Plan(seed);
    p.rect(0, 1, 21, 18, -0.5, "water");
    p.each((i, j) => {
      if (i + j > 35 || (i > 19 && j < 3) || (i < 2 && j > 16)) p.hole(i, j);
    });
    const isle = (x: number, z: number, r: number) => p.disc(x, z, r, 0, p.r() < 0.5 ? "slab" : "cobble", true);
    isle(10.5, 9.5, 3.1);
    isle(3.5, 4, 2.7);
    isle(4, 15, 2.6);
    isle(15.5, 15, 2.5);
    p.disc(10.5, 9.5, 1.2, 0, "chisel", true);
    // Plank bridges.
    for (let i = 5; i < 9; i++) p.set(i, i - 1, 0, "timber"), p.set(i + 1, i - 1, 0, "timber"), p.set(i, i, 0, "timber");
    for (let k = 0; k < 4; k++) p.set(8 - k, 11 + k, 0, "timber"), p.set(7 - k, 11 + k, 0, "timber"), p.set(8 - k, 12 + k, 0, "timber");
    p.rect(14, 11, 15, 13, 0, "timber");
    return p.finish("path", 12, 7);
  },
  furnish(room, d, b) {
    const { r, w } = room;
    room.add(new Current(w, 0, 1.7));
    for (const [i, j] of [[3, 3], [3, 15], [16, 15]] as const) room.block(i, j), room.add(new Pylon(w, room.cx(i), room.cz(j)));
    // Pipes out of the walls, and the water they let in.
    const mouths = [[2.5, false], [8, false], [11.5, false], [9, true], [13, true]] as const;
    for (const [at, side] of mouths) {
      const x = side ? -W / 2 : at - W / 2;
      const z = side ? at - H / 2 : -H / 2;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * 6.283;
        b.box(x + (side ? 0.25 : Math.sin(a) * 0.8), 3.4 + Math.cos(a) * 0.8, z + (side ? Math.sin(a) * 0.8 : 0.25), side ? 0.6 : 0.5, 0.5, side ? 0.5 : 0.6, rgb(0xc87a3a), Tile.metal);
      }
      b.box(x + (side ? 0.12 : 0), 3.4, z + (side ? 0 : 0.12), side ? 0.1 : 1.3, 1.3, side ? 1.3 : 0.1, rgb(0x08181c));
    }
    room.add(new Scenery(w, (q, t) => {
      for (const [at, side] of mouths) falls(q, t, side ? -W / 2 + 0.5 : at - W / 2, side ? at - H / 2 : -H / 2 + 0.5, 3, -0.4, 1.2, side, 0x3fc8c8, 0xd8fffa);
      // And out over the edge at the front.
      for (const i of [7, 9.5, 12]) falls(q, t + i, i - W / 2, H / 2 - 0.9, -0.2, -8, 2, false, 0x2fb0b8, 0xc8fff4);
    }));
    for (let k = 0; k < 9; k++) {
      const i = Math.floor(range(r, 1, 20));
      const j = Math.floor(range(r, 3, 17));
      if (!room.wet(room.cx(i), room.cz(j))) continue;
      b.box(room.cx(i), -0.13, room.cz(j), 0.9, 0.05, 0.9, rgb(0x4fc090), Tile.leaf);
      if (r() < 0.5) b.box(room.cx(i), 0, room.cz(j), 0.3, 0.22, 0.3, rgb(0xffb0d8), Tile.rough, 0.3);
    }
    d.lampPost(room.cx(12), 0, room.cz(6), 0, 1);
    d.crystals(room.cx(1), 0, room.cz(5), 0x8ff0ff, 1.3);
    d.crystals(room.cx(5), 0, room.cz(17), 0x8ff0ff, 1.1);
    room.heap(5, 3, 1, 3);
    room.heap(5, 14, 1, 2);
    room.heap(14, 15, 0, 3);
  },
};
