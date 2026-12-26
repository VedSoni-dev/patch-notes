// One dungeon room. Builds it from a layout, and answers "can I stand here?", "how high is the floor?"
// and "which way to the player?"
import { gentle } from "../core/gentle.ts";
import { Vector3 } from "three";
import { clamp, damp, makeRng, pick, range, type Rng } from "../core/math.ts";
import type { World } from "../core/world.ts";
import type { Hero } from "../player/hero.ts";
import { sideTop, Tile } from "../gfx/atlas.ts";
import { rgb, type BoxBatch } from "../gfx/batch.ts";
import { Dresser, type Lamp } from "./dress.ts";
import { BACK, Cell, GATE, H, makeLayout, TERRACE, VOID, W, type Layout } from "./layout.ts";
import { CursedChest, Well } from "./curios.ts";
import type { Gadget } from "./gadgets.ts";
import { kindFor } from "./kinds/index.ts";
import type { RoomKind } from "./kinds/kind.ts";
import { drawProp, makeProp, shards, type Prop, type PropKind } from "./props.ts";
import { THEMES, type Theme } from "./themes.ts";

export { H, W } from "./layout.ts";

/** The tallest edge anyone can walk up without stairs. */
const STEP = 0.6;
const PAD = 8;
const HW = W + PAD * 2;
const HH = H + PAD * 2;

interface Sewn { id: number; thread: number; color: number; tile: number; gap: boolean }
/** Blocks that plainly don't belong here: colour, second colour for checks, texture. */
const SCRAPS: [number, number, number][] = [
  [0xe8e2f0, 0x2c2632, Tile.plain], [0xf08aa8, 0xf8d0dc, Tile.cloth], [0x8fd4ff, 0, Tile.gem], [0xffc52e, 0, Tile.gem], [0x5aa84a, 0, Tile.grass],
  [0x7a4fd0, 0, Tile.rune], [0xe07a2e, 0xf4e2b0, Tile.cloth], [0x3aa8a0, 0, Tile.glaze], [0xd8cbb8, 0, Tile.books], [0xf0e6c8, 0xc8483c, Tile.plain], [0x4668c8, 0, Tile.cloth],
];

export interface Body { x: number; z: number; y?: number }

export class Room {
  props: Prop[] = [];
  /** Everything here that can be hit, used, or stood on. See gadgets.ts. */
  readonly gadgets: Gadget[] = [];
  /** What sort of room this is. Null for the plain courtyard and boss arenas. */
  readonly kind: RoomKind | null;
  private flights: { b: Body & { vx: number; vz: number; y: number; safe?: number }; x0: number; y0: number; z0: number; x1: number; z1: number; high: number; t: number; dur: number; land: () => void }[] = [];
  private age = 0;
  gateOpen = false;
  readonly gate = { x: 0, z: -H / 2 };
  readonly theme: Theme;
  readonly plan: Layout;
  private gateLift = 0;
  private blocked = new Uint8Array(W * H);
  private flow = new Int16Array(W * H);
  private spare = new Int16Array(W * H);
  private flowAt = 0;
  private lamps: Lamp[] = [];
  readonly r: Rng;
  readonly w: World;

  readonly arena: boolean;
  /** Cells the boss has patched with spikes, and when each comes up. */
  readonly spikes = new Map<number, number>();

  constructor(w: World, seed: number, arena = false) {
    this.arena = arena;
    this.w = w;
    this.r = makeRng(seed + 1);
    // Tests and previews need an ordinary floor. They're the calm ones.
    this.kind = arena || w.io.flags.calm ? null : kindFor(w.io.seed, w.depth);
    this.plan = this.kind ? this.kind.layout(seed) : makeLayout(seed, arena);
    this.theme = { ...THEMES[Math.min(2, Math.floor((w.depth - 1) / 3))]!, ...this.kind?.look, ...(arena && w.depth < 10 ? kindFor(w.io.seed, w.depth - 1)?.look : null) }; // Arenas match the room before them.
    w.room = this; // Gadgets ask about the floor while it's being furnished.
    this.gate.x = this.cx(GATE[0]!) + 1.5;
    this.build();
    w.parts.ground = w.arcs.ground = (x, z) => this.ground(x, z);
    w.parts.isVoid = (x, z) => this.isVoid(x, z);
  }

  cx = (i: number) => i - W / 2 + 0.5;
  cz = (j: number) => j - H / 2 + 0.5;
  private ix = (x: number) => Math.floor(x + W / 2);
  private iz = (z: number) => Math.floor(z + H / 2);
  private at = (i: number, j: number) => (i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i);

  // ---- questions about the floor ----

  /** Floor height at a point. Walls and the chasm count as level ground, so effects there stay sensible. */
  ground(x: number, z: number): number {
    return this.heightOf(this.ix(x), this.iz(z));
  }
  private heightOf(i: number, j: number): number {
    const k = this.at(i, j);
    if (k >= 0) return this.plan.cells[k] === Cell.floor ? this.plan.height[k]! : 0;
    return j < 0 && GATE.includes(i) ? TERRACE : 0;
  }
  isVoid(x: number, z: number) {
    const i = this.ix(x);
    const j = this.iz(z);
    const k = this.at(i, j);
    return k >= 0 ? this.plan.cells[k] === Cell.void : i >= W || j >= H;
  }
  wet(x: number, z: number) {
    const k = this.at(this.ix(x), this.iz(z));
    return k >= 0 && this.plan.ground[k] === "water";
  }
  groundAt(x: number, z: number) {
    const k = this.at(this.ix(x), this.iz(z));
    return k < 0 ? null : this.plan.ground[k]!;
  }
  solidCell(i: number, j: number): boolean {
    if (j < 0) return !(this.gateOpen && GATE.includes(i) && j > -BACK);
    const k = this.at(i, j);
    return k < 0 || this.plan.cells[k] !== Cell.floor || this.blocked[k] !== 0;
  }
  /** Can something standing at height `y` not enter this cell? Dropping down is always allowed. */
  private barred(i: number, j: number, y: number) {
    return this.solidCell(i, j) || this.heightOf(i, j) > y + STEP;
  }
  solid(x: number, z: number, y = 0) {
    return this.barred(this.ix(x), this.iz(z), y);
  }
  stopsArrow(x: number, y: number, z: number) {
    const i = this.ix(x);
    const j = this.iz(z);
    if (this.isVoid(x, z)) return false;
    return this.solidCell(i, j) || this.heightOf(i, j) > y;
  }

  /** Pushes a circle out of anything it can't enter. Returns true if it touched something. */
  collide(p: Body, r: number): boolean {
    let hit = false;
    const y = Math.max(p.y ?? 0, this.ground(p.x, p.z));
    const i0 = this.ix(p.x - r);
    const i1 = this.ix(p.x + r);
    const j0 = this.iz(p.z - r);
    const j1 = this.iz(p.z + r);
    const out = (nx: number, nz: number, reach: number) => {
      const dx = p.x - nx;
      const dz = p.z - nz;
      const d = Math.hypot(dx, dz);
      if (d >= reach) return;
      hit = true;
      if (d > 1e-5) {
        p.x = nx + (dx / d) * reach;
        p.z = nz + (dz / d) * reach;
      } else {
        // Centre is inside something. Head for the middle of the room.
        const l = Math.hypot(p.x, p.z) || 1;
        p.x -= (p.x / l) * 0.3;
        p.z -= (p.z / l) * 0.3;
      }
    };
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++)
        if (this.barred(i, j, y)) out(clamp(p.x, i - W / 2, i + 1 - W / 2), clamp(p.z, j - H / 2, j + 1 - H / 2), r);
    for (const q of this.props)
      if (!q.fragile && Math.abs(q.x - p.x) < 1.2 && Math.abs(q.z - p.z) < 1.2 && Math.abs(q.y - y) < 0.9) out(q.x, q.z, r + q.r);
    for (const g of this.gadgets) if (g.r && g !== p && Math.abs(g.x - p.x) < 2 && Math.abs(g.z - p.z) < 2) out(g.x, g.z, r + g.r);
    return hit;
  }

  // ---- gadgets ----

  add(g: Gadget) {
    this.gadgets.push(g);
  }
  gadgetAt(x: number, z: number, r: number) {
    return this.gadgets.find((g) => g.reach && Math.hypot(g.x - x, g.z - z) < g.reach * 0.8 + r);
  }
  /** Moves someone along with the floor, without pushing them through anything. */
  carry(b: Body & { r: number }, dx: number, dz: number) {
    b.x += dx;
    b.z += dz;
    this.collide(b, b.r);
  }
  /** Somewhere to come down, up to `far` away in this direction. */
  landing(b: Body & { r: number }, dx: number, dz: number, far: number): { x: number; z: number } | null {
    for (let d = far; d > 0.7; d -= 0.4) {
      const x = b.x + dx * d;
      const z = b.z + dz * d;
      if (this.solid(x, z, 99) || [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].some(([a, c]) => this.solid(x + a!, z + c!, 99))) continue;
      if (this.gadgets.some((g) => g !== (b as unknown) && g.r && Math.hypot(g.x - x, g.z - z) < g.r + b.r)) continue;
      return { x, z };
    }
    return null;
  }
  flying(b: object) {
    return this.flights.some((f) => f.b === b);
  }
  /** Throws someone through the air. They can't act, or be hurt if they're a hero, until they land. */
  fling(b: Body & { vx: number; vz: number; y: number }, x: number, z: number, high: number, dur: number, land: () => void) {
    if (!this.flying(b)) this.flights.push({ b, x0: b.x, y0: b.y, z0: b.z, x1: x, z1: z, high, t: 0, dur, land });
  }
  private stepFlights(dt: number) {
    for (const f of [...this.flights]) {
      f.t += dt;
      const p = Math.min(1, f.t / f.dur);
      const { b } = f;
      b.x = f.x0 + (f.x1 - f.x0) * p;
      b.z = f.z0 + (f.z1 - f.z0) * p;
      b.y = f.y0 + (this.ground(f.x1, f.z1) - f.y0) * p + Math.sin(p * Math.PI) * f.high;
      if ("rolls" in b) b.safe = Math.max(b.safe ?? 0, 0.12);
      else if ("stun" in b) b.stun = Math.max(b.stun as number, 0.1);
      if (p < 1) continue;
      this.flights.splice(this.flights.indexOf(f), 1);
      if (!("dead" in b && b.dead) && !("state" in b && b.state === "dead")) f.land();
    }
  }
  private offering(h: Body) {
    return this.w.loot.nearBy.get(h) ? undefined : this.gadgets.find((g) => Math.hypot(g.x - h.x, g.z - h.z) < g.r + 1.1 && g.offer(h as Hero));
  }
  /** Run for each hero in turn: is there something here to use, and are they using it? */
  reach(h: Hero) {
    if (h.state !== "dead" && this.w.input.pressed.includes("use")) this.offering(h)?.use(h);
  }
  hintFor(h: Hero): string {
    return this.offering(h)?.offer(h) || (this.kind && this.age < 6 && !this.gateOpen ? `${this.kind.name}. ${this.kind.tip}` : "");
  }

  /** Can you walk in a straight line between these two points? */
  clear(x0: number, z0: number, x1: number, z1: number): boolean {
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.3);
    let y = this.ground(x0, z0);
    for (let k = 1; k < n; k++) {
      const x = x0 + ((x1 - x0) * k) / n;
      const z = z0 + ((z1 - z0) * k) / n;
      if (this.solid(x, z, y)) return false;
      y = this.ground(x, z);
    }
    // Nothing solid standing on the line, either. Something right at the far end is fine: that's the target.
    const l2 = (x1 - x0) ** 2 + (z1 - z0) ** 2 || 1;
    return !this.gadgets.some((g) => {
      if (!g.r) return false;
      const p = ((g.x - x0) * (x1 - x0) + (g.z - z0) * (z1 - z0)) / l2;
      return p > 0 && p < 1 && Math.hypot(x0 + (x1 - x0) * p - g.x, z0 + (z1 - z0) * p - g.z) < g.r + 0.3 && Math.hypot(g.x - x1, g.z - z1) > g.r + 0.6;
    });
  }

  /** Direction for a walker to reach the player, using the stairs if it has to. */
  steer(x: number, z: number): { x: number; z: number } {
    return this.follow(this.flow, x, z, this.w.hero.x, this.w.hero.z);
  }
  /** The same, but towards any point. Slower, so only for one walker at a time. */
  route(x: number, z: number, toX: number, toZ: number): { x: number; z: number } {
    this.flood(this.spare, toX, toZ);
    return this.follow(this.spare, x, z, toX, toZ);
  }
  private follow(flow: Int16Array, x: number, z: number, toX: number, toZ: number): { x: number; z: number } {
    let tx = toX;
    let tz = toZ;
    if (!this.clear(x, z, toX, toZ)) {
      const i = this.ix(x);
      const j = this.iz(z);
      const y = this.ground(x, z);
      let best = Infinity;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const k = this.at(i + di, j + dj);
          if (k < 0 || this.barred(i + di, j + dj, y) || (di && dj && (this.barred(i + di, j, y) || this.barred(i, j + dj, y)))) continue;
          const f = flow[k]!;
          if (f >= 0 && f < best) (best = f), (tx = this.cx(i + di)), (tz = this.cz(j + dj));
        }
    }
    const dx = tx - x;
    const dz = tz - z;
    const l = Math.hypot(dx, dz) || 1;
    return { x: dx / l, z: dz / l };
  }

  /** A free cell the player can be reached from. */
  randomSpot(minFromHero: number): { x: number; z: number } {
    this.flood();
    for (let n = 0; n < 300; n++) {
      const i = 1 + Math.floor(Math.random() * (W - 2));
      const j = 1 + Math.floor(Math.random() * (H - 2));
      const x = this.cx(i);
      const z = this.cz(j);
      if (this.flow[j * W + i]! >= 0 && !this.wet(x, z) && Math.hypot(x - this.w.hero.x, z - this.w.hero.z) >= minFromHero && !this.propAt(x, z, 0.4).length) return { x, z };
    }
    return { x: 0, z: 0 };
  }

  propAt(x: number, z: number, r: number) {
    return this.props.filter((p) => Math.hypot(p.x - x, p.z - z) < r + p.r);
  }
  breakProp(p: Prop, dx: number, dz: number) {
    const n = this.props.indexOf(p);
    if (n < 0) return;
    this.props.splice(n, 1);
    const { w } = this;
    const pot = p.fragile;
    w.parts.burst(p.x, pot ? 0.3 : 0.5, p.z, {
      color: shards(p), count: pot ? 11 : p.kind === "hay" ? 26 : 18, speed: 3, up: pot ? 4 : 5, size: pot ? 0.17 : 0.24, life: 1.1,
      dirX: dx * 3, dirZ: dz * 3, tile: pot ? Tile.glaze : p.kind === "hay" ? Tile.bark : Tile.plank, spread: 0.5,
    });
    w.sound(pot ? "smash" : p.kind === "hay" ? "hop" : "crack", p.x, pot ? 0.8 : 1, pot ? 0.9 + p.size * 0.3 : 1);
    w.stage.shake(pot ? 0.05 : 0.12);
    if (Math.random() < (pot ? 0.45 : 1)) w.loot.gold(p.x, p.z, 1 + Math.floor(Math.random() * 2));
    if (Math.random() < (pot ? 0.05 : 0.22)) w.loot.arrows(p.x, p.z);
  }
  /** Anything heavy or fast goes straight through pottery. */
  trample(b: Body, r: number, vx: number, vz: number) {
    const s = Math.hypot(vx, vz) || 1;
    for (const p of this.props) if (p.fragile && Math.hypot(p.x - b.x, p.z - b.z) < r + p.r) return this.breakProp(p, vx / s, vz / s);
  }

  // ---- every frame ----

  step(dt: number) {
    this.age += dt;
    for (const g of this.gadgets) g.step(dt);
    this.stepFlights(dt);
    this.gateLift = damp(this.gateLift, this.gateOpen ? 1 : 0, this.gateOpen ? 2.2 : 9, dt);
    this.flowAt -= dt;
    if (this.flowAt <= 0) {
      this.flowAt = 0.2;
      this.flood();
    }
    const { parts, stage } = this.w;
    if (Math.random() < dt * 11) {
      const l = pick(Math.random, this.lamps);
      if (l) parts.burst(l.x, l.y + 0.1, l.z, { color: this.theme.flame ?? [0xffb347, 0xff7a2a], count: 1, speed: 0.4, up: 1.3, gravity: -0.8, size: 0.06, life: 1.3, glow: 2.4, world: true });
    }
    if (this.spikes.size) for (const h of this.w.standing) {
      const k = this.at(this.ix(h.x), this.iz(h.z));
      const since = this.w.time - (this.spikes.get(k) ?? Infinity);
      if (since > 0 && this.spikesUp(since) > 0.6) h.hurt(9, h.x - h.vx * 0.1, h.z - h.vz * 0.1);
    }
    const f = stage.focus;
    const lava = this.theme.abyss === "lava";
    if (Math.random() < dt * 9)
      parts.burst(f.x + range(Math.random, -12, 12), range(Math.random, 0.4, 3.4), f.z + range(Math.random, -12, 12), {
        color: lava ? 0xff8a3a : this.theme.crystals ?? 0xffe9c4, count: 1, speed: 0.3, up: lava ? 0.9 : 0.2, gravity: lava ? -0.4 : -0.02, size: 0.04, life: 4, glow: lava ? 1.6 : 0.5, world: true,
      });
  }

  /** Walks outward from the player, only along edges an enemy could cross towards them. */
  private flood(flow = this.flow, toX?: number, toZ?: number) {
    flow.fill(-1);
    const from = toX === undefined ? (this.w.standing.length ? this.w.standing : [this.w.hero]) : [{ x: toX, z: toZ! }];
    const queue = from.map((p) => clamp(this.iz(p.z), 0, H - 1) * W + clamp(this.ix(p.x), 0, W - 1));
    for (const k of queue) flow[k] = 0;
    const full = new Set(this.gadgets.filter((g) => g.r).map((g) => this.at(this.ix(g.x), this.iz(g.z))));
    for (let q = 0; q < queue.length; q++) {
      const k = queue[q]!;
      const a = k % W;
      const b = (k - a) / W;
      const y = this.heightOf(a, b);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const n = this.at(a + di, b + dj);
        if (n < 0 || flow[n] !== -1 || full.has(n) || this.solidCell(a + di, b + dj) || y > this.plan.height[n]! + STEP) continue;
        flow[n] = flow[k]! + 1;
        queue.push(n);
      }
    }
  }

  /** Spikes rise and sink on a slow beat, so there's always a safe moment to cross. */
  private spikesUp(since: number) {
    const p = (since % 2.6) / 2.6;
    return p < 0.12 ? p / 0.12 : p < 0.5 ? 1 : p < 0.62 ? 1 - (p - 0.5) / 0.12 : 0;
  }
  /** Lays a coral patch of spikes, centred on a point. */
  spike(x: number, z: number, size: number) {
    const i0 = this.ix(x) - (size >> 1);
    const j0 = this.iz(z) - (size >> 1);
    for (let j = j0; j < j0 + size; j++) for (let i = i0; i < i0 + size; i++) if (!this.solidCell(i, j) && this.at(i, j) >= 0) this.spikes.set(j * W + i, this.w.time + 0.9);
  }
  private drawSpikes(b: BoxBatch) {
    const coral = rgb(0xff6b52);
    for (const [k, from] of this.spikes) {
      const i = k % W;
      const j = (k - i) / W;
      const x = this.cx(i);
      const z = this.cz(j);
      const y = this.heightOf(i, j);
      const up = this.w.time > from ? this.spikesUp(this.w.time - from) : 0;
      b.box(x, y + 0.02, z, 0.98, 0.06, 0.98, rgb(0x4a2a34), Tile.rough);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
        if (!this.spikes.has((j + dz) * W + i + dx)) b.box(x + dx * 0.47, y + 0.07, z + dz * 0.47, dx ? 0.06 : 1, 0.06, dx ? 1 : 0.06, coral, 0, 1);
      for (const a of [-0.26, 0.26])
        for (const c of [-0.26, 0.26]) {
          b.box(x + a, y + 0.06, z + c, 0.2, 0.04, 0.2, coral, 0, 0.3 + up * 0.5);
          if (up > 0.02) b.box(x + a, y + up * 0.24, z + c, 0.15, up * 0.48, 0.15, rgb(0xb9bfca), Tile.metal), b.box(x + a, y + up * 0.56, z + c, 0.07, up * 0.2, 0.07, rgb(0xe8ecf4), Tile.metal);
        }
    }
  }

  draw(b: BoxBatch) {
    const time = this.w.time;
    this.drawSpikes(b);
    for (const g of this.gadgets) g.draw(b);
    const fire = this.theme.flame ?? [0xffa524, 0xf2600e, 0xb02c0c];
    this.w.stage.lamps.forEach((l, n) => {
      const s = this.lamps[n];
      l.intensity = s ? (s.flame ? 19 : 11) * (gentle.on ? 0.86 : 0.86 + 0.1 * Math.sin(time * 9 + s.seed) + 0.06 * Math.sin(time * 23 + s.seed * 3)) : 0;
    });
    for (const s of this.lamps) {
      if (!s.flame) continue;
      for (let k = 0; k < 7; k++) {
        const p = (time * 1.7 + k / 7 + s.seed) % 1;
        const size = 0.36 * (1 - p) + 0.05;
        b.box(s.x + Math.sin(time * 7 + k * 2) * 0.13, s.y - 0.35 + p * 1.15, s.z + Math.cos(time * 6 + k * 3) * 0.13, size, size * 1.2, size, rgb(fire[p < 0.25 ? 0 : p < 0.65 ? 1 : 2]!), 0, 1.1);
      }
    }
    const iron = rgb(0x5a5665);
    const lift = this.gateLift * 3.2;
    const { x: gx, z: gz } = this.gate;
    const y0 = TERRACE;
    for (let k = 0; k < 8; k++) {
      b.box(gx - 1.75 + k * 0.5, y0 + 1.75 + lift / 2, gz - 0.15, 0.16, 3.5 - lift, 0.16, iron, Tile.metal);
      b.box(gx - 1.75 + k * 0.5, y0 + lift + 0.05, gz - 0.15, 0.1, 0.2, 0.1, iron, Tile.metal);
    }
    for (const y of [0.7, 1.8, 2.9]) if (y + lift < 3.5) b.box(gx, y0 + y + lift, gz - 0.15, 4, 0.16, 0.24, iron, Tile.metal);
    // Chevrons on the floor that march towards the way out.
    if (this.gateLift > 0.3)
      for (let k = 0; k < 5; k++) {
        const p = (time * 0.6 + k / 5) % 1;
        const cz = gz + 5 - p * 5.2;
        for (let n = -2; n <= 2; n++) {
          const z = cz + Math.abs(n) * 0.24;
          b.box(gx + n * 0.24, this.ground(gx, z) + 0.05, z, 0.22, 0.04, 0.22, rgb(0xe6f22e), 0, Math.sin(p * Math.PI) * 1.2);
        }
      }
    for (const p of this.props) drawProp(b, p);
  }

  // ---- construction ----

  private build() {
    const { plan, r, theme: t, w } = this;
    const b = w.stage.world;
    const d = new Dresser(b, r, t);
    const heights = new Float32Array(HW * HH).fill(VOID);
    const mark = (i: number, j: number, h: number) => (heights[(j + PAD) * HW + i + PAD] = h);
    const k = (i: number, j: number) => j * W + i;
    const isFloor = (i: number, j: number) => this.at(i, j) >= 0 && plan.cells[k(i, j)] !== Cell.void;
    const tint = (c: number, amt = 0.05): [number, number, number] => {
      const f = 1 + (r() - 0.5) * 2 * amt;
      const [x, y, z] = rgb(c);
      return [x * f, y * f, z * f];
    };
    const masonry = (i: number, y: number, j: number) => {
      if (t.wall) return pick(r, t.wall);
      const n = plan.noise(i * 1.7 + y * 2.3 + 40, j * 1.7 - y * 1.9 + 40);
      const q = r();
      return n > 0.6 ? Tile.brickMoss : n < 0.34 ? (q < 0.5 ? Tile.cobble : Tile.brickCrack) : q < 0.06 ? Tile.chisel : Tile.brick;
    };
    b.begin();
    const sewn = this.sew(isFloor);

    // Ground.
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        if (!isFloor(i, j)) continue;
        const wall = plan.cells[k(i, j)] === Cell.wall;
        const h = wall ? 0 : plan.height[k(i, j)]!;
        const x = this.cx(i);
        const z = this.cz(j);
        const n = plan.noise(i + 11, j + 3);
        const g = plan.ground[k(i, j)]!;
        mark(i, j, h);
        const side = n > 0.55 ? Tile.brickMoss : r() < 0.2 ? Tile.brickCrack : Tile.brick;
        const top = {
          path: () => [t.path, n > 0.62 ? Tile.paveMoss : Tile.pave],
          slab: () => [t.stone, n > 0.56 ? Tile.brickMoss : r() < 0.16 ? Tile.brickCrack : Tile.brick],
          terrace: () => [t.stone, n > 0.6 ? Tile.brickMoss : r() < 0.1 ? Tile.chisel : Tile.pave],
          timber: () => [t.timber, Tile.plank],
          chisel: () => [t.chisel, Tile.chisel],
          wild: () => [t.wild, Tile[t.wildTile]],
          water: () => [t.stoneDark, Tile.cobble],
          logs: () => [t.logEnd, Tile.logTop],
          cobble: () => [t.cobble, n > 0.52 ? Tile.cobbleMoss : Tile.cobble],
          check: () => [(i + j) % 2 ? t.path : t.cobble, Tile.rough],
          carpet: () => [j === 8 || j === 10 ? (i % 2 ? t.trim : t.cloth) : t.cloth, Tile.cloth],
          ice: () => [0xa8dcf4, Tile.ice],
          grate: () => [t.path, Tile.grate],
          belt: () => [0x3a3640, Tile.metal],
        }[g]() as [number, number];
        const own = g === "logs" ? Tile.bark : g === "wild" ? Tile.dirt : side;
        const patch = sewn.get(k(i, j));
        if (patch) (top[0] = patch.color), (top[1] = patch.tile);
        // A block drawn in two parts, so its sides can be a different colour from its top.
        b.box(x, h - 0.06, z, 1, 0.12, 1, tint(top[0], g === "wild" ? 0.09 : 0.035), sideTop(g === "wild" || patch ? top[1] : own, top[1]));
        if (patch) this.seams(b, sewn, i, j, h, patch);
        const low = Math.min(isFloor(i + 1, j) ? plan.height[k(i + 1, j)]! : -9, isFloor(i, j + 1) ? plan.height[k(i, j + 1)]! : -9);
        const deep = low < -5 ? h - 5 - Math.floor(r() * 5) : Math.min(low, h) - 0.6;
        for (let y = h - 0.12; y > deep; y -= 1)
          b.box(x, y - 0.5, z, 0.998, 1, 0.998, tint(own === Tile.bark ? t.log : own === Tile.dirt ? 0x6b4a34 : t.stoneDark), y < -1 && own === Tile.dirt ? Tile.cobble : own);
        if (g === "water") b.box(x, -0.17, z, 1, 0.03, 1, rgb(t.water), Tile.water, 0.12);
        if (g === "logs" && h === 0) b.box(x, 0.03, z, 0.94, 0.08, 0.94, tint(t.logEnd), Tile.logTop);
        if (g === "logs" && h > 0) b.box(x, h + 0.02, z, 0.96, 0.06, 0.96, tint(t.logEnd), Tile.logTop);
        // Half steps get a lip, so each one reads as two treads.
        if (h === 0.5 && g === "chisel") {
          if (j === plan.back) b.box(x, 0.12, z + 0.62, 1, 0.25, 0.26, tint(t.chisel), Tile.rough);
          else b.box(x + 0.62, 0.12, z, 0.26, 0.25, 1, tint(t.chisel), Tile.rough);
        }
        if (!wall && !patch) this.decorate(d, b, i, j, h, n);
      }

    // Posts by the stairs carry lamps.
    plan.posts.forEach((p, n) => {
      const x = this.cx(p.i);
      const z = this.cz(p.j);
      const tall = n < 4 ? 2 : 3;
      for (let y = 0; y < tall; y++) b.box(x, y + 0.5, z, y ? 0.86 : 1, 1, y ? 0.86 : 1, tint(t.stone), y === tall - 1 ? Tile.chisel : masonry(p.i, y, p.j));
      b.box(x, tall + 0.08, z, 1.08, 0.16, 1.08, tint(t.chisel), Tile.rough);
      mark(p.i, p.j, tall);
      if (n === 0 || n === 3) {
        b.box(x, tall + 0.2, z, 0.5, 0.1, 0.5, rgb(0x56525f), Tile.metal);
        d.lantern(x, tall + 0.55, z);
      } else if (n === 4) d.vines(x, tall, z + 0.44, false, 2);
      else d.fern(x, tall + 0.14, z, 0.8);
    });

    this.rails(b, d, isFloor, tint);
    this.walls(b, d, mark, masonry, tint);
    this.beyond(b, d);
    this.furnish(d);
    b.end();
    w.stage.lamps.forEach((l) => l.color.set(t.lamp ?? 0xffa75c));

    w.stage.setHeights(heights, [-W / 2 - PAD, -H / 2 - PAD, HW, HH]);
    w.stage.setMood(t.mood);
    this.lamps = d.lamps;
    w.stage.lamps.forEach((l, n) => {
      const s = this.lamps[n];
      if (s) l.position.set(s.x + 0.3, s.y + 0.25, s.z + 0.3);
    });
    w.shafts.place(
      [
        { at: new Vector3(this.cx(plan.pool.x + 2), -0.2, this.cz(plan.pool.z + 1)), width: 3.6, height: 15 },
        { at: new Vector3(this.cx(8), 0, this.cz(6)), width: 2.6, height: 15 },
        { at: new Vector3(this.cx(20), 0, this.cz(6)), width: 2.2, height: 14 },
      ],
      t.shaft, 0.13,
    );
  }

  /** Picks a spot for every patch in this save. The same patch always lands in the same place in a room. */
  private sew(isFloor: (i: number, j: number) => boolean) {
    const out = new Map<number, Sewn>();
    this.w.io.patches.slice(-60).forEach((p, id) => {
      const r = makeRng(p.seed ^ (this.w.depth * 7919));
      const look = SCRAPS[(p.seed + id * 4) % SCRAPS.length]!;
      const w = 2 + Math.floor(r() * 2);
      const d = 2 + Math.floor(r() * 2);
      // Recent patches go near the middle, where they get noticed.
      const x = Math.floor(range(r, id > this.w.io.patches.length - 4 ? 7 : 3, 19));
      const z = Math.floor(range(r, 5, 16));
      const gap = Math.floor(r() * w * d);
      for (let k = 0; k < w * d; k++) {
        const i = x + (k % w);
        const j = z + Math.floor(k / w);
        const n = j * W + i;
        if (!isFloor(i, j) || this.plan.ground[n] === "water" || this.plan.ground[n] === "logs" || this.plan.ground[n] === "belt" || this.plan.cells[n] === Cell.wall) continue;
        out.set(n, { id, thread: p.author === "boss" ? 0xff6b52 : 0xe6f22e, color: look[1] && (i + j) % 2 ? look[1] : look[0], tile: look[2], gap: k === gap });
      }
    });
    return out;
  }
  /** Glowing thread around a patch, with stitches across it, and one hole where the cost shows through. */
  private seams(b: BoxBatch, sewn: Map<number, Sewn>, i: number, j: number, h: number, p: Sewn) {
    const x = this.cx(i);
    const z = this.cz(j);
    const c = rgb(p.thread);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const n = this.at(i + dx, j + dz);
      if (n >= 0 && sewn.get(n)?.id === p.id) continue;
      b.box(x + dx * 0.47, h + 0.02, z + dz * 0.47, dx ? 0.05 : 0.94, 0.05, dx ? 0.94 : 0.05, c, 0, 0.9);
      for (const o of [-0.33, 0, 0.33]) b.box(x + dx * 0.47 + (dz ? o : 0), h + 0.04, z + dz * 0.47 + (dx ? o : 0), dx ? 0.26 : 0.06, 0.05, dx ? 0.06 : 0.26, c, 0, 0.9);
    }
    if (p.gap) {
      b.box(x, h + 0.012, z, 0.5, 0.03, 0.5, rgb(0x05070d));
      b.box(x, h + 0.02, z, 0.34, 0.03, 0.34, rgb(0xbfe4ff), 0, 1.3);
      for (const o of [-0.25, 0.25]) b.box(x + o, h + 0.03, z, 0.05, 0.04, 0.55, rgb(p.color), p.tile), b.box(x, h + 0.03, z + o, 0.55, 0.04, 0.05, rgb(p.color), p.tile);
    }
  }

  /** Small things that grow or lie around on a single cell. */
  private decorate(d: Dresser, b: BoxBatch, i: number, j: number, h: number, n: number) {
    const { plan, r, theme: t } = this;
    const g = plan.ground[j * W + i]!;
    const x = this.cx(i) + range(r, -0.2, 0.2);
    const z = this.cz(j) + range(r, -0.2, 0.2);
    const q = r();
    if (g === "wild" && t.wildTile === "snow") {
      if (q < 0.12) d.tuft(x, h, z, 4, range(r, 0.3, 0.5));
      else if (q < 0.17) d.crystals(x, h, z, t.crystals ?? 0xaee4ff, 0.5);
    } else if (g === "wild") {
      if (q < 0.62) d.tuft(x, h, z, 5 + Math.floor(r() * 5), range(r, 0.3, 0.6));
      else if (q < 0.74) d.fern(x, h, z, range(r, 0.8, 1.15));
      else if (q < 0.84) d.flower(x, h, z), d.tuft(x, h, z, 3, 0.3);
      else if (q < 0.9) d.mushrooms(x, h, z);
    } else if (g === "water") {
      if (q < 0.16) b.box(x, -0.14, z, 0.42, 0.03, 0.42, rgb(t.leaf), Tile.leaf);
      else if (q < 0.3) d.tuft(x, -0.45, z, 5, 1, t.leaf);
    } else if (g === "slab" || g === "cobble" || g === "terrace") {
      if (n > 0.55 && q < 0.4) d.tuft(x, h, z, 4, 0.3);
      else if (q < 0.035) d.rubble(x, h, z);
      else if (q < 0.055) d.bones(x, h, z);
      else if (q < 0.075 && t.crystals) d.crystals(x, h, z, t.crystals, 0.6);
    } else if (g === "path" && n > 0.62 && q < 0.25) d.tuft(x, h, z, 3, 0.22);
  }

  private rails(b: BoxBatch, d: Dresser, isFloor: (i: number, j: number) => boolean, tint: (c: number) => [number, number, number]) {
    const { plan, theme: t } = this;
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        if (!isFloor(i, j)) continue;
        const h = plan.height[j * W + i]!;
        const rail = (dx: number, dz: number) => {
          const px = this.cx(i) + dx * 0.4;
          const pz = this.cz(j) + dz * 0.4;
          const at = (((dz ? i + 2 * j : -i - 2 * j) % 3) + 3) % 3;
          b.box(px, h + 0.07, pz, dx ? 0.24 : 1, 0.16, dx ? 1 : 0.24, tint(t.chisel), Tile.rough);
          if (at === 0) {
            b.box(px, h + 0.45, pz, 0.3, 0.9, 0.3, tint(t.log), Tile.bark);
            b.box(px, h + 0.93, pz, 0.38, 0.1, 0.38, tint(t.logEnd), Tile.logTop);
          }
          for (let k = 0; k < 5; k++) {
            const o = (k + 0.5) / 5 - 0.5;
            const along = ((at + o + 3) % 3) / 3;
            const y = h + 0.78 - 0.32 * Math.sin(along * Math.PI);
            const flat = k % 2 ? 0.05 : 0.13;
            b.box(px + (dz ? o : 0), y, pz + (dx ? o : 0), dx ? 0.06 : 0.22, flat, dx ? 0.22 : 0.06, rgb(0x56525f), Tile.metal);
          }
          if (this.r() < 0.22) d.vines(px + dx * 0.1, h, pz + dz * 0.1, dx !== 0, range(this.r, 1, 3));
        };
        const bridge = i === W - 1 && j >= 8 && j <= 10;
        if (!isFloor(i + 1, j) && !bridge) rail(1, 0);
        if (!isFloor(i, j + 1)) rail(0, 1);
      }
  }

  /** Stepped masonry behind the room, with pilasters, a carved band, beams and hangings. */
  private walls(b: BoxBatch, d: Dresser, mark: (i: number, j: number, h: number) => void, masonry: (i: number, y: number, j: number) => number, tint: (c: number, a?: number) => [number, number, number]) {
    const { r, theme: t } = this;
    const stack = (i: number, j: number, depth: number, along: number) => {
      const x = this.cx(i);
      const z = this.cz(j);
      const post = depth === 1 && along % 5 === 2;
      const jag = r();
      const top = Math.max(2, Math.round((post ? 5.5 : 3.5 + depth * 0.9 + (jag < 0.25 ? 0.5 : jag > 0.86 ? 1.5 : 0)) * 2 * (t.wallTall ?? 1)) / 2);
      // Where the floor stops short of the wall, the wall carries on down into the dark.
      if (depth === 1 && this.isVoid(this.cx(Math.max(0, i)), this.cz(Math.max(0, j)))) for (let y = -1; y > -8; y--) b.box(x, y + 0.5, z, 1, 1, 1, tint(t.stoneDark), masonry(i, y, j));
      mark(i, j, top);
      // Rows hidden behind the wall in front are skipped.
      for (let y = depth === 1 ? 0 : Math.floor(2 + depth * 0.7); y < top; y++) {
        const s = Math.min(1, top - y);
        const band = depth === 1 && y === 3;
        const o = post && y < 5 ? 0.12 : 0;
        b.box(x + (i < 0 ? o : 0), y + s / 2, z + (j < 0 ? o : 0), 1, s, 1, tint(band ? t.chisel : post ? t.stone : t.stoneDark, 0.06), band ? Tile.chisel : post ? Tile.pave : masonry(i, y, j));
      }
      if (post) b.box(x, top + 0.1, z, 1.3, 0.2, 1.3, tint(t.chisel), Tile.rough);
      else if (r() < 0.3) b.box(x, top + 0.05, z, 0.96, 0.12, 0.96, tint(t.moss, 0.12), Tile.moss), r() < 0.6 && d.tuft(x, top + 0.1, z, 5, 0.45);
      if (depth === 1 && !post && r() < 0.3) d.vines(x + (i < 0 ? 0.5 : 0), range(r, 3.2, 4.4), z + (j < 0 ? 0.5 : 0), i < 0, range(r, 1.2, 3));
    };
    for (let j = 0; j < H; j++) for (let e = 1; e <= BACK; e++) stack(-e, j, e, j);
    for (let i = 0; i < W - 3; i++) if (!GATE.includes(i)) for (let e = 1; e <= BACK; e++) stack(i, -e, e, i);
    for (let e = 1; e <= BACK; e++) for (let f = 1; f <= BACK; f++) stack(-e, -f, Math.max(e, f), 0);
    // The cut ends of the walls run down into the dark.
    for (let e = 1; e <= BACK; e++)
      for (let y = -0.5; y > -8; y--) {
        b.box(this.cx(-e), y, this.cz(H - 1), 1, 1, 1, tint(t.stoneDark), Tile.brick);
        b.box(this.cx(W - 4), y, this.cz(-e), 1, 1, 1, tint(t.stoneDark), Tile.brick);
      }
    // Timber beams along the wall, with their ends poking out.
    for (const y of t.plain ? [] : [2.55]) {
      b.box(-W / 2 + 0.1, y, 0, 0.24, 0.24, H, rgb(t.log), Tile.bark);
      b.box(this.cx(6), y, -H / 2 + 0.1, 13, 0.24, 0.24, rgb(t.log), Tile.bark);
      for (let q = 0; q < H; q += 5) b.box(-W / 2 + 0.2, y, this.cz(q), 0.4, 0.34, 0.34, rgb(t.logEnd), Tile.logTop);
    }

    // Gate arch, passage, and the warm light at the end of it.
    const { x: gx, z: gz } = this.gate;
    const g = TERRACE;
    for (const i of GATE)
      for (let e = 1; e <= BACK; e++) {
        mark(i, -e, e === BACK ? 5 : g);
        b.box(this.cx(i), g - 0.5, this.cz(-e), 1, 1, 1, tint(t.path), Tile.pave);
        for (let y = 4; y < 5 + Math.floor(e * 0.7); y++) if (e > 1) b.box(this.cx(i), y + 0.5, this.cz(-e), 1, 1, 1, tint(t.stoneDark), masonry(i, y, -e));
      }
    for (const s of [-1, 1]) {
      for (let y = 0; y < 6; y++) b.box(gx + s * 2.45, y + 0.5, gz - 0.1, y % 2 ? 1 : 1.16, 1, y % 2 ? 1.3 : 1.46, tint(t.stone), y === 4 ? Tile.chisel : Tile.brick);
      b.box(gx + s * 2.45, 6.12, gz - 0.1, 1.4, 0.26, 1.7, tint(t.chisel), Tile.rough);
      d.banner(gx + s * 2.45, 3.4, gz + 0.66, false, 1.8);
    }
    for (let q = -2; q <= 2; q++) b.box(gx + q * 0.82, 4.95 + (2 - Math.abs(q)) * 0.13, gz - 0.2, 0.78, 0.95, 1.05, tint(q ? t.stone : t.trim), q ? Tile.rough : Tile.rune);
    b.box(gx, g + 1.6, gz - BACK + 0.2, 4, 3.4, 0.2, rgb(0xff9a45), Tile.brick, 0.6);
    if (t.plain) return;
    d.wallLantern(-W / 2, 3.1, this.cz(2), true);
    d.wallLantern(-W / 2, 3.1, this.cz(17), true);
    d.wallLantern(this.cx(7), 3.1, -H / 2, false);
    d.banner(-W / 2 + 0.02, 3.2, this.cz(5), true);
    d.banner(-W / 2 + 0.02, 3.2, this.cz(14), true);
    d.banner(this.cx(4), 3.2, -H / 2 + 0.02, false);
    d.banner(this.cx(10), 3.2, -H / 2 + 0.02, false);
  }

  /** The bridge, and everything standing in the chasm. */
  private beyond(b: BoxBatch, d: Dresser) {
    const { r, theme: t } = this;
    for (let k = 0; k < 10; k++) {
      const x = W / 2 + 0.5 + k;
      for (let q = 0; q < 6; q++) if (k < 1 || r() > 0.05) b.box(x - 0.42 + (q % 2) * 0.02 + (q >> 1) * 0.33, -0.1 - r() * 0.05, -0.5, 0.29, 0.14, 3.1 + r() * 0.24, rgb(pick(r, [t.timber, 0x8a6240, 0x7a5535])), Tile.plank);
      for (const s of [-1, 1]) {
        if (k % 3 === 0) b.box(x, 0.35, -0.5 + s * 1.62, 0.24, 1.5, 0.24, rgb(t.log), Tile.bark), b.box(x, 1.14, -0.5 + s * 1.62, 0.32, 0.1, 0.32, rgb(t.logEnd), Tile.logTop);
        for (let q = 0; q < 4; q++) {
          const u = ((k % 3) + (q + 0.5) / 4) / 3;
          b.box(x - 0.375 + q * 0.25, 0.95 - 0.35 * Math.sin(u * Math.PI), -0.5 + s * 1.62, 0.26, 0.09, 0.09, rgb(0xb09468), Tile.cloth);
        }
        b.box(x, -0.3, -0.5 + s * 1.2, 1, 0.24, 0.24, rgb(t.log), Tile.bark);
      }
    }
    for (const y of [0.45, 0.85]) b.box(W / 2 - 0.1, y, -0.5, 0.16, 0.2, 3.1, rgb(t.timber), Tile.plank);
    const lava = t.abyss === "lava";
    if (lava)
      for (let i = -16; i < 30; i++) for (let j = -16; j < 30; j++) if (i > 11 || j > 9 || i + j > 14) b.box(i, -7.4, j, 1, 0.4, 1, rgb(0xff6a14), Tile.lava, 1.1);
    for (let k = 0; k < 44; k++) {
      const front = r() < 0.55;
      const x = front ? range(r, -14, 20) : range(r, W / 2 + 1.5, W / 2 + 9);
      const z = front ? range(r, H / 2 + 1.5, H / 2 + 9) : range(r, -12, 16);
      if (Math.abs(z + 0.5) < 2.6 && x > W / 2 - 1) continue;
      d.chasmPillar(Math.round(x), Math.round(z), -2 - Math.floor(r() * 5) * 0.75, r() < 0.3 ? 2 : 1);
    }
    for (const [x, z] of [[W / 2 + 5.5, -7], [W / 2 + 7, 6], [-9, H / 2 + 5]] as const) d.chain(x, z, 9, -7, 1.5);
  }

  /** Furniture against the walls, and piles of things to smash. */
  private furnish(d: Dresser) {
    const { plan, r } = this;
    if (this.kind) {
      this.kind.furnish(this, d, this.w.stage.world);
      this.curio();
      return;
    }
    const taken = this.taken;
    const open = (i: number, j: number) => this.open(i, j) && plan.ground[j * W + i] !== "path";
    const block = (i: number, j: number) => this.block(i, j);
    const wall: [number, number, boolean][] = [];
    for (let i = 1; i < 12; i++) wall.push([i, 0, false]);
    for (let j = 2; j < H - 4; j++) wall.push([0, j, true]);
    wall.sort(() => r() - 0.5);
    let shelves = 0;
    let racks = 0;
    for (const [i, j, side] of wall) {
      if (!open(i, j)) continue;
      const x = this.cx(i) - (side ? 0.22 : 0);
      const z = this.cz(j) - (side ? 0 : 0.22);
      if (shelves < 5) shelves++, block(i, j), d.shelf(x, TERRACE, z, side);
      else if (racks < 2) racks++, block(i, j), d.rack(x, TERRACE, z, side);
      else if (racks < 6) racks++, taken.add(j * W + i), d.candles(x, TERRACE, z);
    }
    // One guardian on the corner of the terrace.
    if (this.arena) {
      for (const [i, j] of [[1, 4], [1, 14], [21, 4], [6, 17]] as const) if (open(i, j)) block(i, j), d.brazier(this.cx(i), 0, this.cz(j));
      return;
    }
    if (open(1, 1)) block(1, 1), d.statue(this.cx(1), TERRACE, this.cz(1), Math.PI / 4);
    const px = plan.plaza;
    d.rug(this.cx(plan.back === 4 ? 6 : 7), TERRACE, this.cz(1) + 0.4, 3.5, 1.75);
    d.rug(this.cx(px.x), 0, this.cz(px.z), 2.75, 2.75);

    const fires = [[px.x + 7, 7], [plan.pool.x - 2, 12], [px.x + 4, 16]] as const;
    for (const [i, j] of fires) if (open(i, j)) block(i, j), d.brazier(this.cx(i), this.ground(this.cx(i), this.cz(j)), this.cz(j));
    const li = px.x - 3;
    if (open(li, 5)) block(li, 5), d.lampPost(this.cx(li), this.ground(this.cx(li), this.cz(5)), this.cz(5), 0, 1);
    if (open(20, 12)) block(20, 12), d.lampPost(this.cx(20), this.ground(this.cx(20), this.cz(12)), this.cz(12), -1, 0);
    if (open(8, 12)) taken.add(12 * W + 8), taken.add(12 * W + 9);

    const heap = (i: number, j: number, big: number, pots: number) => this.heap(i, j, big, pots);
    heap(2, plan.back + 1, 2, 2);
    heap(10, 1, 1, 3);
    heap(20, 5, 2, 2);
    heap(19, 14, 1, 2);
    heap(plan.left + 1, H - 4, 2, 2);
    heap(plan.left + 1, plan.back + 1, 1, 3);
    heap(12, plan.back + 1, 1, 2);
    heap(1, plan.stairRow + 4, 1, 3);
    heap(16, 15, 0, 3);
    this.curio();
  }

  private taken = new Set<number>();
  /** Is this cell free to put something on? */
  open(i: number, j: number) {
    const k = this.at(i, j);
    return k >= 0 && this.plan.cells[k] === Cell.floor && !this.blocked[k] && !this.taken.has(k) && this.plan.ground[k] !== "water";
  }
  /** Makes a cell solid. */
  block(i: number, j: number) {
    this.blocked[j * W + i] = 1;
  }
  put(kind: PropKind, x: number, z: number, yaw?: number) {
    const p = makeProp(kind, x, this.ground(x, z), z, this.r);
    if (yaw !== undefined) p.yaw = yaw + (this.r() - 0.5) * 0.3;
    this.props.push(p);
  }
  /** A tidy heap: something big at the back with pots gathered around it. */
  heap(i: number, j: number, big: number, pots: number) {
    const { r } = this;
    const spots = [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1]].map(([a, b]) => [i + a!, j + b!] as const).filter(([a, b]) => this.open(a, b) && this.plan.ground[b * W + a] !== "path");
    spots.slice(0, big).forEach(([a, b]) => {
      this.taken.add(b * W + a);
      this.put(pick(r, ["crate", "crate", "barrel", "hay"] as const), this.cx(a) + range(r, -0.06, 0.06), this.cz(b) + range(r, -0.06, 0.06));
    });
    for (const [a, b] of spots.slice(big)) {
      this.taken.add(b * W + a);
      for (let n = 0; n < pots; n++) {
        const q = (n / pots) * 6.28 + r();
        this.put(pick(r, ["jar", "vase", "bowl"] as const), this.cx(a) + Math.cos(q) * 0.3, this.cz(b) + Math.sin(q) * 0.3);
      }
    }
  }
  /** Most rooms hide one oddity, somewhere out of the way that can be walked to. */
  private curio() {
    const { r } = this;
    const luck = r();
    if (luck > 0.7 || this.w.io.flags.calm) return;
    this.flood(this.spare, this.cx(W - 2), this.cz(9));
    for (let n = 0; n < 80; n++) {
      const i = 2 + Math.floor(r() * 18);
      const j = 3 + Math.floor(r() * 14);
      const x = this.cx(i);
      const z = this.cz(j);
      const around = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
      if ((j > 6 && j < 12 && i > 12) || (GATE.includes(i) && j < 8) || !around.every(([a, b]) => this.open(i + a!, j + b!) && this.spare[(j + b!) * W + i + a!]! >= 0 && this.ground(x, z) === this.heightOf(i + a!, j + b!) && !["belt", "ice"].includes(this.plan.ground[(j + b!) * W + i + a!]!))) continue;
      if (this.propAt(x, z, 1).length || this.gadgets.some((q) => (q.r || q.reach) && Math.hypot(q.x - x, q.z - z) < q.r + q.reach + 1.6)) continue;
      if (this.kind?.id === "clockwork" && Math.hypot(i - 10.5, j - 9.5) < 8) continue;
      if (this.kind?.id === "mine" && [5, 6, 7, 12, 13, 14].includes(j)) continue;
      this.block(i, j);
      this.add(luck < 0.38 ? new Well(this.w, x, z) : new CursedChest(this.w, x, z));
      return;
    }
  }
}
