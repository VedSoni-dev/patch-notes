// Bundles the patch server into api/index.mjs for hosting. esbuild and TypeScript stay as real packages.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { baseId } from "./compile.ts";
import { keepRelease } from "./source.ts";

await build({
  absWorkingDir: fileURLToPath(new URL("..", import.meta.url)),
  entryPoints: ["server/hosted.ts"],
  outfile: "api/index.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: ["esbuild", "typescript"],
  define: { "process.env.VERCEL": '"1"' }, // Turns on the rules for a public server.
  banner: { js: "// Built from server/ by `npm run pack`. Don't edit.\nimport { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
// Every deployed game is kept, so saves made for it can be moved to the next one for free.
await keepRelease(await baseId());
console.log("packed api/index.mjs");
