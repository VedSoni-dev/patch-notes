import { Matrix4 } from "three";
import { range } from "../../core/math.ts";
import { Tile } from "../../gfx/atlas.ts";
import { rgb } from "../../gfx/batch.ts";
import { IceBlock, IceFloor, Scenery } from "../gadgets.ts";
import { GATE, H, W } from "../layout.ts";
import { Plan } from "../plan.ts";
import type { RoomKind } from "./kind.ts";

/** A frozen lake in a snowed-in hall. Nobody in here can stop when they want to. */
export const icehouse: RoomKind = {
  id: "icehouse",
  name: "The Icehouse",
  tip: "The floor is slippery. Hit an ice block to send it flying.",
  look: {
    stone: 0xb8cfe0, stoneDark: 0x7a9ab8, path: 0xd8e8f4, cobble: 0xa0bcd4, chisel: 0xcfe2f0, wild: 0xf0f6fc, wildTile: "snow", moss: 0xf4faff, blade: 0x9ac0d8, leaf: 0x6a9ab8,
    log: 0x4a5a70, logEnd: 0xb0a090, timber: 0x7a7a88, cloth: 0x2a5aa8, trim: 0xffffff, water: 0x7cc6ee, crystals: 0xaee4ff, wall: [Tile.ice, Tile.brick, Tile.ice, Tile.brickCrack], lamp: 0x6ac8ff, flame: [0xd8f8ff, 0x5ac0ff, 0x2a6ae0],
    mood: { sky: 0x3a6488, deep: 0x5a90b8, sun: 0xf4faff, fill: 0xa8d0f8, ground: 0x7a98b8 }, shaft: 0xd8f0ff,
  },
  layout(seed) {
    const p = new Plan(seed);
    p.each((i, j) => {
      const x = Math.max(0, Math.abs(i - 10.5) - 5.5);
      const z = Math.max(0, Math.abs(j - 9.5) - 4.5);
      const d = Math.hypot(x, z) + (p.noise(i, j) - 0.5) * 1.2;
      if (d < 5.3) p.set(i, j, d > 3.4 ? 0.5 : 0, d > 2.2 ? "wild" : "ice");
    });
    p.disc(4, 4, 2.3, 1, "wild", true);
    // Drifts out on the lake give somewhere to get a grip.
    for (const [x, z] of [[7, 12.5], [14.5, 13.5], [10, 5.5]] as const) p.disc(x, z, 1.3, 0, "wild", true);
    return p.finish("path", 19, 4);
  },
  furnish(room, d, b) {
    const { r, w } = room;
    room.add(new IceFloor(w, 0, 0));
    for (const [i, j] of [[8, 9], [12, 8], [12, 11], [9, 14], [16, 12], [6, 8]] as const) if (room.open(i, j)) room.add(new IceBlock(w, room.cx(i), room.cz(j)));
    // Icicles all along the walls.
    const m = new Matrix4();
    const icicle = (x: number, y: number, z: number, l: number) => {
      for (let k = 0; k < 4; k++) b.box(x, y - (k + 0.5) * (l / 4), z, 0.3 - k * 0.07, l / 4, 0.3 - k * 0.07, rgb(k ? 0xaee4ff : 0xf4faff), Tile.ice, 0.18);
    };
    for (let i = 0; i < 20; i++) if (!GATE.includes(i)) for (const o of [-0.25, 0.25]) if (r() < 0.75) icicle(room.cx(i) + o, 4.3, -H / 2 + 0.16, range(r, 0.5, 2));
    for (let j = 0; j < 20; j++) for (const o of [-0.25, 0.25]) if (r() < 0.75) icicle(-W / 2 + 0.16, 4.3, room.cz(j) + o, range(r, 0.5, 2));
    // Something large that didn't get out in time.
    const gx = room.cx(3);
    const gz = room.cz(3);
    for (const [i, j] of [[2, 2], [3, 2], [2, 3], [3, 3], [4, 3], [3, 4]] as const) room.block(i, j);
    m.makeRotationY(Math.PI / 4).setPosition(gx - 0.3, 1, gz - 0.3);
    const dark = rgb(0x24425e);
    b.add(m, 0, 1.5, 0, 1.3, 1.6, 0.9, dark, Tile.rough);
    b.add(m, 0, 2.75, 0.15, 1, 0.9, 0.9, dark, Tile.rough);
    for (const s of [-1, 1]) {
      b.add(m, s * 0.95, 2.1, 0.3, 0.5, 1.7, 0.5, dark, Tile.rough);
      b.add(m, s * 0.4, 0.4, 0, 0.55, 0.9, 0.6, dark, Tile.rough);
      b.add(m, s * 0.62, 3.4, 0, 0.26, 0.9, 0.26, rgb(0x6a8aa8), Tile.rough);
      b.add(m, s * 0.24, 2.85, 0.62, 0.22, 0.14, 0.06, rgb(0xff6b52), 0, 1.6);
    }
    // Its ice is a cage of edges and shards, so you can see in.
    for (const s of [-1, 1]) for (const c of [-1, 1]) b.add(m, s * 1.5, 2, c * 1.05, 0.34, 4, 0.34, rgb(0xaee4ff), Tile.ice, 0.25);
    for (const y of [0.15, 3.95]) for (const c of [-1, 1]) b.add(m, 0, y, c * 1.05, 3.2, 0.3, 0.34, rgb(0xd8f4ff), Tile.ice, 0.25), b.add(m, c * 1.5, y, 0, 0.34, 0.3, 2.2, rgb(0xd8f4ff), Tile.ice, 0.25);
    b.add(m, 0, 4.15, 0, 3.4, 0.24, 2.5, rgb(0xffffff), Tile.snow);
    // Pines with snow on.
    for (const [i, j] of [[1, 8], [2, 14], [19, 5], [18, 15], [8, 1]] as const) {
      if (!room.open(i, j)) continue;
      room.block(i, j);
      const x = room.cx(i);
      const z = room.cz(j);
      const y = room.ground(x, z);
      b.box(x, y + 0.4, z, 0.3, 0.8, 0.3, rgb(0x4a3a3a), Tile.bark);
      const n = i + j > 22 ? 3 : 5;
      for (let k = 0; k < n; k++) {
        const s = 1.7 - k * (1.4 / n);
        b.box(x, y + 0.9 + k * 0.5, z, s, 0.3, s, rgb(0x2f6a6a), Tile.leaf);
        b.box(x, y + 1.08 + k * 0.5, z, s * 0.86, 0.12, s * 0.86, rgb(0xffffff), Tile.snow);
      }
    }
    for (const [i, j] of [[20, 12], [7, 2], [2, 11]] as const) if (room.open(i, j)) room.block(i, j), d.brazier(room.cx(i), room.ground(room.cx(i), room.cz(j)), room.cz(j));
    room.heap(5, 16, 1, 2);
    room.heap(17, 4, 1, 2);
    room.add(new Scenery(w, () => {}, (dt) => {
      const f = w.stage.focus;
      if (Math.random() < dt * 34) w.parts.burst(f.x + range(Math.random, -13, 11), 9, f.z + range(Math.random, -13, 11), { color: 0xffffff, count: 1, speed: 0.7, up: -1.6, gravity: 0.5, dirX: 0.8, size: 0.1, life: 5, drag: 0, glow: 0.3, world: true });
    }));
  },
};
