import { Matrix4 } from "three";
import { range } from "../../core/math.ts";
import { Tile } from "../../gfx/atlas.ts";
import { rgb } from "../../gfx/batch.ts";
import { Crystal, Scenery } from "../gadgets.ts";
import { GATE, H, W } from "../layout.ts";
import { Plan } from "../plan.ts";
import type { RoomKind } from "./kind.ts";

const HUES = [0xff6ae0, 0x9a6aff, 0x5ad8ff];

/** The inside of a giant stone. Everything glows, and all of it is sharp. */
export const geode: RoomKind = {
  id: "geode",
  name: "The Geode",
  tip: "Smash a crystal. Its splinters set off the next one.",
  look: {
    stone: 0x6a4a8a, stoneDark: 0x3a2658, path: 0x8a6ab0, cobble: 0x5f4484, chisel: 0xa07ac8, wild: 0x4a3270, wildTile: "dirt", moss: 0x8a4ac0, blade: 0xd88aff, leaf: 0x8a5ae0,
    log: 0x3a2648, logEnd: 0xc890e8, timber: 0x6a4a80, cloth: 0xff6ae0, trim: 0xe8d0ff, water: 0x8a6aff, crystals: 0xff8af0, wall: [Tile.cobble, Tile.rough, Tile.cobble], lamp: 0xff8af0, plain: true,
    mood: { sky: 0x12061e, deep: 0x2a0e4a, sun: 0xf0d0ff, fill: 0x9a6ae0, ground: 0x5a2a80 }, shaft: 0xe8a0ff,
  },
  layout(seed) {
    const p = new Plan(seed);
    p.each((i, j) => {
      // A rough hexagon.
      const x = Math.abs(i - 10.5);
      const z = Math.abs(j - 9.5);
      if (Math.max(z * 1.03, x * 0.8 + z * 0.42) < 9.4 + (p.noise(i * 2, j * 2) - 0.5) * 1.5) p.set(i, j, 0, p.noise(i, j) > 0.55 ? "wild" : "cobble");
    });
    // Broken shelves of stone, a half step at a time.
    for (let n = 0; n < 4; n++) {
      const [x, z] = [[5, 5], [6, 14], [15, 14.5], [10.5, 5]][n]!;
      p.disc(x!, z!, range(p.r, 2, 2.7), 0.5, "slab", true);
      if (n < 2) p.disc(x! - 1, z! + (n ? 1 : -1), 1.3, 1, "chisel", true);
    }
    return p.finish("path", 14, 6);
  },
  furnish(room, d, b) {
    const { r, w } = room;
    const m = new Matrix4();
    // Crystals as big as houses, growing in from the walls and up out of the dark.
    const spire = (x: number, y: number, z: number, h: number, s: number, tx: number, tz: number, c: number) => {
      m.makeRotationX(tx).multiply(new Matrix4().makeRotationZ(tz)).setPosition(x, y, z);
      b.add(m, 0, h / 2, 0, s, h, s, rgb(c), Tile.gem, 0.42);
      b.add(m, 0, h / 2, 0, s * 0.6, h + s * 0.7, s * 0.6, rgb(c), Tile.gem, 0.55);
      b.add(m, 0, h + s * 0.4, 0, s * 0.3, s * 0.7, s * 0.3, rgb(0xfff0ff), Tile.gem, 0.8);
    };
    for (let i = 0; i < 20; i += 2) if (!GATE.includes(i) && !GATE.includes(i + 1) && !GATE.includes(i - 1)) spire(room.cx(i) + r(), range(r, 1.5, 4), -H / 2 - 0.3, range(r, 1.6, 3.8), range(r, 0.5, 1.1), range(r, 0.5, 1.1), range(r, -0.5, 0.5), HUES[i % 3]!);
    for (let j = 0; j < 19; j += 2) spire(-W / 2 - 0.3, range(r, 1.5, 4), room.cz(j) + r(), range(r, 1.6, 3.8), range(r, 0.5, 1.1), range(r, -0.5, 0.5), range(r, -1.1, -0.5), HUES[(j + 1) % 3]!);
    for (let k = 0; k < 16; k++) {
      const front = k % 2;
      const x = front ? range(r, -10, 13) : range(r, 14, 19);
      const z = front ? range(r, 11.5, 16) : range(r, 3, 12);
      spire(x, -7, z, range(r, 2.5, 5.6), range(r, 0.7, 1.4), range(r, -0.2, 0.2), range(r, -0.2, 0.2), HUES[k % 3]!);
    }
    for (const [i, j] of [[2, 9], [9, 1], [19, 5], [8, 18]] as const) if (room.open(i, j)) room.block(i, j), d.crystals(room.cx(i), room.ground(room.cx(i), room.cz(j)), room.cz(j), HUES[i % 3]!, 1.6), d.lamps.push({ x: room.cx(i), y: 1.6, z: room.cz(j), flame: false, seed: i });
    // The ones you can break stand in a loose chain, close enough to set each other off.
    [[8, 8], [12, 12], [8, 13], [16, 12], [5, 10], [12, 4], [16, 6], [11, 16]].forEach(([i, j], n) => {
      if (room.open(i!, j!)) room.add(new Crystal(w, room.cx(i!) + range(r, -0.2, 0.2), room.cz(j!) + range(r, -0.2, 0.2), HUES[n % 3]!));
    });
    room.heap(5, 5, 0, 2);
    room.heap(6, 15, 0, 3);
    room.add(new Scenery(w, () => {}, (dt) => {
      if (Math.random() < dt * 10) w.parts.burst(range(Math.random, -10, 11), range(Math.random, 0.5, 4), range(Math.random, -9, 9), { color: HUES, count: 1, speed: 0.2, up: 0.3, gravity: -0.05, size: 0.07, life: 3, glow: 1.6, world: true });
    }));
  },
};
