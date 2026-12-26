// What a room type has to provide. Add one here, list it in index.ts, and it joins the dungeon.
import type { BoxBatch } from "../../gfx/batch.ts";
import type { Dresser } from "../dress.ts";
import type { Layout } from "../layout.ts";
import type { Room } from "../room.ts";
import type { Theme } from "../themes.ts";

export interface RoomKind {
  id: string;
  name: string;
  /** One line about what's special in here, shown on the way in. */
  tip: string;
  /** Colours and light on top of the floor's own. */
  look: Partial<Theme>;
  layout(seed: number): Layout;
  /** Scenery and gadgets, once the floor and walls are up. `b` holds things that never move. */
  furnish(room: Room, d: Dresser, b: BoxBatch): void;
}
