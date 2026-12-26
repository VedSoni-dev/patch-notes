// Jointed characters made of boxes. A Bone is a joint; its boxes move with it.
import { Object3D, Vector3 } from "three";
import type { BoxBatch, Rgb } from "../gfx/batch.ts";
import { rgb } from "../gfx/batch.ts";
import type { Particles } from "../gfx/particles.ts";

/** x, y, z, width, height, depth, colour, tile, glow */
export type Box = readonly [number, number, number, number, number, number, number, number?, number?];
interface Packed { x: number; y: number; z: number; sx: number; sy: number; sz: number; c: Rgb; tile: number; glow: number }

export class Bone extends Object3D {
  boxes: Packed[] = [];
  readonly rest: Vector3;
  constructor(name: string, x: number, y: number, z: number, boxes: readonly Box[] = []) {
    super();
    this.name = name;
    this.position.set(x, y, z);
    this.rest = this.position.clone();
    this.rotation.order = "YXZ";
    this.setBoxes(boxes);
  }
  setBoxes(boxes: readonly Box[]) {
    this.boxes = boxes.map((b) => ({ x: b[0], y: b[1], z: b[2], sx: b[3], sy: b[4], sz: b[5], c: rgb(b[6]), tile: b[7] ?? 0, glow: b[8] ?? 0 }));
  }
}

const v = new Vector3();

export class Rig {
  readonly root = new Bone("root", 0, 0, 0);
  private bones = new Map<string, Bone>([["root", this.root]]);

  bone(name: string, parent: string, x: number, y: number, z: number, boxes: readonly Box[] = []): Bone {
    const b = new Bone(name, x, y, z, boxes);
    this.get(parent).add(b);
    this.bones.set(name, b);
    return b;
  }
  get(name: string): Bone {
    const b = this.bones.get(name);
    if (!b) throw new Error(`No bone called ${name}`);
    return b;
  }
  /** Volume-preserving squash. Positive is tall and thin, negative is short and wide. */
  squash(s: number, scale = 1) {
    const y = Math.max(0.3, 1 + s);
    const x = 1 / Math.sqrt(y);
    this.root.scale.set(x * scale, y * scale, x * scale);
  }
  draw(b: BoxBatch, flash = 0, glowBoost = 0) {
    this.root.updateMatrixWorld(true);
    for (const bone of this.bones.values()) {
      if (!bone.visible) continue;
      for (const k of bone.boxes) b.add(bone.matrixWorld, k.x, k.y, k.z, k.sx, k.sy, k.sz, k.c, k.tile, k.glow * (1 + glowBoost), flash);
    }
  }
  /** Breaks the character into its own pieces. */
  shatter(p: Particles, dirX: number, dirZ: number, force: number) {
    this.root.updateMatrixWorld(true);
    const s = this.root.scale.y;
    const cx = this.root.position.x;
    const cz = this.root.position.z;
    for (const bone of this.bones.values()) {
      if (!bone.visible) continue;
      for (const k of bone.boxes) {
        v.set(k.x, k.y, k.z).applyMatrix4(bone.matrixWorld);
        const ox = v.x - cx;
        const oz = v.z - cz;
        const f = force * (0.5 + Math.random() * 0.8);
        p.chunk(v.x, v.y, v.z, dirX * f + ox * 5 + (Math.random() - 0.5) * 2, 2.5 + Math.random() * 4.5, dirZ * f + oz * 5 + (Math.random() - 0.5) * 2, k.sx * s, k.sy * s, k.sz * s, k.c, k.tile, k.glow);
      }
    }
  }
}
