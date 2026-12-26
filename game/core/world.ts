// Shared state that every system reads and writes.
import type { GameIO } from "../../runtime/api.ts";
import type { InputState } from "../../protocol/messages.ts";
import { Arcs } from "../gfx/arcs.ts";
import { Numbers } from "../gfx/numbers.ts";
import { Particles } from "../gfx/particles.ts";
import { Bullets } from "../rules/bullets.ts";
import { Shafts } from "../gfx/shafts.ts";
import { Stage } from "../gfx/stage.ts";
import type { Enemy } from "../enemies/enemy.ts";
import type { Hero } from "../player/hero.ts";
import type { Room } from "../rooms/room.ts";
import type { Loot } from "../loot/loot.ts";
import type { Shots } from "../rules/shots.ts";
import { gentle } from "./gentle.ts";
import { clamp, makeRng, type Rng } from "./math.ts";

export class World {
  readonly stage: Stage;
  readonly arcs: Arcs;
  readonly shafts: Shafts;
  readonly parts = new Particles();
  readonly numbers = new Numbers();
  readonly rng: Rng;
  readonly io: GameIO;
  /** Whichever hero is being updated right now, or the one the current enemy is after. */
  hero!: Hero;
  /** Everyone playing. The host is first. */
  heroes: Hero[] = [];
  room!: Room;
  loot!: Loot;
  shots!: Shots;
  enemies: Enemy[] = [];
  /** Controls for `hero`. */
  input!: InputState;
  /** Heroes still standing. */
  get standing() {
    return this.heroes.filter((h) => h.state !== "dead");
  }
  /** The nearest standing hero, or whoever is current if nobody is. */
  closest(x: number, z: number): Hero {
    let best = this.hero;
    let bestD = Infinity;
    for (const h of this.heroes) {
      if (h.state === "dead") continue;
      const d = (h.x - x) ** 2 + (h.z - z) ** 2;
      if (d < bestD) (best = h), (bestD = d);
    }
    return best;
  }
  /** Everything enemies shoot. */
  readonly bullets = new Bullets(this);
  /** How hard the dungeon is pushing back: set by the page from how strong the player's build is, plus `heat`. */
  get threat() {
    return Math.max(0, this.io.threat + this.heat + (this.heroes.length - 1) * 1.3);
  }
  /** Goes up when rooms are easy and down when they nearly kill you. Lasts for the run. */
  heat = 0;
  time = 0;
  depth = 1;
  /** Seconds of frozen time left. This is what makes hits feel heavy. */
  stop = 0;
  stats = { dealt: 0, taken: 0, kills: 0, rolls: 0, swings: 0, shots: 0, potions: 0, gold: 0, seconds: 0, healed: 0 };
  /** What The Maintainer is saying, and for how much longer. */
  speech = { text: "", left: 0 };

  constructor(io: GameIO) {
    this.io = io;
    this.rng = makeRng(io.seed);
    this.stage = new Stage(io.canvas, io.width, io.height, io.dpr);
    this.arcs = new Arcs(this.stage.scene);
    this.shafts = new Shafts(this.stage);
  }
  sound(name: string, x?: number, gain = 1, pitch = 1) {
    const pan = x === undefined ? 0 : clamp((x - this.stage.focus.x) / 14, -0.7, 0.7);
    this.io.sound(name, { gain, pitch: pitch * (0.95 + Math.random() * 0.1), pan });
  }
  say(text: string, seconds = 3.6) {
    this.speech = { text, left: seconds };
    this.sound("mutter", undefined, 0.8);
  }
  hitstop(t: number) {
    if (!gentle.on) this.stop = Math.max(this.stop, t);
  }
}
