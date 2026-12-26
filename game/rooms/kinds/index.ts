// Which rooms can turn up on which floor. Every run deals a different hand.
import { makeRng } from "../../core/math.ts";
import { banquet } from "./banquet.ts";
import { belltower } from "./belltower.ts";
import { canals } from "./canals.ts";
import { clockwork } from "./clockwork.ts";
import { foundry } from "./foundry.ts";
import { garden } from "./garden.ts";
import { geode } from "./geode.ts";
import { icehouse } from "./icehouse.ts";
import type { RoomKind } from "./kind.ts";
import { mine } from "./mine.ts";

/** `null` is the plain courtyard. */
export const FLOORS: (RoomKind | null)[][] = [
  [garden, banquet, belltower, null],
  [canals, geode, icehouse],
  [foundry, mine, clockwork],
];
export const ROOM_KINDS = FLOORS.flat().filter((k) => k !== null);

/** The two rooms on a floor are never the same. The courtyard only ever comes second. */
export function kindFor(seed: number, depth: number): RoomKind | null {
  const floor = Math.min(2, Math.floor((depth - 1) / 3));
  const r = makeRng(seed * 31 + floor * 101 + 5);
  const deck = [...FLOORS[floor]!];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  if (deck[0] === null) deck.push(deck.shift()!);
  return deck[(depth - 1) % 3 % deck.length]!;
}
