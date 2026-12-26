// Calls to the patch server. Long answers arrive as a stream of JSON lines.
import { brain } from "./brain.ts";
import type { Diff, Version } from "./save.ts";

export interface Question { ask: string; options: string[] }
export interface Plan { title: string; cost: string; files: string[]; questions: Question[]; no?: string }
export interface Built { title: string; note: string; cost: string; changes: Record<string, string>; tests: string; diff: Diff[]; code: string; testCode: string; repairsLeft: number }
export interface Progress { stage?: "write" | "check" | "repair"; why?: string; file?: string; code?: string }

/** Something to tell the player in plain words. */
export class Problem extends Error {
  details: string[];
  /** They need a Publik plan before this can work. */
  plan: boolean;
  constructor(message: string, details: string[] = [], plan = false) {
    super(message);
    this.plan = plan;
    this.details = details;
  }
}

/** Lets this browser spend the owner's credit on a public site. Can arrive in the link as #code=... */
export const access = {
  get code() {
    try {
      return localStorage.getItem("patch-code") ?? "";
    } catch {
      return this.memory;
    }
  },
  memory: "",
  set(code: string) {
    this.memory = code;
    try {
      localStorage.setItem("patch-code", code);
    } catch {
      /* Private window. It just won't be remembered. */
    }
  },
};
const linked = new URLSearchParams(location.hash.slice(1)).get("code");
if (linked) {
  access.set(linked);
  history.replaceState(null, "", location.pathname + location.search);
}
const headers = () => ({ "content-type": "application/json", ...(access.code ? { "x-patch-code": access.code } : {}), ...brain.header() });

async function call<T>(path: string, body: unknown, on?: (p: Progress) => void, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${brain.server()}/api/${path}`, { method: "POST", headers: headers(), body: JSON.stringify(body), signal: signal ?? null });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new Problem(`${brain.server() ? "I can't reach the helper on your computer. Check it's still running, then try again." : "I can't reach the patch server. Check your connection, then try again."}`);
  }
  if (!res.ok || !res.body) throw new Problem(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "The patch server didn't answer properly.");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const l of lines) {
      const e = JSON.parse(l) as Progress & { done?: T; error?: string; plan?: boolean; failed?: string[] };
      if (e.done) return e.done;
      if (e.error) throw new Problem(e.error, [], e.plan);
      if (e.failed) throw new Problem("", e.failed);
      on?.(e);
    }
  }
  throw new Problem("The patch server hung up early. Try that again.");
}

const known = (v: Version[]) => v.map(({ label, author, rule, title, note, cost }) => ({ label, author, rule, title, note, cost }));

export const status = async () => {
  try {
    const r = await fetch(`${brain.server()}/api/status`, { headers: headers() });
    return r.ok ? ((await r.json()) as { ai: boolean; unlocked: boolean; base: string; helper: boolean; left?: number; publik?: boolean }) : null;
  } catch {
    return null;
  }
};
export const build = (changes: Record<string, string>, check = false) => call<{ code: string }>("build", { changes, check });
/** One version's files, fitted to the current game without any AI. Null if they don't fit. */
export const move = (from: string, changes: Record<string, string>) => call<{ changes: Record<string, string> | null }>("move", { from, changes });
export const plan = (rule: string, versions: Version[], changes: Record<string, string>, signal: AbortSignal) => call<Plan>("plan", { rule, changes, patches: known(versions) }, undefined, signal);
export const previews = (rule: string, title: string, question: Question, changes: Record<string, string>, signal: AbortSignal) => call<{ code: string; ok: boolean[] }>("previews", { rule, title, question, changes }, undefined, signal);
export interface Fix { note: string; tests: string; problems: string[]; diff: Diff[] }
export interface Order {
  kind: "player" | "boss" | "item";
  rule: string;
  title: string;
  cost: string;
  files: string[];
  answers: { ask: string; answer: string }[];
  versions: Version[];
  changes: Record<string, string>;
  stats?: Record<string, number>;
  power?: number;
  item?: { id: string; name: string; weapon: string };
  replay?: { note: string; tests: string; diff: Diff[] };
  /** For a repair: the order as it was at the start. */
  first?: { changes: Record<string, string>; title: string; cost: string };
}
export const patch = ({ versions, ...o }: Order, repairsLeft: number, on: (p: Progress) => void, signal: AbortSignal, fix?: Fix) =>
  call<Built>("patch", { ...o, patches: known(versions), repairsLeft, fix }, on, signal);
