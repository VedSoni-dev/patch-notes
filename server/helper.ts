// Packs the small helper that lets Claude Code and Codex write patches from a player's own computer.
// It's the same patch server as the site's, plus the game source it needs, as one file that `npx` can run.
import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "esbuild";
import { baseId } from "./compile.ts";
import { ROOT } from "./source.ts";

const out = join(ROOT, "node_modules/.helper/package");
const base = await baseId();
const own = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8"));
await rm(out, { recursive: true, force: true });
await mkdir(join(out, "bin"), { recursive: true });
await build({
  absWorkingDir: ROOT, entryPoints: ["server/helper-main.ts"], outfile: join(out, "bin/helper.mjs"), bundle: true, platform: "node", format: "esm", target: "node22", external: ["esbuild", "typescript"], logLevel: "silent", minifySyntax: true, define: { "process.env.PATCH_HELPER": "\"1\"" },
  banner: { js: "#!/usr/bin/env node\nimport { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
for (const d of ["game", "runtime", "protocol", "releases"]) await cp(join(ROOT, d), join(out, d), { recursive: true });
const pick = (...names: string[]) => Object.fromEntries(names.map((n) => [n, own.dependencies[n]]));
await writeFile(join(out, "package.json"), JSON.stringify({
  name: "patch-notes-helper", version: own.version, private: true, type: "module", bin: { "patch-notes-helper": "bin/helper.mjs" }, engines: { node: ">=22" },
  dependencies: pick("esbuild", "three", "typescript", "@types/three"),
}, null, 2));
execFileSync("tar", ["-czf", join(ROOT, "dist", `helper-${base}.tgz`), "-C", join(out, ".."), "package"], { env: { ...process.env, COPYFILE_DISABLE: "1" } }); // No hidden macOS files, please.
console.log(`helper-${base}.tgz`);
