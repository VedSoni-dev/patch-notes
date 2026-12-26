import { Matrix4 } from "three";
import { range } from "../../core/math.ts";
import { Tile } from "../../gfx/atlas.ts";
import { rgb } from "../../gfx/batch.ts";
import { Bouncer, Hive, Scenery } from "../gadgets.ts";
import { Plan } from "../plan.ts";
import type { RoomKind } from "./kind.ts";

/** A floating garden at dusk, round and lumpy, under one enormous blossom tree. */
export const garden: RoomKind = {
  id: "garden",
  name: "The Blossom Garden",
  tip: "Run onto a mushroom to leap. Poke a hive to upset the bees.",
  look: {
    stone: 0x8f86a0, stoneDark: 0x5f5678, path: 0xc9a8a4, cobble: 0x9a8aa0, chisel: 0xb49ab0, wild: 0x3f8f72, wildTile: "grass", moss: 0x4aa07c, blade: 0x66d0a0, leaf: 0x3fa088,
    log: 0x5a3f52, logEnd: 0xc08a7a, cloth: 0xd8588a, trim: 0xffd8c0, water: 0x5a8ad8, crystals: 0xffa8d0, lamp: 0xff9ac0,
    mood: { sky: 0x1c1236, deep: 0x3a2460, sun: 0xffc0c8, fill: 0x9a8ae0, ground: 0x4a5a6a }, shaft: 0xffb0d0,
  },
  layout(seed) {
    const p = new Plan(seed);
    p.each((i, j) => {
      if (Math.hypot((i - 10.5) / 12, (j - 9) / 10) + (p.noise(i, j) - 0.5) * 0.36 < 0.98) p.set(i, j, 0, p.noise(i + 5, j) > 0.7 ? "cobble" : "wild");
    });
    for (const [x, z, r] of [[5, 5, 3.6], [18, 15, 2.7], [8, 16, 2.6]] as const) p.disc(x, z, r, 0.5, "wild", true);
    p.disc(4.5, 4.5, 2.4, 1, "wild", true);
    p.disc(13, 14, 1.9, -0.5, "water", true);
    for (let i = 6; i < 19; i++) for (const o of [0, 1]) if (p.has(i, 9 + o + Math.round(Math.sin(i * 0.8) * 0.8))) p.set(i, 9 + o + Math.round(Math.sin(i * 0.8) * 0.8), 0, "path");
    const l = p.finish("path", 17, 8);
    for (const [i, j] of [[3, 3], [4, 3], [3, 4], [4, 4]] as const) p.solid(i, j);
    return l;
  },
  furnish(room, d, b) {
    const { r, w } = room;
    const m = new Matrix4();
    const x = room.cx(3) + 0.5;
    const z = room.cz(3) + 0.5;
    // The trunk twists as it climbs, and roots run off into the grass.
    for (let k = 0; k < 9; k++) {
      m.makeRotationY(k * 0.22).setPosition(x + Math.sin(k * 0.7) * 0.18, 0.6 + k * 0.8, z + Math.cos(k * 0.6) * 0.15);
      b.add(m, 0, 0, 0, 2.1 - k * 0.12, 0.84, 1.9 - k * 0.1, rgb(k % 2 ? 0x6a4a5e : 0x5a3f52), Tile.bark);
    }
    for (let k = 0; k < 7; k++) {
      m.makeRotationY((k / 7) * 6.28 + 0.3).setPosition(x, 1, z);
      for (let s = 0; s < 4; s++) b.add(m, 0, 0.35 - s * 0.13, 1.1 + s * 0.5, 0.5 - s * 0.08, 0.5 - s * 0.09, 0.62, rgb(0x5a3f52), Tile.bark);
    }
    for (let k = 0; k < 150; k++) {
      const a = r() * 6.28;
      const q = Math.sqrt(r());
      const s = range(r, 0.9, 1.7);
      b.box(x + Math.sin(a) * q * 4.2, 7.4 + (1 - q) * 2.6 + r() * 1.1, z + Math.cos(a) * q * 4.2, s, s * 0.7, s, rgb([0xf08ab8, 0xe86aa4, 0xffb8d4, 0xd85a98][k % 4]!), Tile.leaf, 0.06);
    }
    for (const [i, j, y] of [[6, 4, 5.2], [3, 7, 5.6], [6, 7, 6]] as const) d.chain(room.cx(i), room.cz(j), 7.4, y + 0.5, 0.7), d.lantern(room.cx(i), y, room.cz(j));
    d.lampPost(room.cx(19), room.ground(room.cx(19), room.cz(7)), room.cz(6), -1, 0);
    // Mushrooms far too big for anyone's good, out over the edge.
    for (const [gx, gz, h] of [[-7, 14, -1.6], [4, 14.5, -2.6], [16.5, 8, -2.2], [16.5, -8, 2.5]] as const) {
      b.box(gx, h - 4, gz, 0.9, 8, 0.9, rgb(0xe8d4e0), Tile.rough);
      for (const [o, s] of [[0, 3.6], [0.45, 2.8], [0.9, 1.6]] as const) b.box(gx, h + o, gz, s, 0.5, s, rgb(0x6a5ad8), Tile.rough, 0.25);
      for (let k = 0; k < 6; k++) b.box(gx + range(r, -1.3, 1.3), h + 0.3, gz + range(r, -1.3, 1.3), 0.4, 0.2, 0.4, rgb(0xa8f0ff), 0, 1);
    }
    for (const [i, j, c, s] of [[9, 5, 0xff7a4a, 1], [7, 12, 0x5ac8ff, 1.1], [15, 13, 0xff7a4a, 1], [19, 13, 0xc86aff, 1.15], [11, 17, 0x5ac8ff, 1], [12, 3, 0xc86aff, 0.95]] as const) if (room.open(i, j)) room.add(new Bouncer(w, room.cx(i), room.cz(j), c, s));
    for (const [i, j] of [[13, 5], [5, 12]] as const) if (room.open(i, j)) room.add(new Hive(w, room.cx(i), room.cz(j)));
    room.heap(18, 5, 0, 3);
    room.heap(8, 7, 0, 3);
    room.heap(17, 15, 1, 2);
    // Petals.
    room.add(new Scenery(w, () => {}, (dt) => {
      if (Math.random() < dt * 16) w.parts.burst(x + range(Math.random, -5, 12), 8, z + range(Math.random, -4, 14), { color: [0xffb8d4, 0xf08ab8, 0xfff0f6], count: 1, speed: 0.9, up: -0.4, gravity: 0.5, dirX: 0.9, dirZ: 0.5, size: 0.13, life: 6, drag: 0.1, world: true, tile: Tile.leaf });
    }));
  },
};
