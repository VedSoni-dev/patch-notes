import { range } from "../../core/math.ts";
import { Tile } from "../../gfx/atlas.ts";
import { rgb } from "../../gfx/batch.ts";
import { Bell, Scenery } from "../gadgets.ts";
import { GATE } from "../layout.ts";
import { Plan } from "../plan.ts";
import type { RoomKind } from "./kind.ts";

/** The top of a tower in broad daylight, above the clouds, with rings of steps down to one huge bell. */
export const belltower: RoomKind = {
  id: "belltower",
  name: "The Bell Tower",
  tip: "Hit the bell. It stuns the room and shatters bullets.",
  look: {
    stone: 0xd8b98a, stoneDark: 0xb08a68, path: 0xf0dcb4, cobble: 0xd0b080, chisel: 0xe8cfa0, wild: 0xd0b080, wildTile: "dirt", moss: 0xa8a860, blade: 0xc8c070, leaf: 0x8aa050,
    log: 0x8a5a3a, logEnd: 0xd89a5a, timber: 0xb07a4a, cloth: 0x2f7ab8, trim: 0xfff0c0, water: 0x6ac0e8, wallTall: 0.55, lamp: 0xffd08a,
    mood: { sky: 0x4a8ac0, deep: 0x7ab4dc, sun: 0xfff0cc, fill: 0xa8c8f0, ground: 0xa08060 }, shaft: 0xfff0c0,
  },
  layout(seed) {
    const p = new Plan(seed);
    p.disc(10.5, 9, 10.4, 1, "terrace");
    p.disc(10.5, 9, 8.2, 0.5, "chisel");
    p.disc(10.5, 9, 7.1, 0, "path");
    p.disc(10.5, 9, 4.4, 0, "slab");
    p.disc(10.5, 9, 3.4, 0, "path");
    p.each((i, j) => {
      const d = Math.hypot(i - 10.5, j - 9);
      if (d > 8.2 && d <= 10.4 && Math.floor((Math.atan2(j - 9, i - 10.5) / 6.283 + 0.5) * 16) % 4 === 1 && i > 3 && j > 4 && p.noise(i, j) > 0.44) p.hole(i, j);
    });
    const l = p.finish("path", 15, 4);
    p.solid(7, 8);
    p.solid(13, 8);
    p.solid(10, 8), p.solid(10, 9), p.solid(11, 8), p.solid(11, 9);
    return l;
  },
  furnish(room, d, b) {
    const { r, w } = room;
    const x = room.cx(10) + 0.5;
    const z = room.cz(8) + 0.5;
    // The frame. Its posts stand just behind the bell.
    for (const i of [7, 13]) {
      const px = room.cx(i);
      const pz = room.cz(8);
      b.box(px, 0.3, pz, 1.1, 0.6, 1.1, rgb(0xb08a68), Tile.chisel);
      b.box(px, 2.7, pz, 0.6, 4.6, 0.6, rgb(0x8a5a3a), Tile.bark);
      b.box(px, 5.1, pz, 0.9, 0.3, 0.9, rgb(0xd29a34), Tile.metal);
    }
    b.box(room.cx(10), 5.3, room.cz(8), 7.4, 0.55, 0.55, rgb(0x8a5a3a), Tile.bark);
    b.box(x, 5, z - 0.25, 0.7, 0.5, 1.1, rgb(0x5a5665), Tile.metal);
    for (let k = 0; k < 5; k++) for (const s of [-1, 1]) b.box(room.cx(10) + (k - 2) * 1.5, 6.1 - 0, room.cz(8) + s * 0.6, 1.4, 0.16, 1.3, rgb(k % 2 ? 0x2f7ab8 : 0x3a8ac8), Tile.plank);
    room.add(new Bell(w, x, z));
    // Columns around the rim, some of them still whole.
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * 6.283;
      const i = Math.round(10.5 + Math.cos(a) * 9.4);
      const j = Math.round(9 + Math.sin(a) * 9.4);
      if (!room.open(i, j) || (j > 6 && j < 12 && i > 12) || (i >= GATE[0]! - 2 && i <= GATE[3]! + 2 && j < 5)) continue;
      room.block(i, j);
      // Short ones at the front, so nobody hides behind them.
      const tall = i + j > 20 ? range(r, 0.5, 1.2) : range(r, 1.8, 4.2);
      const y = room.ground(room.cx(i), room.cz(j));
      b.box(room.cx(i), y + 0.15, room.cz(j), 1, 0.3, 1, rgb(0xe8cfa0), Tile.chisel);
      for (let h = 0; h < tall; h += 0.7) b.box(room.cx(i), y + 0.3 + h + 0.35, room.cz(j), 0.68 - (h % 1.4 ? 0.05 : 0), 0.7, 0.68 - (h % 1.4 ? 0.05 : 0), rgb(0xf0e0c0), Tile.bark);
      if (tall > 3) b.box(room.cx(i), y + tall + 0.6, room.cz(j), 1, 0.26, 1, rgb(0xe8cfa0), Tile.rough);
      else if (r() < 0.5) d.vines(room.cx(i), y + tall + 0.3, room.cz(j) + 0.36, false, tall * 0.7);
    }
    room.heap(4, 5, 1, 3);
    room.heap(6, 14, 0, 3);
    room.heap(15, 13, 0, 3);
    room.heap(16, 5, 0, 2);
    // Clouds drifting past below, and birds.
    const clouds = Array.from({ length: 16 }, (_, k) => ({ x: range(r, -16, 26), z: k % 2 ? range(r, 11.5, 20) : range(r, -12, 20), y: range(r, -4.5, -1.8), s: range(r, 1.4, 3), v: range(r, 0.15, 0.4) })).filter((c) => c.x > 13 || c.z > 11);
    room.add(new Scenery(w, (q, t) => {
      for (const c of clouds) {
        const cx = ((c.x + t * c.v + 16) % 44) - 16;
        if (cx < 12.5 + c.s && c.z < 10.5 + c.s) continue;
        for (const [o, u, k] of [[0, 0, 1], [0.8, 0.1, 0.72], [-0.85, -0.1, 0.68], [0.15, 0.6, 0.6]] as const) q.box(cx + o * c.s, c.y + k * 0.3, c.z + u * c.s, c.s * k * 1.3, c.s * 0.42 * k, c.s * k, rgb(0xffffff), 0, 0.42);
      }
      for (let k = 0; k < 5; k++) {
        const a = t * 0.4 + k * 0.5;
        const bx = Math.sin(a) * 13 + k;
        const bz = Math.cos(a) * 12;
        const f = Math.sin(t * 9 + k * 2) * 0.16;
        for (const s of [-1, 1]) q.box(bx + s * 0.22, 7 + f + k * 0.3, bz, 0.4, 0.05, 0.16, rgb(0xffffff), 0, 0.3);
      }
    }));
  },
};
