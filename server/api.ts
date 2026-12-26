// The /api routes. Long jobs stream one JSON object per line so the page can show real progress.
import type { IncomingMessage, ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { onPublik, people, theirs } from "./people.ts";
import { Broke, DAILY_CAP, MODEL, ready, spentToday, Stop, using } from "./ai.ts";
import { passId, paying, pot } from "./passes.ts";
import { HOSTED, isAgent, models, parseProvider } from "./providers.ts";
import { baseId, bundle, typecheck } from "./compile.ts";
import { code, Failed, plan, previews, type CodeRequest, type Diff } from "./patcher.ts";
import type { PatchInfo } from "./prompts.ts";
import { cleanChanges, isGamePath, move } from "./source.ts";

type Obj = Record<string, unknown>;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim().slice(0, max) : "");
const list = (v: unknown, max: number): Obj[] => (Array.isArray(v) ? v.slice(0, max).filter((x) => x && typeof x === "object") : []);
const strings = (v: unknown, max: number, len: number) => (Array.isArray(v) ? v.slice(0, max).map((x) => text(x, len)) : []);
const patchList = (v: unknown): PatchInfo[] =>
  list(v, 60).map((p) => ({ label: text(p.label, 12), author: p.author === "boss" ? "boss" : "player", rule: text(p.rule, 200), title: text(p.title, 60), note: text(p.note, 300), cost: text(p.cost, 300) }));

async function body(req: IncomingMessage): Promise<Obj> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    if ((size += (c as Buffer).length) > 5_000_000) throw new Stop("That request is too big.");
    parts.push(c as Buffer);
  }
  return JSON.parse(Buffer.concat(parts).toString("utf8")) as Obj;
}

/** On a public site only people with the code may spend the owner's credit. Unset means no code is needed. */
const CODE_NEEDED = process.env.PATCH_CODE ?? "";
const allowed = (req: IncomingMessage) => {
  if (!CODE_NEEDED) return true;
  const given = Buffer.from(String(req.headers["x-patch-code"] ?? ""));
  const want = Buffer.from(CODE_NEEDED);
  return given.length === want.length && timingSafeEqual(given, want);
};
const numbers = (v: unknown): Record<string, number> => Object.fromEntries(Object.entries((v ?? {}) as Obj).slice(0, 24).map(([k, n]) => [k.slice(0, 24), Number(n) || 0]));

/** These never call an AI. */
const FREE = new Set(["/api/build", "/api/move"]);
let running = 0;
const recent = new Map<string, number[]>();
/** A person can't patch this fast. A script could. */
function tooMany(who: string) {
  const now = Date.now();
  const hits = (recent.get(who) ?? []).filter((t) => now - t < 600_000);
  hits.push(now);
  recent.set(who, hits);
  return hits.length > 90;
}

/** The public site may use a helper running on the player's own computer. */
const SITES = (process.env.PATCH_SITE ?? "https://patch-notes-game-swart.vercel.app https://patch-notes-duo.vercel.app https://patch-notes-publik.vercel.app").split(" ");
const who = (req: IncomingMessage) => (HOSTED ? String(req.headers["x-real-ip"] ?? req.headers["x-forwarded-for"] ?? "?").split(",")[0]! : (req.socket.remoteAddress ?? "?"));

export async function api(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", "http://x");
  // Hosted, every route arrives at one function with the real path in the query.
  const path = url.searchParams.has("route") ? `/api/${url.searchParams.get("route")}` : url.pathname;
  res.setHeader("cache-control", "no-store");
  const from = req.headers.origin;
  const fromSite = !HOSTED && !!from && SITES.includes(from);
  if (fromSite) {
    res.setHeader("access-control-allow-origin", from);
    res.setHeader("access-control-allow-headers", "content-type, x-ai, x-patch-code");
    res.setHeader("access-control-allow-private-network", "true");
    res.setHeader("access-control-allow-local-network", "true");
    if (req.method === "OPTIONS") return void res.writeHead(204).end();
  }
  let mine = parseProvider(req.headers["x-ai"] as string | undefined);
  /** Here people pay for their own patches, so neither the owner's budget nor any pass is used. */
  const publik = onPublik(req);
  const pass = publik ? "" : passId(String(req.headers["x-patch-code"] ?? ""));
  if (publik && path === "/api/status") {
    const signed = !!(await theirs(req));
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ ai: true, base: await baseId(), helper: false, unlocked: signed, publik: true }));
    return;
  }
  if (path === "/api/status") {
    // Looking up a pass costs a little, so guessing at them runs into the same limit as everything else.
    const p = pass && !tooMany(`look ${who(req)}`) ? await pot(pass) : null;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ ai: ready, base: await baseId(), helper: !HOSTED, unlocked: !!p || allowed(req), ...(p ? { model: MODEL, left: p.left, put: p.put } : allowed(req) ? { model: MODEL, spent: await spentToday(), cap: DAILY_CAP } : {}) }));
    return;
  }
  const refuse = (status: number, why: string) => {
    res.statusCode = status;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ error: why }));
  };
  if (publik && path === "/api/publik-status") {
    if (tooMany(`person ${who(req)}`)) return refuse(429, "Slow down a little.");
    const s = await people("status", req, res);
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(s));
    return;
  }
  // Only this page may spend money. Other sites can't send JSON here without a preflight, which is never granted.
  const origin = req.headers.origin;
  if (req.method !== "POST" || !req.headers["content-type"]?.startsWith("application/json") || (origin && !fromSite && new URL(origin).host !== req.headers.host)) return refuse(403, "Not allowed.");
  if (tooMany(`any ${who(req)}`)) return refuse(429, "Slow down a little. Try again in a few minutes.");
  const step = publik && path.match(/^\/api\/publik-(start|plan|out)$/)?.[1];
  if (step) {
    const s = await people(step, req, res);
    res.setHeader("content-type", "application/json");
    return void res.end(JSON.stringify(s));
  }
  if (publik && !mine && !FREE.has(path)) {
    mine = await theirs(req);
    if (!mine) return refuse(401, "Sign in with Publik first. Reload the page to do that.");
  }
  // Your own AI needs no code. Neither does putting patches together, which costs nobody anything.
  const paid = !mine && !FREE.has(path) && !!pass && !!(await pot(pass));
  if (!mine && !FREE.has(path) && !paid && !allowed(req)) return refuse(401, "That access code isn't right.");
  if (!FREE.has(path) && tooMany(who(req))) return refuse(429, "Slow down a little. Try again in a few minutes.");
  if (path === "/api/models") {
    try {
      if (!mine || isAgent(mine.kind)) throw new Error("Pick a service first.");
      const list = await models(mine);
      if (!list.length) throw new Error("That key works, but the service didn't list any models. Type a model name instead.");
      res.setHeader("content-type", "application/json");
      return void res.end(JSON.stringify({ models: list }));
    } catch (e) {
      return refuse(400, e instanceof TypeError ? "Couldn't reach that service." : (e as Error).message);
    }
  }
  if (running >= 6) return refuse(429, "The Maintainer is busy. Try again in a moment.");

  const gone = new AbortController();
  res.on("close", () => gone.abort());
  res.setHeader("content-type", "application/x-ndjson");
  let codeAt = 0;
  const emit = (e: Obj) => {
    if ("code" in e && !("stage" in e) && Object.keys(e).length === 1) {
      if (Date.now() - codeAt < 80) return;
      codeAt = Date.now();
    }
    if (!res.writableEnded) res.write(JSON.stringify(e) + "\n");
  };
  running++;
  await paying.run(paid ? pass : "", () => using.run(mine, async () => {
  try {
    const b = await body(req);
    const rule = text(b.rule, 200);
    const changes = cleanChanges(b.changes);
    if (path === "/api/move") {
      const moved = await move(text(b.from, 12), changes);
      const wrong = moved ? typecheck(moved, 5) : [];
      emit({ done: { changes: wrong.length ? null : moved } });
    } else if (path === "/api/build") {
      // A stricter look, for patches about to be carried over to a newer game as they are.
      const wrong = b.check === true ? typecheck(changes, 5) : [];
      if (wrong.length) throw new Failed(wrong.map((p) => `${p.file}:${p.line}: ${p.message}`));
      emit({ done: await bundle(changes).catch((e: Error) => { throw new Failed([e.message.slice(0, 600)]); }) });
    }
    else if (path === "/api/plan") {
      if (rule.length < 3) throw new Stop("Write a rule first.");
      emit({ done: await plan(rule, changes, patchList(b.patches), gone.signal) });
    } else if (path === "/api/previews") {
      const q = (b.question ?? {}) as Obj;
      emit({ done: await previews(rule, text(b.title, 60), { ask: text(q.ask, 120), options: strings(q.options, 3, 60) }, changes, gone.signal) });
    } else if (path === "/api/patch") {
      const f = b.fix as Obj | undefined;
      const again = b.replay as Obj | undefined;
      const item = b.item as Obj | undefined;
      const was = b.first as Obj | undefined;
      const diffs = (v: unknown) => list(v, 200).map((d) => ({ file: text(d.file, 100), before: String(d.before ?? ""), after: String(d.after ?? "") })) as Diff[];
      const kind = b.kind === "boss" || b.kind === "item" ? b.kind : "player";
      if (kind !== "boss" && rule.length < 3) throw new Stop("Write something first.");
      const request: CodeRequest = {
        kind, stats: numbers(b.stats), power: Math.min(12, Number(b.power) || 0), rule, changes, title: text(b.title, 60), cost: text(b.cost, 300), files: strings(b.files, 8, 100).filter(isGamePath), patches: patchList(b.patches),
        answers: list(b.answers, 3).map((a) => ({ ask: text(a.ask, 120), answer: text(a.answer, 200) })),
        repairsLeft: Math.min(2, Math.max(0, Math.floor(Number(b.repairsLeft ?? 2)) || 0)),
        ...(item ? { item: { id: text(item.id, 12).replace(/[^\w]/g, ""), name: text(item.name, 60), weapon: text(item.weapon, 20) } } : {}),
        ...(again ? { replay: { note: text(again.note, 300), tests: String(again.tests ?? "").slice(0, 40_000), diff: diffs(again.diff) } } : {}),
        ...(f && was ? { first: { changes: cleanChanges(was.changes), title: text(was.title, 60), cost: text(was.cost, 300) } } : {}),
        ...(f ? { fix: { note: text(f.note, 300), tests: String(f.tests ?? "").slice(0, 40_000), problems: strings(f.problems, 12, 2000), diff: diffs(f.diff) } } : {}),
      };
      emit({ done: await code(request, emit, gone.signal) });
    } else return void refuse(404, "Not found.");
  } catch (e) {
    if (e instanceof Failed) {
      console.error("[patch] gave up:", e.problems.join("\n").slice(0, 1500));
      emit({ failed: e.problems.map((p) => p.slice(0, 400)) });
    } else {
      if (!gone.signal.aborted) console.error("[api]", e);
      emit({ ...(e instanceof Broke ? { plan: true } : {}), error: e instanceof Stop ? e.message : "Something went wrong while making the patch. Nothing in your game changed." });
    }
  } finally {
    running--;
    res.end();
  }
  }));
}
