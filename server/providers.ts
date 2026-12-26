// The AI services a player can bring. Keys arrive with each request, are used for that request, and are never stored or logged.
import { AGENTS, type Agent } from "./acp.ts";

export interface Provider { kind: "house" | "publik" | "openai" | "anthropic" | "xai" | "gemini" | "openrouter" | "custom" | Agent; key: string; model: string; url: string }

const BASES: Partial<Record<Provider["kind"], string>> = {
  publik: "https://publikhq.com/api/v1",
  openai: "https://api.openai.com/v1",
  anthropic: process.env.PATCH_ANTHROPIC_BASE ?? "https://api.anthropic.com/v1",
  xai: "https://api.x.ai/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
  openrouter: "https://openrouter.ai/api/v1",
};
export const HOSTED = !!process.env.VERCEL;
export const isAgent = (k: string): k is Agent => k in AGENTS;

/** A custom address must not be a way into anyone's private network. */
export function safeUrl(raw: string): string {
  const u = new URL(raw);
  const local = /^(localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[|.*\.(local|internal|localhost)$)/i.test(u.hostname) || !u.hostname.includes(".") || /^\d+$/.test(u.hostname);
  if (u.username || u.password) throw new Error("Leave the username and password out of the address.");
  if (HOSTED && (local || u.protocol !== "https:")) throw new Error("That address has to start with https:// and be on the public internet. For a model on your own computer, run the helper instead.");
  if (!/^https?:$/.test(u.protocol)) throw new Error("That isn't a web address.");
  return u.href.replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
}
export const baseUrl = (p: Provider) => (p.kind === "custom" ? safeUrl(p.url) : BASES[p.kind]!);
export const headersFor = (p: Provider): Record<string, string> =>
  p.kind === "anthropic" ? { "x-api-key": p.key, "anthropic-version": "2023-06-01" } : p.key ? { Authorization: `Bearer ${p.key}` } : {};

export function parseProvider(raw: string | undefined): Provider | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(Buffer.from(raw, "base64").toString("utf8")) as Record<string, unknown>;
    const s = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
    const kind = s(o.kind, 20) as Provider["kind"];
    if (kind === "house" || !(kind in BASES || kind === "custom" || isAgent(kind))) return null;
    // Header values can't hold line breaks or odd characters.
    return { kind, key: s(o.key, 400).replace(/[^\x21-\x7e]/g, ""), model: s(o.model, 120), url: s(o.url, 300) };
  } catch {
    return null;
  }
}

/** Best guess at which of these is good at writing code, newest first. */
const LIKE: [RegExp, number][] = [[/^publik-smart$/, 60], [/opus/i, 40], [/sonnet/i, 36], [/gpt-\d+(\.\d+)?(-sol)?$/i, 40], [/gemini.*pro/i, 38], [/grok-\d/i, 34], [/coder|codex/i, 24]];
const DISLIKE = /mini|nano|lite|fast|flash|haiku|embed|image|audio|tts|realtime|transcri|moderation|vision|search|instruct|imagine|video|dall|whisper|sora|veo|preview|latest|:free/i;
export function rank(ids: string[]): string[] {
  const score = (id: string) => LIKE.reduce((n, [r, s]) => (r.test(id) ? Math.max(n, s) : n), 0) - (DISLIKE.test(id) ? 30 : 0) + Math.min(9, parseFloat(id.match(/\d+([.-]\d{1,2})?(?!\d)/)?.[0]?.replace("-", ".") ?? "0"));
  return [...new Set(ids)].sort((a, b) => score(b) - score(a) || a.localeCompare(b));
}
export async function models(p: Provider): Promise<string[]> {
  const r = await fetch(`${baseUrl(p)}/models${p.kind === "anthropic" ? "?limit=100" : ""}`, { headers: headersFor(p), redirect: "error", signal: AbortSignal.timeout(15_000) });
  if (r.status === 401 || r.status === 403 || r.status === 400) throw new Error("That key didn't work. Check you copied all of it.");
  if (!r.ok) throw new Error(`That service answered with an error (${r.status}).`);
  const d = (await r.json()) as { data?: { id?: unknown }[] };
  const ids = (d.data ?? []).map((m) => String(m.id ?? "").replace(/^models\//, "")).filter(Boolean);
  // OpenRouter lists models without checking the key, so check it separately.
  if (p.kind === "openrouter" && !(await fetch("https://openrouter.ai/api/v1/key", { headers: headersFor(p) })).ok) throw new Error("That key didn't work. Check you copied all of it.");
  return rank(ids).slice(0, 80);
}
