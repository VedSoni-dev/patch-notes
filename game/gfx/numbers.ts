// Damage numbers built from little cubes that face the camera.
import { Matrix4 } from "three";
import { gentle } from "../core/gentle.ts";
import { ease } from "../core/math.ts";
import type { BoxBatch } from "./batch.ts";
import { rgb } from "./batch.ts";
import type { Stage } from "./stage.ts";

const FONT: Record<string, string> = {
  "0": "111101101101111", "1": "010110010010111", "2": "111001111100111", "3": "111001111001111", "4": "101101111001001",
  "5": "111100111001111", "6": "111100111101111", "7": "111001010010010", "8": "111101111101111", "9": "111101111001111",
  "!": "010010010000010", "+": "000010111010000",
};
interface N { text: string; x: number; y: number; z: number; vx: number; t: number; color: number; big: number }

export class Numbers {
  private list: N[] = [];
  private m = new Matrix4();
  add(text: string, x: number, y: number, z: number, color: number, big = 1) {
    if (this.list.length > (gentle.on ? 10 : 36)) this.list.shift();
    if (gentle.on) big = Math.min(1, big) * 0.8;
    this.list.push({ text, x, y, z, vx: (Math.random() - 0.5) * 1.6, t: 0, color, big });
  }
  step(dt: number) {
    for (const n of this.list) n.t += dt;
    this.list = this.list.filter((n) => n.t < 0.85);
  }
  draw(b: BoxBatch, stage: Stage) {
    for (const n of this.list) {
      const p = n.t / 0.85;
      const pop = p < 0.18 ? ease.outBack(p / 0.18) : p > 0.7 ? 1 - (p - 0.7) / 0.3 : 1;
      const s = 0.082 * n.big * pop;
      if (s <= 0.003) continue;
      const m = this.m.extractRotation(stage.camera.matrixWorld);
      const lift = 0.9 * ease.outCubic(p);
      m.setPosition(n.x + stage.right.x * n.vx * p, n.y + lift, n.z + stage.right.z * n.vx * p);
      const c = rgb(n.color);
      const w = n.text.length * 4 - 1;
      [...n.text].forEach((ch, k) => {
        const f = FONT[ch];
        if (!f) return;
        for (let i = 0; i < 15; i++) {
          if (f[i] !== "1") continue;
          b.add(m, (k * 4 + (i % 3) - w / 2 + 0.5) * s, (4 - Math.floor(i / 3)) * s, 0, s, s, s * 1.4, c, 0, 0.62);
        }
      });
    }
  }
}
