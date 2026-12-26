// Talks to the model, and keeps track of every cent.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";
import { AGENTS, askAgent } from "./acp.ts";
import { baseUrl, headersFor, HOSTED as ON_SITE, isAgent, type Provider } from "./providers.ts";
import { list, put } from "@vercel/blob";
import { charge, paying, pot } from "./passes.ts";
import { ROOT } from "./source.ts";

const URL_BASE = process.env.PUBLIK_API_BASE_URL ?? "https://publikhq.com/api/v1";
export const MODEL = process.env.PATCH_MODEL ?? "publik-smart";
export const DAILY_CAP = Number(process.env.PATCH_DAILY_CAP ?? 25);
/** Publik's charge compared with the raw cost in the reply. Measured on 2026-12-24. */
const CHARGE = 2;
const BLOB_ACCESS = "private" as const;
const LOG = join(ROOT, "data/spend.jsonl");

function key(): string {
  // The helper on a player's computer only ever uses the player's own AI.
  if (process.env.PATCH_HELPER === "1") return "";
  if (process.env.PUBLIK_API_KEY) return process.env.PUBLIK_API_KEY;
  try {
    return execFileSync("security", ["find-generic-password", "-s", "publik-api", "-a", "vedsoni", "-w"], { encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}
const KEY = key();
export const ready = KEY !== "";

export interface Spend { at: string; step: string; rule: string; model: string; in: number; /** How much of `in` was reused from an earlier call, at a tenth of the price. */ cached?: number; out: number; seconds: number; dollars: number; /** What a repair was for. Only kept locally. */ why?: string }
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

/**
 * The spending log. Locally it's a file. Hosted, many copies of the server run at once and keep nothing,
 * so each call is its own small blob whose name holds the cost, and the total is a listing.
 */
const HOSTED = !!process.env.BLOB_READ_WRITE_TOKEN;
let spent = { day: today(), dollars: 0, at: 0 };
if (!HOSTED && existsSync(LOG))
  for (const line of readFileSync(LOG, "utf8").split("\n")) {
    if (!line) continue;
    const s = JSON.parse(line) as Spend;
    if (new Date(s.at).toLocaleDateString("en-CA", { timeZone: "America/Chicago" }) === spent.day) spent.dollars += s.dollars;
  }
export async function spentToday(): Promise<number> {
  if (spent.day !== today()) spent = { day: today(), dollars: 0, at: 0 };
  if (HOSTED && Date.now() - spent.at > 5000) {
    let total = 0;
    let cursor: string | undefined;
    do {
      const page = await list({ prefix: `spend/${spent.day}/`, limit: 1000, ...(cursor ? { cursor } : {}) });
      for (const b of page.blobs) total += Number(b.pathname.match(/-(\d+)\.json$/)?.[1] ?? 0) / 1e6;
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    spent.dollars = total;
    spent.at = Date.now();
  }
  return spent.dollars;
}
async function record(row: Spend) {
  const pass = paying.getStore();
  if (pass) {
    const { rule: _private, why: _also, ...rest } = row;
    await charge(pass, row.dollars, rest);
    return;
  }
  spent.dollars += row.dollars;
  if (HOSTED) {
    const { rule: _private, why: _also, ...rest } = row;
    await put(`spend/${today()}/${randomUUID()}-${Math.round(row.dollars * 1e6)}.json`, JSON.stringify(rest), { access: BLOB_ACCESS, contentType: "application/json", addRandomSuffix: false });
  } else {
    mkdirSync(join(ROOT, "data"), { recursive: true });
    appendFileSync(LOG, JSON.stringify(row) + "\n");
  }
}

export class Stop extends Error {}
/** Their Publik account has nothing left to spend. The page offers a plan. */
export class Broke extends Stop {}

/** Which AI the current request is using. Empty means the owner's. */
export const using = new AsyncLocalStorage<Provider | null>();

export interface Ask {
  step: string; rule: string; system: string;
  /** A list goes from what changes least to what changes most. Each part but the last few is remembered by the AI service, so repeats of it cost a tenth. */
  user: string | string[];
  why?: string; effort: "low" | "medium" | "high"; max: number; onText?: (all: string) => void; signal?: AbortSignal;
}
export interface Answer { text: string; model: string; dollars: number; seconds: number }

const flat = (user: string | string[]) => (typeof user === "string" ? user : user.join("\n"));

/**
 * `npm run dev:test` answers a request it has seen before from disk, so testing the same thing twice is free.
 * Identical requests made at once, by several open tabs, share one answer.
 */
const REUSE = process.env.PATCH_REUSE === "1" && !process.env.VERCEL && process.env.PATCH_HELPER !== "1";
const ANSWERS = join(ROOT, "data/answers");
const asking = new Map<string, Promise<Answer>>();
export function ask(a: Ask): Promise<Answer> {
  if (!REUSE) return askTwice(a);
  const mine = using.getStore();
  const id = createHash("sha256").update(JSON.stringify([mine?.kind, mine?.model ?? MODEL, a.effort, a.system, flat(a.user)])).digest("hex").slice(0, 24);
  const file = join(ANSWERS, `${id}.json`);
  if (existsSync(file)) {
    const old = JSON.parse(readFileSync(file, "utf8")) as Answer;
    console.log(`[ai] ${a.step}: reused a saved answer`);
    a.onText?.(old.text);
    return Promise.resolve({ ...old, dollars: 0, seconds: 0 });
  }
  let p = asking.get(id);
  if (!p) {
    // Shared, so one tab closing doesn't cancel it for the others.
    const { signal: _one, ...shared } = a;
    p = askTwice(shared).then((r) => {
      mkdirSync(ANSWERS, { recursive: true });
      writeFileSync(file, JSON.stringify(r));
      return r;
    }).finally(() => asking.delete(id));
    asking.set(id, p);
  }
  return p;
}

/** One more try when the connection drops partway, which long answers sometimes do. */
async function askTwice(a: Ask): Promise<Answer> {
  try {
    return await askOnce(a);
  } catch (e) {
    const dropped = e instanceof TypeError || (e as { name?: string }).name === "TimeoutError";
    if (!dropped || a.signal?.aborted) throw e;
    console.warn(`[ai] ${a.step}: connection dropped, trying again`);
    try {
      return await askOnce(a);
    } catch (again) {
      if (again instanceof TypeError || (again as { name?: string }).name === "TimeoutError") throw new Stop("The connection to the AI keeps dropping. Your rule is still here, so try again in a minute.");
      throw again;
    }
  }
}

async function askOnce(a: Ask): Promise<Answer> {
  const mine = using.getStore();
  if (mine && isAgent(mine.kind)) {
    if (ON_SITE) throw new Stop(`${AGENTS[mine.kind].name} runs on your own computer, so it needs the helper. See AI settings.`);
    const t0 = Date.now();
    const text = await askAgent(mine.kind, `${a.system}\n\n---\n\n${flat(a.user)}\n\nReply with only the format described above, as plain text. Don't use any tools, don't read or write files, and don't add anything before or after.`, { effort: a.effort, model: mine.model }, (t) => a.onText?.(t), a.signal).catch((e: Error) => {
      throw a.signal?.aborted ? e : new Stop(e.message);
    });
    console.log(`[ai] ${a.step} ${mine.kind}, ${Math.round((Date.now() - t0) / 1000)}s`);
    return { text, model: mine.kind, dollars: 0, seconds: (Date.now() - t0) / 1000 };
  }
  if (!mine && !ready) throw new Stop("There's no AI set up here. Add yours in AI settings.");
  const pass = mine ? "" : paying.getStore();
  if (pass) {
    if (!(await pot(pass))?.left) throw new Stop("This link's patch money is used up. Ask whoever sent it to top it up, and the same link will work again.");
  } else if (!mine && (await spentToday()) >= DAILY_CAP) throw new Stop(`Today's $${DAILY_CAP} patch budget is used up. It resets at midnight.`);
  const started = Date.now();
  // Hang up on a line that's gone quiet, rather than wait out the whole time limit.
  const quiet = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const heard = () => {
    clearTimeout(timer);
    timer = setTimeout(() => quiet.abort(new DOMException("The AI went quiet", "TimeoutError")), mine ? 110_000 : 45_000);
  };
  heard();
  const claude = mine?.kind === "anthropic";
  // Services disagree about a few optional settings. Any that get refused are dropped.
  const extra: Record<string, unknown> = claude ? {} : { stream_options: { include_usage: true }, reasoning_effort: a.effort };
  let cap = mine?.kind === "openai" ? "max_completion_tokens" : "max_tokens";
  // Saying where each reusable part ends is what earns the discount. Services that cache by themselves may refuse the marks.
  let marks = !mine || claude || mine.kind === "publik" || mine.kind === "openrouter";
  const mark = (text: string, on: boolean) => ({ type: "text", text, ...(on ? { cache_control: { type: "ephemeral" } } : {}) });
  const system = () => (marks ? [mark(a.system, true)] : a.system);
  const user = () => (marks && typeof a.user !== "string" ? a.user.map((t, i) => mark(t, i < 3)) : flat(a.user));
  const send = () => fetch(mine ? `${baseUrl(mine)}/${claude ? "messages" : "chat/completions"}` : `${URL_BASE}/chat/completions`, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.any([quiet.signal, AbortSignal.timeout(mine ? 280_000 : 130_000), ...(a.signal ? [a.signal] : [])]),
    headers: { ...(mine ? headersFor(mine) : { Authorization: `Bearer ${KEY}` }), "Content-Type": "application/json" },
    body: JSON.stringify({
      model: mine?.model || MODEL, stream: true, [cap]: a.max, ...extra,
      ...(claude ? { system: system(), messages: [{ role: "user", content: user() }] } : { messages: [{ role: "system", content: system() }, { role: "user", content: user() }] }),
    }),
  });
  let res = await send();
  // Short outages and rate limits usually pass within seconds, and a refused call costs nothing.
  for (const wait of [1500, 5000]) {
    if (res.ok || (res.status !== 429 && res.status < 500)) break;
    console.warn(`[ai] ${res.status}, trying again in ${wait / 1000}s`);
    await new Promise((r) => setTimeout(r, wait));
    a.signal?.throwIfAborted();
    res = await send();
  }
  let why = "";
  for (let n = 0; res.status === 400 && n < 3; n++) {
    why = (await res.text()).slice(0, 600);
    if (/max_completion_tokens/.test(why) && cap === "max_tokens") cap = "max_completion_tokens";
    else if (/reasoning/.test(why) && "reasoning_effort" in extra) delete extra.reasoning_effort;
    else if (/stream_options/.test(why) && "stream_options" in extra) delete extra.stream_options;
    else if (/cache_control|content/.test(why) && marks) marks = false;
    else break;
    why = "";
    res = await send();
  }
  if (!res.ok || !res.body) {
    clearTimeout(timer);
    why ||= (await res.text().catch(() => "")).slice(0, 4000);
    if (mine?.kind === "publik" && res.status === 402) {
      const e = (() => {
        try {
          return (JSON.parse(why) as { error?: { message?: string; why?: string } }).error;
        } catch {
          return undefined;
        }
      })();
      throw new Broke([e?.why, e?.message ?? "Your Publik account is out of credit."].filter(Boolean).join(" ").slice(0, 500));
    }
    console.error(`[ai] ${mine?.kind ?? "house"} ${res.status}${mine ? "" : ` ${why.slice(0, 300)}`}`);
    if (mine) {
      const said = why.match(/"message"\s*:\s*"((?:[^"\\]|\\.)*)"/)?.[1]?.slice(0, 160) ?? "";
      throw new Stop(res.status === 401 || res.status === 403 ? "Your AI key was refused. Check it in AI settings." : res.status === 402 || /quota|credit|billing/i.test(why) ? "Your AI account is out of credit." : res.status === 429 ? "Your AI service says you're going too fast. Wait a minute." : `Your AI service said no (${res.status}). ${said}`.trim());
    }
    throw new Stop(res.status === 402 ? "The AI wallet is empty." : "The AI service is having a moment. Your rule is still here, so try again in a minute.");
  }
  let text = "";
  let buffer = "";
  let usage: { prompt_tokens?: number; completion_tokens?: number; cost?: number; prompt_tokens_details?: { cached_tokens?: number } } = {};
  let finish = "";
  const decoder = new TextDecoder();
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      // Blank keep-alive lines don't count as an answer.
      const piece = decoder.decode(chunk, { stream: true });
      if (piece.includes("data: ")) heard();
      buffer += piece;
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const l of lines) {
        if (!l.startsWith("data: ") || l === "data: [DONE]") continue;
        const d = JSON.parse(l.slice(6));
        // Anthropic's own format.
        if (d.type === "content_block_delta" && d.delta?.type === "text_delta") {
          text += d.delta.text;
          a.onText?.(text);
        }
        if (d.type === "message_delta" && d.delta?.stop_reason === "max_tokens") finish = "length";
        if (d.type === "error") throw new Stop(`Your AI service stopped partway: ${String(d.error?.message ?? "").slice(0, 160)}`);
        const c = d.choices?.[0];
        if (c?.delta?.content) {
          text += c.delta.content;
          a.onText?.(text);
        }
        if (c?.finish_reason) finish = c.finish_reason;
        if (d.usage) usage = d.usage;
      }
    }
  } finally {
    clearTimeout(timer);
    // A cut-off call still costs money, so estimate it from the text when the total never arrived.
    const raw = usage.cost ?? ((a.system.length + flat(a.user).length) / 3.6) * 2e-6 + (text.length / 3.2) * 1e-5;
    const row: Spend = {
      at: new Date().toISOString(), step: a.step, rule: a.rule.slice(0, 120), model: res.headers.get("x-publik-model") ?? MODEL,
      in: usage.prompt_tokens ?? 0, cached: usage.prompt_tokens_details?.cached_tokens ?? 0, out: usage.completion_tokens ?? 0, seconds: Math.round((Date.now() - started) / 100) / 10, dollars: raw * CHARGE,
      ...(a.why ? { why: a.why.slice(0, 300) } : {}),
    };
    if (!mine) await record(row);
    console.log(`[ai] ${row.step} ${row.model} ${row.in} (${row.cached} reused) + ${row.out} tokens, ${row.seconds}s, $${row.dollars.toFixed(3)} ${mine ? "(their key)" : pass ? "(a pass)" : `(today $${spent.dollars.toFixed(2)})`}`);
  }
  if (finish === "length") throw new Error("The answer was too long and got cut off. Make a smaller change.");
  return { text, model: res.headers.get("x-publik-model") ?? MODEL, dollars: (usage.cost ?? 0) * CHARGE, seconds: (Date.now() - started) / 1000 };
}
