import { range } from "../../core/math.ts";
import { Tile } from "../../gfx/atlas.ts";
import { rgb } from "../../gfx/batch.ts";
import { Clock, Scenery } from "../gadgets.ts";
import { H, W } from "../layout.ts";
import { Plan } from "../plan.ts";
import type { RoomKind } from "./kind.ts";

/** Inside a clock. The floor turns, and so does the hand. */
export const clockwork: RoomKind = {
  id: "clockwork",
  name: "The Clock Room",
  tip: "Roll through the hand. Hit the middle to turn it on them.",
  look: {
    stone: 0x3f6a72, stoneDark: 0x24404e, path: 0x4f8088, cobble: 0x35606a, chisel: 0xc9963c, wild: 0x35606a, wildTile: "dirt", moss: 0x4aa89a, blade: 0x6ac8b8, leaf: 0x3a9a8a,
    log: 0x6a4a2a, logEnd: 0xd9a84a, timber: 0x8a6438, cloth: 0x7a2a3c, trim: 0xffd98a, wall: [Tile.brick, Tile.chisel, Tile.brick, Tile.metal], lamp: 0xffc870, abyss: "dark",
    mood: { sky: 0x08121e, deep: 0x0e2434, sun: 0xffe0b0, fill: 0x7aa0c8, ground: 0x4a4a3a }, shaft: 0xffd890,
  },
  layout(seed) {
    const p = new Plan(seed);
    p.disc(10.5, 9.5, 10.2, 0, "slab");
    p.disc(10.5, 9.5, 8, 0, "chisel");
    p.disc(10.5, 9.5, 7, 0, "path");
    // Teeth cut out of the rim.
    p.each((i, j) => {
      const d = Math.hypot(i - 10.5, j - 9.5);
      if (d > 8.9 && d <= 10.2 && Math.floor((Math.atan2(j - 9.5, i - 10.5) / 6.283 + 0.5) * 24) % 2) p.hole(i, j);
    });
    p.rect(0, 0, 4, 3, 0.5, "terrace");
    return p.finish("slab", 18, 3);
  },
  furnish(room, d, b) {
    const { r, w } = room;
    const x = room.cx(10) + 0.5;
    const z = room.cz(9) + 0.5;
    room.add(new Clock(w, x, z, 6.5));
    // Twelve hours set into the floor.
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * 6.283;
      b.box(x + Math.sin(a) * 7.6, 0.02, z + Math.cos(a) * 7.6, 0.5, 0.05, 0.5, rgb(k % 3 ? 0x8a6438 : 0xffd98a), Tile.metal, k % 3 ? 0 : 0.6);
    }
    // The big face on the wall, and the works around it.
    const face = room.cx(6);
    for (let k = 0; k < 40; k++) {
      const a = (k / 40) * 6.283;
      b.box(face + Math.sin(a) * 2.9, 4.6 + Math.cos(a) * 2.9, -H / 2 + 0.2, 0.62, 0.62, 0.5, rgb(0xc9963c), Tile.metal, 0.06);
    }
    for (let y = -6; y <= 6; y++) for (let u = -6; u <= 6; u++) if (Math.hypot(u, y) < 6.4) b.box(face + u * 0.42, 4.6 + y * 0.42, -H / 2 + 0.08, 0.43, 0.43, 0.12, rgb(Math.hypot(u, y) > 5 ? 0xe8d8b0 : 0xfff4d8), Tile.rough, 0.25);
    for (let k = 0; k < 12; k++) b.box(face + Math.sin((k / 12) * 6.283) * 2.2, 4.6 + Math.cos((k / 12) * 6.283) * 2.2, -H / 2 + 0.18, k % 3 ? 0.14 : 0.24, k % 3 ? 0.14 : 0.24, 0.1, rgb(0x2a2030));
    d.lamps.push({ x: face, y: 4.6, z: -H / 2 + 2, flame: false, seed: 4 });
    const gears = [[4.6, -7, 1.7, 0.4], [3.2, -4.4, 1.2, -0.57], [4.9, -2.4, 1.3, 0.52], [3.6, 1, 2, -0.34], [5, 4, 1.4, 0.49], [3.4, 6.6, 1.5, -0.45]] as const;
    room.add(new Scenery(w, (q, t) => {
      for (const [long, v, s] of [[2, 0.5, 0.14], [1.4, 0.0417 * 3, 0.22]] as const)
        for (let k = 0; k < 7; k++) q.box(face + Math.sin(t * v) * long * (k / 6), 4.6 + Math.cos(t * v) * long * (k / 6), -H / 2 + 0.26, s, s, 0.08, rgb(0x2a2030));
      q.box(face, 4.6, -H / 2 + 0.3, 0.36, 0.36, 0.14, rgb(0xffc52e), Tile.metal, 0.4);
      // Pendulum.
      const sw = Math.sin(t * 2) * 0.42;
      for (let k = 0; k < 8; k++) q.box(room.cx(11) + Math.sin(sw) * k * 0.45, 6 - Math.cos(sw) * k * 0.45, -H / 2 + 0.2, 0.1, 0.46, 0.1, rgb(0xc9963c), Tile.metal);
      q.box(room.cx(11) + Math.sin(sw) * 3.7, 6 - Math.cos(sw) * 3.7, -H / 2 + 0.24, 0.9, 0.9, 0.2, rgb(0xffc52e), Tile.metal, 0.35);
      for (const [y, gz, s, v] of gears) {
        for (let k = 0; k < 12; k++) {
          const a = t * v + (k / 12) * 6.283;
          q.box(-W / 2 + 0.26, y + Math.cos(a) * s, gz + Math.sin(a) * s, 0.26, 0.4, 0.4, rgb(0xc9963c), Tile.metal, 0.05);
          if (k % 3 === 0) for (let n = 1; n < 4; n++) q.box(-W / 2 + 0.22, y + Math.cos(a) * s * (n / 4), gz + Math.sin(a) * s * (n / 4), 0.18, s * 0.28, s * 0.28, rgb(0x8a6438), Tile.metal);
        }
        q.box(-W / 2 + 0.32, y, gz, 0.3, 0.5, 0.5, rgb(0xffd98a), Tile.metal, 0.2);
      }
    }));
    // Weights on chains, out in the dark.
    for (const [cx, cz] of [[16, -8], [19, 5]] as const) d.chain(cx, cz, 9, -3, 1.4), b.box(cx, -3.6, cz, 1.2, 2, 1.2, rgb(0xc9963c), Tile.metal, 0.05);
    for (const [i, j] of [[1, 14], [18, 15], [19, 5]] as const) if (room.open(i, j)) room.block(i, j), d.brazier(room.cx(i), 0, room.cz(j));
    room.heap(2, 2, 1, 3);
    room.heap(3, 15, 0, 3);
    room.heap(17, 15, 0, 3);
    void range(r, 0, 1);
  },
};
