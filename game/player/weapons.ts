// Weapons: how they swing, what they look like, and the extras they roll.
import type { Box } from "../anim/rig.ts";
import type { ItemCard } from "../../protocol/messages.ts";
import { pick, range, type Rng } from "../core/math.ts";
import { Tile } from "../gfx/atlas.ts";

export type WeaponKind = "cleaver" | "choppers" | "maul";
export type Perk = "leech" | "crit" | "ember" | "frost" | "echo" | "greed";

export const PERK_TEXT: Record<Perk, string> = {
  leech: "Kills heal you for 4",
  crit: "25% chance to hit twice as hard",
  ember: "Hits set enemies on fire",
  frost: "Hits slow enemies down",
  echo: "Finishers send out a second shockwave",
  greed: "Enemies drop twice the gold",
};

/**
 * Legendary weapons have a `uid` and one line for the player to write. Until then it's blank.
 * Once written, `line.id` is what code checks: `w.hero.weapon.line?.id === "L1"`.
 */
export interface WeaponItem { slot: "weapon"; kind: WeaponKind; name: string; rarity: number; damage: number; perks: Perk[]; uid?: number; line?: { id: string; text: string } }
export interface ArmorItem { slot: "armor"; name: string; rarity: number; hp: number; speed: number; rolls: number; color: number }
export type Item = WeaponItem | ArmorItem;

export interface Step { wind: number; act: number; rec: number; lunge: number; mul: number; move: "right" | "left" | "slam" | "spin" }
export interface WeaponStyle { reach: number; knock: number; pitch: number; combo: [Step, Step, Step] }

export const STYLES: Record<WeaponKind, WeaponStyle> = {
  cleaver: {
    reach: 2.35, knock: 6, pitch: 1,
    combo: [
      { wind: 0.09, act: 0.11, rec: 0.17, lunge: 5.5, mul: 1, move: "right" },
      { wind: 0.07, act: 0.11, rec: 0.18, lunge: 5.5, mul: 1.1, move: "left" },
      { wind: 0.19, act: 0.1, rec: 0.3, lunge: 8, mul: 1.9, move: "slam" },
    ],
  },
  choppers: {
    reach: 1.95, knock: 3.2, pitch: 1.35,
    combo: [
      { wind: 0.045, act: 0.08, rec: 0.08, lunge: 5, mul: 1, move: "right" },
      { wind: 0.04, act: 0.08, rec: 0.08, lunge: 5, mul: 1, move: "left" },
      { wind: 0.08, act: 0.2, rec: 0.18, lunge: 7, mul: 1.7, move: "spin" },
    ],
  },
  maul: {
    reach: 2.55, knock: 11, pitch: 0.7,
    combo: [
      { wind: 0.2, act: 0.13, rec: 0.26, lunge: 5, mul: 1, move: "right" },
      { wind: 0.16, act: 0.13, rec: 0.26, lunge: 5, mul: 1.1, move: "left" },
      { wind: 0.32, act: 0.1, rec: 0.42, lunge: 9, mul: 2.2, move: "slam" },
    ],
  },
};

export const RARITY = [0xcfc6d8, 0x4fb4ff, 0xffa51f];
const BASE: Record<WeaponKind, number> = { cleaver: 14, choppers: 8, maul: 24 };
const NAMES: Record<WeaponKind, [string[], string[]]> = {
  cleaver: [["Bent Cleaver", "Kitchen Cleaver", "Wide Cleaver"], ["Works On My Machine", "The Hard Fork", "Legacy Edge"]],
  choppers: [["Paired Choppers", "Twin Hatchets", "Loose Blades"], ["Copy and Paste", "Merge Conflict", "Race Condition"]],
  maul: [["Stone Maul", "Mooring Post", "Heavy Maul"], ["Force Push", "Percussive Fix", "Load Test"]],
};

export const STARTER: WeaponItem = { slot: "weapon", kind: "cleaver", name: "Bent Cleaver", rarity: 0, damage: 14, perks: [] };
export const RAGS: ArmorItem = { slot: "armor", name: "Patched Tunic", rarity: 0, hp: 0, speed: 0, rolls: 0, color: 0xa08d7c };

export function rollItem(r: Rng, depth: number, luck = 0, lines: readonly { id: string; text: string }[] = []): Item {
  const x = r() + luck;
  const rarity = x > 0.94 ? 2 : x > 0.6 ? 1 : 0;
  const power = (1 + (depth - 1) * 0.16) * (1 + rarity * 0.18) * range(r, 0.92, 1.12);
  if (r() < 0.3) {
    const quick = r() < 0.5;
    const names = quick ? ["Runner's Wrap", "Quick Coat", "Hot Reload"] : ["Slab Vest", "Block Plate", "Error Handler"];
    return {
      slot: "armor", rarity, name: names[rarity]!, color: quick ? 0x4d6e58 : 0x707a8a,
      hp: Math.round((quick ? 10 : 30) * power), speed: quick ? 0.08 + rarity * 0.03 : 0, rolls: rarity === 2 ? 1 : 0,
    };
  }
  const kind = pick(r, ["cleaver", "choppers", "maul"] as const);
  const perks: Perk[] = [];
  while (perks.length < rarity) {
    const p = pick(r, Object.keys(PERK_TEXT) as Perk[]);
    if (!perks.includes(p)) perks.push(p);
  }
  const item: WeaponItem = { slot: "weapon", kind, rarity, name: pick(r, NAMES[kind][rarity === 2 ? 1 : 0]), damage: Math.round(BASE[kind] * power), perks };
  if (rarity === 2) {
    item.uid = 1 + Math.floor(r() * 1e9);
    // Lines written before can turn up again on new finds.
    if (lines.length && r() < 0.4) item.line = pick(r, lines);
  }
  return item;
}

const cycle = (k: WeaponKind) => STYLES[k].combo.reduce((t, s) => t + s.wind + s.act + s.rec * 0.45, 0);
/** Damage per second of a full combo, for comparing weapons honestly. */
export const dps = (w: WeaponItem) =>
  (w.damage * STYLES[w.kind].combo.reduce((t, s) => t + s.mul, 0)) / cycle(w.kind) * (1 + w.perks.length * 0.12);
export const score = (i: Item) => (i.slot === "weapon" ? dps(i) : i.hp + i.speed * 200 + i.rolls * 25);

export function card(i: Item, against?: Item): ItemCard {
  const lines =
    i.slot === "weapon"
      ? [`${i.damage} damage, ${{ cleaver: "steady", choppers: "very fast", maul: "slow and heavy" }[i.kind]}`, ...i.perks.map((p) => PERK_TEXT[p]), ...(i.line ? [i.line.text] : i.uid ? ["This line is blank. It's yours to write."] : [])]
      : [i.hp ? `+${i.hp} health` : "No bonus health", ...(i.speed ? [`${Math.round(i.speed * 100)}% faster`] : []), ...(i.rolls ? ["One more dodge roll"] : [])];
  let verdict = "";
  if (against) {
    const d = i.slot === "weapon" ? Math.round((score(i) / score(against) - 1) * 100) : Math.round(score(i) - score(against));
    verdict = Math.abs(d) < 3 ? "About the same as yours" : `${d > 0 ? "Stronger" : "Weaker"} than yours${i.slot === "weapon" ? ` by ${Math.abs(d)}%` : ""}`;
  }
  return { name: i.name, rarity: i.rarity, lines, verdict };
}

const EDGE = [0xd8dbe2, 0xc8e4ff, 0xffe9b8];
/** Weapon art, built along +z from the hand. */
export function weaponBoxes(w: WeaponItem, offhand = false): Box[] {
  const trim = RARITY[w.rarity]!;
  const glow = w.rarity === 0 ? 0 : 0.7 + w.rarity * 0.5;
  const steel = 0x8f95a3;
  const edge = EDGE[w.rarity]!;
  if (w.kind === "maul")
    return [
      [0, 0, 0.45, 0.1, 0.1, 1.5, 0x6d4527, Tile.plank],
      [0, 0, 1.2, 0.5, 0.78, 0.5, 0x77727f, Tile.cobble],
      [0, 0.42, 1.2, 0.56, 0.1, 0.56, steel, Tile.metal],
      [0, -0.42, 1.2, 0.56, 0.1, 0.56, steel, Tile.metal],
      [0, 0, 1.2, 0.54, 0.14, 0.54, trim, Tile.rune, glow],
      [0, 0, -0.3, 0.16, 0.16, 0.1, trim, Tile.metal, glow],
    ];
  const s = w.kind === "choppers" ? 0.66 : 1;
  const chips: Box[] = [0, 1, 2, 3].map((k) => [0, -0.21 * s - (k % 2) * 0.03, (0.42 + k * 0.3) * s, 0.05, 0.1, 0.26 * s, edge, Tile.metal, 0.08]);
  return [
    [0, 0, 0, 0.09, 0.09, 0.34, 0x5c3b22, Tile.plank],
    [0, 0, -0.2, 0.14, 0.14, 0.1, trim, Tile.metal, glow],
    [0, 0, 0.2, 0.16, 0.46 * s, 0.1, 0xa9793f, Tile.metal],
    [0, 0, 0.88 * s, 0.1, 0.36 * s, 1.24 * s, steel, Tile.metal],
    [0, 0.05, 1.56 * s, 0.1, 0.24 * s, 0.16 * s, steel, Tile.metal],
    [0, 0.12 * s, 0.86 * s, 0.12, 0.06, 0.9 * s, offhand ? 0xe6f22e : trim, Tile.plain, offhand ? 0.9 : glow],
    ...chips,
  ];
}
