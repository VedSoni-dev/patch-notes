// A simple player used for automated runs. It only sees Observation and only sends inputs.
import type { InputState } from "../protocol/messages.ts";
import type { Observation } from "./api.ts";

export class Bot {
  private t = 0;
  private rollAt = 0;
  private shootAt = 0;
  /** Where it was a moment ago, to notice being stuck behind a crate. */
  private was = { x: 0, z: 0, at: 0, stuck: false };
  think(dt: number, o: Observation): InputState {
    this.t += dt;
    const out: InputState = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, down: [], pressed: [] };
    const p = o.player;
    if (p.dead) return out;
    let best: Observation["threats"][number] | null = null;
    let bestD = Infinity;
    for (const e of o.threats) {
      const d = Math.hypot(e.x - p.x, e.z - p.z);
      if (d < bestD) (best = e), (bestD = d);
    }
    const target = best ?? o.goal;
    if (target) {
      const dx = target.x - p.x;
      const dz = target.z - p.z;
      const aim = o.toScreen(target.x, target.z);
      out.aimX = aim.x;
      out.aimY = aim.y;
      let mx = dx;
      let mz = dz;
      if (best) {
        if (bestD < 1.6) (mx = -dz), (mz = dx);
        if (best.winding && bestD < 4 && this.t > this.rollAt) {
          this.rollAt = this.t + 0.8;
          mx = -dz;
          mz = dx;
          out.pressed.push("roll");
        } else if (bestD < 2.5) out.down.push("attack");
        else if (bestD > 3 && this.t > this.shootAt) {
          this.shootAt = this.t + 0.55;
          out.pressed.push("shoot");
        }
      }
      // Sidestep bullets that are coming this way, and roll if one is about to land.
      let near = 9;
      for (const b of o.bullets) {
        const bx = p.x - b.x;
        const bz = p.z - b.z;
        const d = Math.hypot(bx, bz);
        if ((bx * b.dx + bz * b.dz) / (d || 1) < 0.75 || d > near) continue;
        near = d;
        const side = bx * -b.dz + bz * b.dx > 0 ? 1 : -1;
        mx = -b.dz * side;
        mz = b.dx * side;
      }
      if (near < 1.15 && this.t > this.rollAt) {
        this.rollAt = this.t + 1.1;
        out.pressed.push("roll");
      }
      const m = o.toMove(mx, mz);
      const l = Math.hypot(m.x, m.y) || 1;
      out.moveX = m.x / l;
      out.moveY = m.y / l;
    }
    if (this.t - this.was.at > 0.7) this.was = { x: p.x, z: p.z, at: this.t, stuck: Math.hypot(p.x - this.was.x, p.z - this.was.z) < 0.25 };
    if (this.was.stuck && (out.moveX || out.moveY) && !out.down.includes("attack")) out.down.push("attack");
    if (p.hp < p.maxHp * 0.45) out.pressed.push("potion");
    if (o.promptIsBetter) out.pressed.push("use");
    return out;
  }
}
