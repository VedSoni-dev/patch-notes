// Everything the host and the sandboxed game may say to each other.
export const VERSION = 1;

export type Action = "attack" | "shoot" | "roll" | "potion" | "use";
export const ACTIONS: readonly Action[] = ["attack", "shoot", "roll", "potion", "use"];

export const MAX_PLAYERS = 4;

export interface InputState {
  moveX: number; // screen space, right is +1
  moveY: number; // screen space, up is +1
  aimX: number; // pointer, -1..1 across the view
  aimY: number; // pointer, -1..1, up is +1
  down: Action[];
  pressed: Action[];
}

export interface Flags {
  stress: number; // spawn this many enemies at once
  god: boolean; // player takes no damage
  bot: boolean; // the harness bot plays
  room: number; // which room to start in, from 1
  calm: boolean; // no waves and nothing hiding
}

/** `uid` is the item it was first written for. */
export interface ItemLine { id: string; uid: number; text: string }
export interface PatchMark { author: "player" | "boss"; seed: number }

/** Tests run one kind at a time, each in a fresh sandbox. */
export const TEST_KINDS = ["rules", "play", "clear", "boss"] as const;
export type TestKind = (typeof TEST_KINDS)[number];
export interface TestReport {
  kind: TestKind;
  problems: string[];
  notes: string[];
  seconds: number; // of game time
  maxEntities: number;
  frameMs: number;
  /** Tests of the new rule that still have to run. Each gets its own fresh sandbox. */
  left: number;
  /** Damage the bot took and healed, for judging how strong a build is. */
  taken: number;
  healed: number;
}

export interface BootOptions {
  width: number;
  height: number;
  dpr: number;
  seed: number;
  mode: "live" | "preview" | "test";
  /** Which preview to play, or which kind of test to run. */
  pick: number;
  /** Which of the new rule's own tests to run. */
  test: number;
  flags: Flags;
  /** One entry per patch in this save. Each gets sewn into the floor somewhere. */
  patches: PatchMark[];
  /** Lines the player has written for legendary items. */
  lines: ItemLine[];
  /** The last `state` this run sent, to carry on from the start of that room. */
  resume: string | null;
  /** How hard the dungeon pushes back, from 0. Worked out from how strong this player's patches are. */
  threat: number;
  /** Calm mode: no shaking or flashing. */
  gentle?: boolean;
}

export type HostMessage =
  /** slot 0 is the host. */
  | ({ type: "input"; slot: number } & InputState)
  | { type: "party"; size: number }
  | { type: "resize"; width: number; height: number; dpr: number }
  | { type: "gentle"; on: boolean }
  | { type: "pause" }
  | { type: "resume" };

export interface ItemCard {
  name: string;
  rarity: number; // 0 common, 1 rare, 2 legendary
  lines: string[];
  verdict: string; // how it compares with what is equipped
}

export interface HudState {
  hp: number;
  maxHp: number;
  gold: number;
  arrows: number;
  potion: number; // 0..1, 1 is ready
  roll: number; // charges, fractional while refilling
  rollMax: number;
  depth: number;
  wave: number;
  waves: number;
  left: number;
  weapon: ItemCard;
  armor: ItemCard;
  prompt: ItemCard | null;
  hint: string;
  buffs: { label: string; value: string }[];
  boss: { name: string; hp: number; maxHp: number } | null;
  threat: number;
  /** Something The Maintainer is saying right now. */
  speech: string;
}

/** blank: picked up a legendary with an unwritten line. won: beat The Maintainer. */
export type RunEvent = "roomStarted" | "waveStarted" | "waveCleared" | "roomCleared" | "bossStarted" | "looted" | "blank" | "won" | "died";
export const RUN_EVENTS: readonly RunEvent[] = ["roomStarted", "waveStarted", "waveCleared", "roomCleared", "bossStarted", "looted", "blank", "won", "died"];

export type GameMessage =
  | { type: "ready" }
  | { type: "heartbeat"; tick: number; fps: number; entities: number; cpuMs: number }
  | { type: "hud"; slot: number; hud: HudState }
  | { type: "audio"; sound: string; gain: number; pitch: number; pan: number }
  | { type: "run"; event: RunEvent; stats: Record<string, number> }
  | { type: "state"; data: string }
  | { type: "test"; done: number; report: TestReport | null }
  | { type: "error"; message: string };
