// The contract between the fixed runtime and the editable game.
import type { World } from "../game/core/world.ts";
import type { Flags, HudState, InputState, ItemLine, PatchMark, RunEvent } from "../protocol/messages.ts";

export interface GameIO {
  canvas: OffscreenCanvas;
  width: number;
  height: number;
  dpr: number;
  seed: number;
  flags: Flags;
  patches: PatchMark[];
  lines: ItemLine[];
  resume: string | null;
  threat: number;
  sound(name: string, opts?: { gain?: number; pitch?: number; pan?: number }): void;
  run(event: RunEvent, stats?: Record<string, number>): void;
  /** Hands the page a snapshot of the run, so it can carry on after a reload. */
  save(state: string): void;
}

/** What the harness bot is allowed to see. */
export interface Observation {
  player: { x: number; z: number; hp: number; maxHp: number; dead: boolean };
  threats: { x: number; z: number; winding: boolean }[];
  /** Bullets close enough to worry about, and which way they're going. */
  bullets: { x: number; z: number; dx: number; dz: number }[];
  goal: { x: number; z: number } | null;
  promptIsBetter: boolean;
  toScreen(x: number, z: number): { x: number; y: number };
  toMove(dx: number, dz: number): { x: number; y: number };
}

export interface Game {
  world: World;
  /** `others` are the controls of players 2 to 4. */
  step(dt: number, input: InputState, others?: InputState[]): void;
  draw(realDt: number): void;
  hud(slot?: number): HudState;
  resize(width: number, height: number, dpr: number): void;
  entities(): number;
  observe(): Observation;
}
