// Type-checks and bundles a version of the game. Nothing here ever runs the code.
import { build, type Plugin } from "esbuild";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import ts from "typescript";
import { baseSource, ROOT, type Changes } from "./source.ts";

const ALLOWED = /^(game|runtime|protocol)\//;

/** Packages, wherever they're installed. This whole folder may itself be inside node_modules when run as the helper. */
const isLib = (f: string) => !f.startsWith(`${ROOT}/`) || f.startsWith(`${ROOT}/node_modules/`);

/** Serves changed files from memory, and refuses imports that reach outside the game. */
function overlay(changes: Changes): Plugin {
  return {
    name: "overlay",
    setup(b) {
      b.onResolve({ filter: /.*/ }, async (a) => {
        if (a.pluginData === "direct") return undefined;
        if (a.kind === "entry-point") return { path: resolve(ROOT, a.path) };
        if (isLib(a.importer)) return undefined;
        // Looked up from the project root, because a new file's own folder may not exist on disk.
        if (/^three(\/addons\/[\w/.-]+\.js)?$/.test(a.path)) return b.resolve(a.path, { resolveDir: ROOT, kind: a.kind, pluginData: "direct" });
        if (!a.path.startsWith(".")) return { errors: [{ text: `The game can't import "${a.path}"` }] };
        const path = resolve(dirname(a.importer), a.path);
        return ALLOWED.test(relative(ROOT, path)) ? { path } : { errors: [{ text: `Import outside the game: ${a.path}` }] };
      });
      b.onLoad({ filter: /\.ts$/ }, (a) => {
        const own = changes[relative(ROOT, a.path)];
        return own === undefined ? undefined : { contents: own, loader: "ts" };
      });
    },
  };
}

/**
 * Raise this only when the game changes so much that old patches should be rewritten for it, which costs every player AI credit.
 * For anything smaller, saves move to the new version for free.
 */
export const ERA = 2;

/** Identifies the unpatched game a save was made for. Changes only when game/ does. */
export async function baseId(): Promise<string> {
  return createHash("sha256").update(JSON.stringify(Object.entries(await baseSource()).sort())).digest("hex").slice(0, 12);
}

export async function bundle(changes: Changes = {}): Promise<{ id: string; code: string }> {
  const out = await build({
    absWorkingDir: ROOT, entryPoints: ["runtime/worker.ts"], bundle: true, write: false, format: "iife", target: "es2022",
    minifySyntax: true, minifyWhitespace: true, keepNames: true, logLevel: "silent", plugins: [overlay(changes)],
  });
  const code = out.outputFiles[0]!.text;
  return { id: createHash("sha256").update(code).digest("hex").slice(0, 12), code };
}

const options: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
  lib: ["lib.es2023.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"], strict: true, noEmit: true, skipLibCheck: true, allowImportingTsExtensions: true, types: [],
};
const libs = new Map<string, ts.SourceFile>();
let previous: ts.Program | undefined;

function host(changes: Changes, opts: ts.CompilerOptions): ts.CompilerHost {
  const h = ts.createCompilerHost(opts);
  const own = (f: string) => changes[relative(ROOT, f)];
  const allowed = (f: string) => (isLib(f) ? /\/node_modules\/.*(\.d\.[cm]?ts|package\.json)$/.test(f) : !relative(ROOT, f).startsWith("."));
  // New files can sit in folders that don't exist on disk yet.
  const folders = new Set(Object.keys(changes).flatMap((f) => f.split("/").slice(0, -1).map((_, i, a) => join(ROOT, ...a.slice(0, i + 1)))));
  h.directoryExists = (d) => folders.has(d) || ((d.startsWith(ROOT) || d.includes("/node_modules")) && existsSync(d));
  h.fileExists = (f) => own(f) !== undefined || (allowed(f) && existsSync(f) && statSync(f).isFile());
  h.readFile = (f) => own(f) ?? (allowed(f) && existsSync(f) ? readFileSync(f, "utf8") : undefined);
  h.getSourceFile = (f, version) => {
    const lib = isLib(f);
    const hit = lib ? libs.get(f) : undefined;
    if (hit) return hit;
    const text = h.readFile(f);
    if (text === undefined) return undefined;
    // Reuse the last parse when nothing changed, so checks after the first are quick.
    const old = previous?.getSourceFile(f);
    if (!lib && old && old.text === text) return old;
    const sf = ts.createSourceFile(f, text, version, true);
    if (lib) libs.set(f, sf);
    return sf;
  };
  return h;
}

export interface Problem { file: string; line: number; message: string; source: string }

export function typecheck(changes: Changes, limit = 25): Problem[] {
  const p = ts.createProgram({ rootNames: [join(ROOT, "runtime/worker.ts")], options, host: host(changes, options), oldProgram: previous });
  previous = p;
  const found: Problem[] = [];
  for (const d of [...p.getSyntacticDiagnostics(), ...p.getSemanticDiagnostics()]) {
    if (!d.file || d.start === undefined || d.category !== ts.DiagnosticCategory.Error) continue;
    const file = relative(ROOT, d.file.fileName);
    if (!ALLOWED.test(file)) continue;
    const { line } = d.file.getLineAndCharacterOfPosition(d.start);
    found.push({ file, line: line + 1, message: ts.flattenDiagnosticMessageText(d.messageText, " ").slice(0, 400), source: d.file.text.split("\n")[line]!.trim().slice(0, 200) });
    if (found.length >= limit) break;
  }
  return found;
}

/** What each file offers, as type declarations with the comments kept. Much shorter than the source. */
export function outline(changes: Changes): Record<string, string> {
  const opts: ts.CompilerOptions = { ...options, noEmit: false, declaration: true, emitDeclarationOnly: true, allowImportingTsExtensions: true, rootDir: ROOT, outDir: "/out" };
  const p = ts.createProgram({ rootNames: [join(ROOT, "runtime/worker.ts")], options: opts, host: host(changes, opts) });
  const out: Record<string, string> = {};
  p.emit(undefined, (f, text) => {
    const path = f.replace(/^\/out\//, "").replace(/\.d\.ts$/, ".ts");
    if (!/^(game|runtime|protocol)\//.test(path)) return;
    out[path] = text.replace(/^\s*private .*\n/gm, "").replace(/^export \{\};\n/gm, "").replace(/^import .*\n/gm, "").trim();
  }, undefined, true);
  return out;
}
