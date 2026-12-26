// Uses a coding agent already signed in on this computer, like Claude Code or Codex, over the Agent Client Protocol.
// It's only asked for text: it starts in an empty folder, gets no file access from us, and every tool request is refused.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

export const AGENTS = {
  "claude-code": { name: "Claude Code", run: ["npx", "-y", "@agentclientprotocol/claude-agent-acp@0.119.2"] },
  codex: { name: "Codex", run: ["npx", "-y", "@agentclientprotocol/codex-acp@2.18.0"] },
} as const;
export type Agent = keyof typeof AGENTS;

export async function askAgent(which: Agent, prompt: string, o: { effort: string; model: string }, onText: (all: string) => void, signal?: AbortSignal): Promise<string> {
  const { name, run } = AGENTS[which];
  const cwd = await mkdtemp(join(tmpdir(), "patch-notes-"));
  // The agent uses its own sign-in, so no keys of ours go along.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/PUBLIK|PATCH_|BLOB_|^CLAUDECODE$|^CLAUDE_CODE_/.test(k)));
  const child = spawn(run[0], run.slice(1), { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
  let id = 0;
  let text = "";
  let complaint = "";
  const waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>();
  const write = (m: object) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
  const call = (method: string, params: object) => new Promise<any>((ok, no) => (waiting.set(++id, { ok, no }), write({ id, method, params })));
  const fail = (why: string) => {
    for (const w of waiting.values()) w.no(new Error(why));
    waiting.clear();
  };
  child.stdin.on("error", () => {});
  child.stderr.on("data", (d) => (complaint = (complaint + String(d)).slice(-800)));
  child.on("error", (e) => fail(`${name} couldn't start: ${e.message}`));
  child.on("exit", (c) => fail(`${name} stopped (${c}). ${complaint.trim().split("\n").at(-1) ?? ""}`));
  createInterface({ input: child.stdout }).on("line", (line) => {
    let m: any;
    try {
      m = JSON.parse(line);
    } catch {
      return;
    }
    if (m.method === "session/update") {
      const u = m.params?.update;
      if (u?.sessionUpdate === "agent_message_chunk" && u.content?.type === "text") onText((text += u.content.text));
    } else if (m.method === "session/request_permission") write({ id: m.id, result: { outcome: { outcome: "cancelled" } } });
    else if (m.method && m.id !== undefined) write({ id: m.id, error: { code: -32601, message: "Not available" } });
    else if (waiting.has(m.id)) {
      const w = waiting.get(m.id)!;
      waiting.delete(m.id);
      if (m.error) w.no(new Error(`${name}: ${String(m.error.data?.message ?? m.error.data?.details ?? m.error.message).slice(0, 200)}`));
      else w.ok(m.result);
    }
  });
  const stop = () => fail("Stopped");
  signal?.addEventListener("abort", stop);
  const slow = setTimeout(() => fail(`${name} took more than six minutes.`), 360_000);
  try {
    await call("initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "patch-notes", version: "1.0.0" } });
    const { sessionId, configOptions = [] } = await call("session/new", { cwd, mcpServers: [] });
    // Agents think hard by default, which takes many minutes. Ask for what the job needs, and for no free rein with tools.
    const set = async (match: RegExp, value: string) => {
      const c = configOptions.find((x: any) => match.test(x.id) && x.currentValue !== value && x.options?.some((v: any) => v.value === value));
      if (c) await call("session/set_config_option", { sessionId, configId: c.id, value }).catch(() => {});
    };
    await set(/^mode$/, "default");
    if (o.model) await set(/^model$/, o.model);
    await set(/effort/, o.effort);
    const r = await call("session/prompt", { sessionId, prompt: [{ type: "text", text: prompt }] });
    if (r?.stopReason === "refusal") throw new Error(`${name} wouldn't do that one.`);
    return text;
  } finally {
    clearTimeout(slow);
    signal?.removeEventListener("abort", stop);
    child.kill();
    await rm(cwd, { recursive: true, force: true }).catch(() => {});
  }
}
