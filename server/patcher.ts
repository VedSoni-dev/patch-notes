// Turns a sentence into a new version of the game: plan, previews, code, checks, repairs.
import { createHash } from "node:crypto";
import { ask, Stop } from "./ai.ts";
import { bundle, outline, typecheck, type Problem } from "./compile.ts";
import { CODE, CODE_SYSTEM, habits, history, PLAN, PREVIEW, REPAIR, type PatchInfo } from "./prompts.ts";
import { applyReply, baseSource, isGamePath, parseReply, type Changes } from "./source.ts";

export type Emit = (event: Record<string, unknown>) => void;
export interface Question { ask: string; options: string[] }
export interface Plan { title: string; cost: string; files: string[]; questions: Question[] }

const tags = (s: string, name: string) => [...s.matchAll(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "g"))].map((m) => m[1]!.trim());
const one = (s: string, name: string) => tags(s, name)[0] ?? "";

const outlines = new Map<string, Record<string, string>>();
function outlineOf(changes: Changes) {
  const id = createHash("sha256").update(JSON.stringify(changes)).digest("hex");
  let o = outlines.get(id);
  if (!o) {
    o = outline(changes);
    if (outlines.size > 20) outlines.clear();
    outlines.set(id, o);
  }
  return o;
}
const block = (path: string, text: string) => `=== ${path} ===\n${text.trim()}\n`;

export async function plan(rule: string, changes: Changes, patches: PatchInfo[], signal: AbortSignal): Promise<Plan | { no: string }> {
  const all = { ...(await baseSource()), ...changes };
  const map = Object.keys(all).sort().map((p) => `${p}: ${(all[p]!.match(/^\/\/ ?(.*)/)?.[1] ?? "").slice(0, 160)}`).join("\n");
  const a = await ask({ step: "plan", rule, system: PLAN, user: `Files in the game:\n${map}\n\n${history(patches)}\n\nThe player's new rule: "${rule}"`, effort: "low", max: 4000, signal });
  const no = one(a.text, "no");
  if (no) return { no: no.slice(0, 240) };
  const questions = tags(a.text, "question").map((q) => ({ ask: one(q, "ask").slice(0, 120), options: tags(q, "option").slice(0, 3).map((o) => o.slice(0, 60)) })).filter((q) => q.ask && q.options.length > 1).slice(0, 3);
  const title = one(a.text, "title").slice(0, 60);
  const cost = one(a.text, "cost").slice(0, 300);
  if (!title || !cost || !questions.length) throw new Error("The plan came back incomplete.");
  return { title, cost, questions, files: one(a.text, "files").split(",").map((f) => f.trim()).filter((f) => isGamePath(f) && f in all).slice(0, 8) };
}

const HELPERS = `import { Matrix4, Vector3 } from "three";
import type { Preview } from "../preview.ts";
import type { Enemy } from "../../game/enemies/enemy.ts";
import { Tile } from "../../game/gfx/atlas.ts";
import { rgb } from "../../game/gfx/batch.ts";
import { clamp, damp, ease, lerp, Spring, TAU } from "../../game/core/math.ts";
`;
const PREVIEW_FILES = ["game/core/world.ts", "game/core/math.ts", "game/gfx/batch.ts", "game/gfx/arcs.ts", "game/gfx/particles.ts", "game/gfx/stage.ts", "game/gfx/numbers.ts", "game/gfx/atlas.ts", "game/anim/rig.ts", "game/enemies/enemy.ts", "game/player/hero.ts", "game/loot/loot.ts", "game/rules/shots.ts"];

/** Writes one small looping scene per option. An option that won't compile is dropped, not fatal. */
export async function previews(rule: string, title: string, q: Question, changes: Changes, signal: AbortSignal): Promise<{ code: string; ok: boolean[] }> {
  const o = outlineOf(changes);
  const about = PREVIEW_FILES.filter((f) => o[f]).map((f) => block(f, o[f]!)).join("\n");
  const user = `${about}\nThe player's rule: "${rule}" (patch title: ${title})\nThe question: ${q.ask}\nOptions, in order:\n${q.options.map((x, i) => `${i + 1}. ${x}`).join("\n")}`;
  const file = (i: number) => `runtime/options/o${i}.ts`;
  const wrap = (body: string) => `${HELPERS}export const option: Preview = ${body.trim().replace(/^```\w*\n|\n```$/g, "").replace(/[;,]\s*$/, "")};\n`;
  const assemble = (list: (string | null)[]): Changes => ({
    ...changes,
    ...Object.fromEntries(list.flatMap((s, i) => (s ? [[file(i), s]] : []))),
    "runtime/options.ts": `import type { Preview } from "./preview.ts";\n${list.map((s, i) => (s ? `import { option as o${i} } from "./options/o${i}.ts";` : "")).join("\n")}\nexport const options: (Preview | null)[] = [${list.map((s, i) => (s ? `o${i}` : "null")).join(", ")}];\n`,
  });
  const a = await ask({ step: "previews", rule, system: PREVIEW, user, effort: "low", max: 9000, signal });
  const got = tags(a.text, "preview");
  let list: (string | null)[] = q.options.map((_, i) => (got[i] ? wrap(got[i]!) : null));
  let bad = typecheck(assemble(list));
  if (bad.length) {
    console.log(`[previews] type errors:\n${report(bad)}`);
    const broken = q.options.map((_, i) => i).filter((i) => bad.some((b) => b.file === file(i)));
    const fix = await ask({
      step: "previews fix", rule, system: PREVIEW, effort: "low", max: 9000, signal,
      user: `${user}\n\nYou already wrote these, but they have type errors. Reply with only the corrected previews, in the same order.\n${broken.map((i) => `Option ${i + 1}:\n<preview>\n${got[i]}\n</preview>\nErrors:\n${report(bad.filter((b) => b.file === file(i)))}`).join("\n\n")}`,
    });
    tags(fix.text, "preview").forEach((s, n) => broken[n] !== undefined && (list[broken[n]!] = wrap(s)));
    bad = typecheck(assemble(list));
    list = list.map((s, i) => (bad.some((b) => b.file === file(i)) ? null : s));
  }
  return { code: (await bundle(assemble(list))).code, ok: list.map((s) => s !== null) };
}

const report = (list: Problem[]) => list.map((p) => `${p.file}:${p.line}: ${p.message}\n    ${p.source}`).join("\n");

/** Always worth reading in full, because nearly every rule touches them. */
const EXTRA = { player: [], boss: ["game/rules/roster.ts", "game/enemies/scripted.ts", "game/enemies/mobs/doorman.ts"], item: ["game/player/weapons.ts", "game/player/hero.ts", "game/rules/shots.ts"] };
const CORE = ["game/rules/combat.ts", "game/enemies/enemy.ts", "game/core/world.ts", "game/main.ts"];
/** Useful as an outline even when they weren't asked for. */
const SKIP = /^(protocol\/validate|runtime\/(worker|bot|tester|preview|options|patch-tests|api))|^game\/(gfx\/atlas|rooms\/dress)/;

export interface CodeRequest {
  /** Whose patch this is. */
  kind: "player" | "boss" | "item";
  item?: { id: string; name: string; weapon: string };
  stats?: Record<string, number>;
  power?: number;
  /** An already written patch to put on top of a different version, asking the AI only if it doesn't fit. */
  replay?: { note: string; tests: string; diff: Diff[] };
  rule: string;
  title: string;
  cost: string;
  files: string[];
  answers: { ask: string; answer: string }[];
  patches: PatchInfo[];
  changes: Changes;
  /** Set when a version came back from the test run with problems. */
  fix?: { note: string; tests: string; problems: string[]; diff: Diff[] };
  /** The order as it was before any code was written. Lets a repair repeat the first request word for word, which makes it cheap to read. */
  first?: { changes: Changes; title: string; cost: string };
  repairsLeft: number;
}
export interface Diff { file: string; before: string; after: string }
export interface Built { title: string; note: string; cost: string; changes: Changes; tests: string; diff: Diff[]; code: string; testCode: string; repairsLeft: number }

/** A file as it is now. The AI has already read the earlier version, so for a long one only the parts around the changes are repeated. */
function asItIs(path: string, now: string, before: string | undefined): string {
  if (now === before) return `=== ${path} is unchanged ===\n`;
  if (before === undefined || now.length < 5000) return block(path, now);
  const old = new Map<string, number>();
  for (const l of before.split("\n")) old.set(l, (old.get(l) ?? 0) + 1);
  const lines = now.split("\n");
  const show = new Set<number>();
  const near = (i: number) => {
    for (let k = i - 14; k <= i + 14; k++) if (k >= 0 && k < lines.length) show.add(k);
  };
  lines.forEach((l, i) => {
    const n = old.get(l) ?? 0;
    if (n) old.set(l, n - 1);
    else near(i);
  });
  // Lines were only taken out, or most of it is new. Either way the whole file is clearer.
  if (!show.size || show.size > lines.length * 0.6) return block(path, now);
  const out: string[] = [];
  let last = -1;
  for (const i of [...show].sort((a, b) => a - b)) {
    if (i !== last + 1) out.push("// ... unchanged ...");
    out.push(lines[i]!);
    last = i;
  }
  if (last < lines.length - 1) out.push("// ... unchanged ...");
  return `=== ${path} (only the parts around your changes) ===\n${out.join("\n")}\n`;
}

/** Older saves also list edits that failed and were then done again. The later one is the one that counts. */
function redone(d: Diff, later: Diff[]) {
  const added = (x: Diff) => x.after.split("\n").map((l) => l.trim()).filter((l) => /\w{3}/.test(l) && !x.before.includes(l));
  const mine = added(d);
  return mine.length > 0 && later.some((x) => x.file === d.file && x.before && mine.every((l) => added(x).includes(l)));
}

const wrapTests = (body: string) => `import type { PatchTest } from "./tester.ts";
import type { Enemy } from "../game/enemies/enemy.ts";
import { rgb } from "../game/gfx/batch.ts";
import { clamp } from "../game/core/math.ts";
export type { Enemy };
void rgb; void clamp;
export const tests: PatchTest[] = [
${body}
];
`;

export async function code(r: CodeRequest, emit: Emit, signal: AbortSignal): Promise<Built> {
  const base = await baseSource();
  let changes = r.changes;
  let tests = r.fix?.tests ?? r.replay?.tests ?? "";
  let problems = r.fix?.problems ?? [];
  let left = r.repairsLeft;
  const diff: Diff[] = [...(r.fix?.diff ?? [])];
  let words = { title: r.title, note: r.fix?.note ?? r.replay?.note ?? "", cost: r.cost };
  // Everything the AI reads before it starts, from what changes least to what changes most. Repairs add to the end of it.
  const first = r.first ?? { changes: r.changes, title: r.title, cost: r.cost };
  const source: Changes = { ...base, ...first.changes };
  const plain = outlineOf({});
  const patched = outlineOf(first.changes);
  const full = [...new Set([...CORE, ...EXTRA[r.kind], ...r.files])].filter((f) => f in source);
  const wish = `${history(r.patches)}\n\n${
    r.kind === "boss"
      ? `What you've seen of this player:\n${habits(r.stats ?? {})}\nHow overpowered their build is, from 0 to 8: ${r.power ?? 0}.${first.title ? `\n\nYou already announced this patch, so keep to it: ${first.title}. ${r.replay?.note ?? ""}` : ""}`
      : r.kind === "item"
        ? `The weapon: ${r.item?.name} (${r.item?.weapon}). LINE_ID is ${r.item?.id}. The line the player wrote: "${r.rule}"`
        : `The player's new rule: "${r.rule}"\nPlanned title: ${first.title}\nPlanned cost: ${first.cost}\n${r.answers.map((a) => `${a.ask} The player chose: ${a.answer}`).join("\n")}`
  }`;
  const reading = [
    `The game before any patches, in outline:\n\n${Object.keys(plain).sort().filter((f) => !SKIP.test(f)).map((f) => block(f, plain[f]!)).join("\n")}`,
    `This player's game. Full current source of the files that matter most:\n\n${full.map((f) => block(f, source[f]!)).join("\n")}\n${
      Object.keys(patched).sort().filter((f) => !full.includes(f) && !SKIP.test(f) && patched[f] !== plain[f]).map((f) => block(`${f} (outline, changed by earlier patches)`, patched[f]!)).join("\n")}`,
    `${CODE[r.kind]}\n\n${wish}`,
  ];
  const touched = new Set(diff.map((d) => d.file));

  for (let round = 0; ; round++) {
    const fixing = problems.length > 0;
    if (fixing) {
      if (left <= 0) throw new Failed(problems);
      left--;
      emit({ stage: "repair", why: problems[0]!.split("\n")[0]!.slice(0, 160) });
    } else emit({ stage: "write" });

    const all: Changes = { ...base, ...changes };
    const user = fixing
      ? [...reading, `${REPAIR}\n\n${words.title ? `You announced it as: ${words.title}. ${words.note} Cost: ${words.cost}\n\n` : ""}${
          [...touched].filter((f) => f in all).map((f) => asItIs(f, all[f]!, full.includes(f) ? source[f] : undefined)).join("\n")}\nYour tests were:\n${tests}\n\nWhat went wrong:\n${problems.join("\n\n")}`]
      : reading;
    let seen = 0;
    const replay = round === 0 && !fixing ? r.replay : undefined;
    const a = replay ? null : await ask({
      step: `${r.kind === "player" ? "" : `${r.kind} `}${fixing ? "repair" : "code"}`, rule: r.rule || "(boss)", system: CODE_SYSTEM, user, ...(fixing ? { why: problems.join(" | ") } : {}), effort: "medium", max: 24000, signal,
      onText(text) {
        const files = [...text.matchAll(/<(?:edit file|file path)="([^"]+)">/g)];
        for (; seen < files.length; seen++) emit({ file: files[seen]![1] });
        // Only the code itself is worth watching, not the wrapping around it.
        const from = text.search(/<(?:edit|file|tests)\b/);
        if (from >= 0) emit({ code: text.slice(Math.max(from, text.length - 700)).replace(/<find>[\s\S]*?(<\/find>|$)/g, "").replace(/<\/?(?:edit|file|find|replace|tests)[^>]*>?/g, "").replace(/\n{2,}/g, "\n").slice(-420) });
      },
    });
    const reply = a ? parseReply(a.text) : {
      title: "", note: "", cost: "", tests: "",
      edits: replay!.diff.filter((d, i, list) => d.before && !redone(d, list.slice(i + 1))).map((d) => ({ file: d.file, find: d.before, replace: d.after })),
      files: replay!.diff.filter((d) => !d.before).map((d) => ({ path: d.file, content: d.after })),
    };
    if (!reply.edits.length && !reply.files.length && !fixing) problems = ["The reply had no code in it. Follow the reply format exactly."];
    else {
      const done = applyReply(all, changes, reply);
      problems = done.problems.length ? [`Some edits couldn't be applied (the others were):\n${done.problems.join("\n\n")}`] : [];
      changes = done.changes;
      // Only what took hold, so putting this patch on another version later doesn't repeat a mistake.
      for (const e of done.applied) diff.push({ file: e.file, before: e.find, after: e.replace }), touched.add(e.file);
      for (const f of reply.files) diff.push({ file: f.path, before: "", after: f.content }), touched.add(f.path);
      if (reply.tests) tests = reply.tests;
      // The first note was written for the player. Later ones tend to talk about the repair.
      words = { title: fixing ? words.title : reply.title || words.title, note: words.note || reply.note, cost: reply.cost || words.cost };
    }
    if (problems.length) console.log(`[code] ${problems.join("\n").slice(0, 1200)}`);
    emit({ stage: "check" });
    const withTests = { ...changes, "runtime/patch-tests.ts": wrapTests(tests) };
    const errors = typecheck(withTests);
    if (errors.length) console.log(`[code] type errors:\n${report(errors)}`);
    if (errors.length) problems.push(`Type errors:\n${report(errors)}`);
    if (problems.length) continue;
    try {
      const [live, test] = await Promise.all([bundle(changes), bundle(withTests)]);
      return { title: words.title.slice(0, 60), note: words.note.slice(0, 300), cost: words.cost.slice(0, 300), changes, tests, diff, code: live.code, testCode: test.code, repairsLeft: left };
    } catch (e) {
      problems = [`It wouldn't build:\n${String((e as Error).message).slice(0, 1500)}`];
    }
  }
}

/** Out of repairs. The player keeps their old version. */
export class Failed extends Error {
  problems: string[];
  constructor(problems: string[]) {
    super("Out of repairs");
    this.problems = problems;
  }
}
export { Stop };
