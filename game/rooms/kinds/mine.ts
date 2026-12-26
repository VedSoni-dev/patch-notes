import { range } from "../../core/math.ts";
import { Tile } from "../../gfx/atlas.ts";
import { rgb } from "../../gfx/batch.ts";
import { Cart, Keg, Scenery } from "../gadgets.ts";
import { GATE, H, W } from "../layout.ts";
import { Plan } from "../plan.ts";
import type { RoomKind } from "./kind.ts";

/** A gold mine run by people who kept the explosives next to the railway. */
export const mine: RoomKind = {
  id: "mine",
  name: "The Powder Mine",
  tip: "Shove a cart down its rails. Light a keg, then leave.",
  look: {
    stone: 0x9a7656, stoneDark: 0x5a4030, path: 0xb8905f, cobble: 0x8a684a, chisel: 0xb08a5a, wild: 0x9a6a3e, wildTile: "dirt", moss: 0x8a7a3a, blade: 0xc8a850, leaf: 0x8a8a3a,
    log: 0x6a4428, logEnd: 0xd09a5a, timber: 0xa8743e, cloth: 0xc8542a, trim: 0xffd257, wall: [Tile.cobble, Tile.dirt, Tile.rough, Tile.cobble], lamp: 0xffb040, plain: true,
    mood: { sky: 0x140c06, deep: 0x2a1808, sun: 0xffdca0, fill: 0xa08468, ground: 0x7a5030 }, shaft: 0xffd080,
  },
  layout(seed) {
    const p = new Plan(seed);
    p.each((i, j) => {
      if (Math.max(Math.abs(i - 10) / 11, Math.abs(j - 9.5) / 9.6) + (p.noise(i * 1.4, j * 1.4) - 0.5) * 0.3 < 0.96) p.set(i, j, 0, p.noise(i, j) > 0.62 ? "cobble" : "wild");
    });
    p.disc(3, 9.5, 2.6, 0.5, "wild", true);
    p.disc(9, 9.5, 2.2, 0.5, "slab", true);
    p.disc(17, 16.5, 2.2, 0.5, "wild", true);
    for (const j of [6, 13]) p.rect(2, j - 1, 19, j + 1, 0, "wild");
    // A shaft in the floor with the workings showing.
    for (const [i, j] of [[12, 16], [13, 16], [12, 17], [13, 17]] as const) p.hole(i, j);
    return p.finish("timber", 17, 4);
  },
  furnish(room, d, b) {
    const { r, w } = room;
    for (const j of [6, 13]) {
      const z = room.cz(j);
      for (let i = 2; i <= 19; i++) for (const o of [-0.25, 0.25]) b.box(room.cx(i) + o, 0.03, z, 0.2, 0.08, 1.3, rgb(0x5a3a24), Tile.bark);
      for (const s of [-1, 1]) b.box(room.cx(10) + 0.5, 0.12, z + s * 0.48, 18, 0.1, 0.1, rgb(0xa8a4b0), Tile.metal);
      for (const i of [2, 19]) b.box(room.cx(i) + (i < 9 ? -0.4 : 0.4), 0.45, z, 0.26, 0.5, 1.4, rgb(0x6a4428), Tile.plank), b.box(room.cx(i) + (i < 9 ? -0.24 : 0.24), 0.5, z, 0.1, 0.3, 0.9, rgb(0xc8382c), Tile.metal);
      room.add(new Cart(w, room.cx(j === 6 ? 3 : 18), z, room.cx(3), room.cx(18)));
    }
    for (const [i, j] of [[6, 9], [7, 9], [12, 10], [11, 4], [5, 3], [6, 3], [9, 15], [10, 15], [16, 15], [18, 10], [4, 16]] as const) if (room.open(i, j) && r() < 0.85) room.add(new Keg(w, room.cx(i) + range(r, -0.1, 0.1), room.cz(j) + range(r, -0.1, 0.1)));
    // Pit props holding the walls up, and seams of gold behind them.
    const prop = (x: number, z: number, side: boolean) => {
      for (const s of [-1.5, 1.5]) b.box(x + (side ? 0.2 : s), 2, z + (side ? s : 0.2), 0.42, 4, 0.42, rgb(0x6a4428), Tile.bark);
      b.box(x + (side ? 0.2 : 0), 4.1, z + (side ? 0 : 0.2), side ? 0.5 : 3.8, 0.42, side ? 3.8 : 0.5, rgb(0x7a5030), Tile.bark);
      for (const s of [-1, 1]) b.box(x + (side ? 0.2 : s * 1.3), 3.6, z + (side ? s * 1.3 : 0.2), side ? 0.3 : 0.5, 0.5, side ? 0.5 : 0.3, rgb(0x5a3a24), Tile.bark);
      d.lantern(x + (side ? 0.6 : 0), 3.3, z + (side ? 0 : 0.6));
    };
    for (const i of [2, 7, 11]) prop(room.cx(i), -H / 2, false);
    for (const j of [3, 9, 15]) prop(-W / 2, room.cz(j), true);
    const vein = (side: boolean) => {
      let at = range(r, 0, 3);
      let y = range(r, 1, 4);
      for (let k = 0; k < 26; k++) {
        at += range(r, 0.3, 0.8);
        y = Math.min(3.4, Math.max(0.5, y + range(r, -0.6, 0.6)));
        if (at > (side ? 19 : 12.5)) break;
        const s = range(r, 0.2, 0.5);
        if (side) b.box(-W / 2 + 0.04, y, at - H / 2, 0.16, s, s, rgb(0xffc52e), Tile.gem, 0.5);
        else b.box(at - W / 2, y, -H / 2 + 0.04, s, s, 0.16, rgb(0xffc52e), Tile.gem, 0.5);
      }
    };
    vein(true), vein(true), vein(false), vein(false);
    // Heaps of ore.
    for (const [i, j] of [[2, 16], [18, 4], [1, 10]] as const) {
      if (!room.open(i, j)) continue;
      room.block(i, j);
      for (let k = 0; k < 16; k++) {
        const s = range(r, 0.25, 0.55);
        b.box(room.cx(i) + range(r, -0.5, 0.5), room.ground(room.cx(i), room.cz(j)) + k * 0.06 + 0.1, room.cz(j) + range(r, -0.5, 0.5), s, s, s, rgb(k % 3 ? 0x7a5a40 : 0xffc52e), k % 3 ? Tile.rough : Tile.gem, k % 3 ? 0 : 0.4);
      }
    }
    d.lampPost(room.cx(15), 0, room.cz(11), 0, 1);
    // A lift going up and down in the shaft.
    room.add(new Scenery(w, (q, t) => {
      const x = room.cx(12) + 0.5;
      const z = room.cz(16) + 0.5;
      const y = -2.6 + Math.sin(t * 0.7) * 2;
      q.box(x, y, z, 1.6, 0.16, 1.6, rgb(0xa8743e), Tile.plank);
      q.box(x, y + 0.4, z, 0.5, 0.6, 0.5, rgb(0xffc52e), Tile.gem, 0.6);
      for (const s of [-1, 1]) q.box(x + s * 0.7, (y + 1.6) / 2 + 0.4, z, 0.07, 2 - y, 0.07, rgb(0xb09468), Tile.bark);
      q.box(x, 1.5, z, 2.3, 0.2, 0.2, rgb(0x6a4428), Tile.bark);
      for (const s of [-1, 1]) q.box(x + s * 1.1, 0.7, z, 0.2, 1.6, 0.2, rgb(0x6a4428), Tile.bark);
    }));
    room.heap(4, 9, 1, 0);
    room.heap(GATE[0]! - 3, 9, 1, 1);
    room.heap(17, 16, 2, 0);
  },
};
