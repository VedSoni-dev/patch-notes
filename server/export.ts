// Writes the game bundle next to the built page, so the site can be hosted as plain files.
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { baseId, bundle, ERA } from "./compile.ts";

const out = fileURLToPath(new URL("../dist/game.json", import.meta.url));
const game = { ...(await bundle()), base: await baseId(), era: ERA };
await writeFile(out, JSON.stringify(game));
console.log(`game ${game.id}, ${Math.round(game.code.length / 1024)} kB`);
