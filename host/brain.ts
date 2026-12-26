import { PUBLIK_HOST } from "../protocol/sites.ts";
// Which AI writes this player's patches. The choice and any key live in this browser only.
export type Kind = "house" | "publik" | "openai" | "anthropic" | "xai" | "gemini" | "openrouter" | "custom" | "claude-code" | "codex";
export interface Brain { kind: Kind; key: string; model: string; url: string }

export interface Choice { kind: Kind; name: string; blurb: string; keys?: string; hint?: string }
export const CHOICES: Choice[] = [
  { kind: "publik", name: "Publik", blurb: "One key for every big model. The game was tuned on this.", keys: "https://publikhq.com", hint: "pk_live_..." },
  { kind: "openai", name: "OpenAI", blurb: "GPT models, with your own key.", keys: "https://platform.openai.com/api-keys", hint: "sk-..." },
  { kind: "anthropic", name: "Anthropic", blurb: "Claude models, with your own key.", keys: "https://console.anthropic.com/settings/keys", hint: "sk-ant-..." },
  { kind: "xai", name: "Grok", blurb: "xAI's models, with your own key.", keys: "https://console.x.ai", hint: "xai-..." },
  { kind: "gemini", name: "Gemini", blurb: "Google's models, with your own key.", keys: "https://aistudio.google.com/apikey", hint: "AIza..." },
  { kind: "openrouter", name: "OpenRouter", blurb: "One key, nearly every model there is.", keys: "https://openrouter.ai/keys", hint: "sk-or-..." },
  { kind: "claude-code", name: "Claude Code", blurb: "Uses the Claude Code you're already signed in to. No key." },
  { kind: "codex", name: "Codex", blurb: "Uses the Codex you're already signed in to. No key." },
  { kind: "custom", name: "Something else", blurb: "Any service that speaks the OpenAI format.", hint: "Key, if it needs one" },
];
export const isAgent = (k: Kind) => k === "claude-code" || k === "codex";

const HELPER = "http://localhost:5190";
const atHome = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

let memory: Brain = { kind: "house", key: "", model: "", url: "" };
try {
  const s = JSON.parse(localStorage.getItem("patch-ai") ?? "null") as Partial<Brain> | null;
  if (s && typeof s.kind === "string") memory = { ...memory, ...s } as Brain;
} catch {
  /* Private window, or nothing saved. */
}

export const brain = {
  get now() {
    return memory;
  },
  set(b: Brain) {
    memory = b;
    try {
      localStorage.setItem("patch-ai", JSON.stringify(b));
    } catch {
      /* It just won't be remembered. */
    }
  },
  get name() {
    return memory.kind === "house" ? (location.hostname === PUBLIK_HOST ? "your Publik account" : "access code") : (CHOICES.find((c) => c.kind === memory.kind)?.name ?? "AI");
  },
  /** Sent only to the patch server, with requests that need it. */
  header(b: Brain = memory): Record<string, string> {
    return b.kind === "house" ? {} : { "x-ai": btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(b)))) };
  },
  /** Agents run on the player's own computer, so their requests go to the helper there. */
  server: (b: Brain = memory) => (isAgent(b.kind) && !atHome ? HELPER : ""),
};
