// The game's files as the AI sees them: the base source with a player's changes laid over it.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
/** path -> full new content. Paths are always inside game/. */
export type Changes = Record<string, string>;

const SAFE_PATH = /^game\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.ts$/i;
export const isGamePath = (p: string) => SAFE_PATH.test(p);

let base: Changes | null = null;
export async function baseSource(): Promise<Changes> {
  if (base && process.env.NODE_ENV === "production") return base;
  const out: Changes = {};
  for (const f of await readdir(join(ROOT, "game"), { recursive: true, withFileTypes: true }))
    if (f.isFile() && f.name.endsWith(".ts") && !f.name.startsWith(".")) {
      const full = join(f.parentPath, f.name);
      out[relative(ROOT, full)] = await readFile(full, "utf8");
    }
  return (base = out);
}

/** Anything from the browser is checked before it is used as source. */
export function cleanChanges(raw: unknown): Changes {
  const out: Changes = {};
  if (typeof raw !== "object" || raw === null) return out;
  let size = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (!isGamePath(k) || typeof v !== "string") throw new Error(`Bad file in save: ${k.slice(0, 80)}`);
    if ((size += v.length) > 2_000_000) throw new Error("That save is too big.");
    out[k] = v;
  }
  return out;
}

export interface Edit { file: string; find: string; replace: string }
export interface Reply {
  title: string;
  note: string;
  cost: string;
  edits: Edit[];
  files: { path: string; content: string }[];
  tests: string;
}

const tag = (s: string, name: string) => s.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1]?.trim() ?? "";
const trimBlock = (s: string) => s.replace(/^[ \t]*\r?\n/, "").replace(/\r?\n[ \t]*$/, "");
const unfence = (s: string) => s.replace(/^\s*```\w*\r?\n/, "").replace(/\r?\n```\s*$/, "");

export function parseReply(text: string): Reply {
  const edits = [...text.matchAll(/<edit file="([^"]+)">\s*<find>([\s\S]*?)<\/find>\s*<replace>([\s\S]*?)<\/replace>\s*<\/edit>/g)].map((m) => ({
    file: m[1]!, find: trimBlock(m[2]!), replace: trimBlock(m[3]!),
  }));
  const files = [...text.matchAll(/<file path="([^"]+)">([\s\S]*?)<\/file>/g)].map((m) => ({ path: m[1]!, content: unfence(trimBlock(m[2]!)) + "\n" }));
  return { title: tag(text, "title"), note: tag(text, "note"), cost: tag(text, "cost"), edits, files, tests: unfence(tag(text, "tests")) };
}

/** Finds text even if the indentation is slightly off. Returns the range of the one match, or why not. */
function locate(source: string, find: string): [number, number] | string {
  const first = source.indexOf(find);
  if (first >= 0) return source.indexOf(find, first + 1) >= 0 ? "appears more than once, include more lines" : [first, first + find.length];
  const lines = source.split("\n");
  const want = find.split("\n").map((l) => l.trim()).filter((l, i, a) => l || (i > 0 && i < a.length - 1));
  if (!want.length) return "is empty";
  const hits: number[] = [];
  for (let i = 0; i + want.length <= lines.length; i++) if (want.every((l, k) => lines[i + k]!.trim() === l)) hits.push(i);
  if (hits.length !== 1) return hits.length ? "appears more than once, include more lines" : "was not found in the current file";
  const start = lines.slice(0, hits[0]).reduce((n, l) => n + l.length + 1, 0);
  const length = lines.slice(hits[0], hits[0]! + want.length).join("\n").length;
  return [start, start + length];
}

/** Which lines of `b` are new or replaced compared with `a`: [first line in a, how many go, what takes their place]. */
function changesBetween(a: string[], b: string[]): [number, number, string[]][] {
  const same = (i: number, j: number) => a[i]!.trim() === b[j]!.trim();
  const run = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) run[i]![j] = same(i, j) ? run[i + 1]![j + 1]! + 1 : Math.max(run[i + 1]![j]!, run[i]![j + 1]!);
  const out: [number, number, string[]][] = [];
  for (let i = 0, j = 0; i < a.length || j < b.length; ) {
    if (i < a.length && j < b.length && same(i, j)) {
      i++, j++;
      continue;
    }
    const at = i;
    const put: string[] = [];
    while ((i < a.length || j < b.length) && !(i < a.length && j < b.length && same(i, j)))
      if (j < b.length && (i >= a.length || run[i]![j + 1]! >= run[i + 1]![j]!)) put.push(b[j++]!);
      else i++;
    out.push([at, i - at, put]);
  }
  return out;
}

/**
 * Places an edit whose surroundings have moved, usually because another patch added a line in the same spot.
 * Only the lines that really change have to be found, each next to some line it was written against.
 * Gives up unless every one has exactly one possible place.
 */
function merge(source: string, find: string, replace: string): string | null {
  const want = find.split("\n");
  if (want.length > 200) return null;
  let text = source;
  for (const [at, gone, put] of changesBetween(want, replace.split("\n")).reverse()) {
    const place = (from: number, to: number): [number, number] | null => {
      const lines = want.slice(from, to);
      if (!lines.some((l) => /\w{3}/.test(l)) || !lines[0]!.trim() || !lines.at(-1)!.trim()) return null;
      const hit = locate(text, lines.join("\n"));
      // Whole lines only, or the new ones would land in the middle of something.
      if (typeof hit === "string" || text.slice(text.lastIndexOf("\n", hit[0] - 1) + 1, hit[0]).trim() || !/^[ \t]*(\r?\n|$)/.test(text.slice(hit[1]))) return null;
      return hit;
    };
    // The most surrounding lines first, since that's the surest match.
    let done = false;
    for (let k = want.length; k >= 0 && !done; k--)
      for (const [from, to] of [[at - k, at + gone], [at, at + gone + k]] as const) {
        if (from < 0 || to > want.length || from === to) continue;
        const hit = place(from, to);
        if (!hit) continue;
        const now = text.slice(...hit).split("\n");
        now.splice(at - from, gone, ...put);
        text = text.slice(0, hit[0]) + now.join("\n") + text.slice(hit[1]);
        done = true;
        break;
      }
    if (!done) return null;
  }
  return text;
}

const RELEASES = join(ROOT, "releases");
/** Keeps the source of each released game, so saves made for it can be moved to later ones. */
export async function keepRelease(id: string) {
  await mkdir(RELEASES, { recursive: true });
  await writeFile(join(RELEASES, `${id}.json`), JSON.stringify(await baseSource()));
}

/**
 * Moves one version's files from an older game to this one, keeping both the patches and the update.
 * Returns null when they changed the same lines, or when that release wasn't kept.
 */
export async function move(from: string, changes: Changes): Promise<Changes | null> {
  if (!/^[0-9a-f]{12}$/.test(from)) return null;
  const old = await readFile(join(RELEASES, `${from}.json`), "utf8").then((t) => JSON.parse(t) as Changes, () => null);
  if (!old) return null;
  const now = await baseSource();
  const out: Changes = {};
  for (const [path, mine] of Object.entries(changes)) {
    const was = old[path];
    if (was === undefined ? now[path] === undefined : now[path] === was) {
      out[path] = mine;
      continue;
    }
    if (was === undefined || now[path] === undefined) return null;
    const a = was.split("\n");
    let text = now[path];
    for (const [at, gone, put] of changesBetween(a, mine.split("\n")).reverse()) {
      const from = Math.max(0, at - 4);
      const end = at + gone;
      const next = merge(text, a.slice(from, end + 4).join("\n"), [...a.slice(from, at), ...put, ...a.slice(end, end + 4)].join("\n"));
      if (next === null) return null;
      text = next;
    }
    out[path] = text;
  }
  return out;
}

export function applyReply(all: Changes, changes: Changes, r: Reply): { changes: Changes; problems: string[]; applied: Edit[] } {
  const next = { ...changes };
  const applied: Edit[] = [];
  const problems: string[] = [];
  for (const f of r.files) {
    if (!isGamePath(f.path)) problems.push(`${f.path}: only files inside game/ can be written`);
    else next[f.path] = f.content;
  }
  for (const e of r.edits) {
    const now = next[e.file] ?? all[e.file];
    if (!isGamePath(e.file) || now === undefined) {
      problems.push(`${e.file}: no such file`);
      continue;
    }
    const at = locate(now, e.find);
    const merged = typeof at === "string" ? merge(now, e.find, e.replace) : null;
    if (merged !== null) next[e.file] = merged, applied.push(e);
    else if (typeof at === "string") problems.push(`${e.file}: this <find> text ${at}:\n${e.find.slice(0, 300)}`);
    else next[e.file] = now.slice(0, at[0]) + e.replace + now.slice(at[1]), applied.push(e);
  }
  return { changes: next, problems, applied };
}
