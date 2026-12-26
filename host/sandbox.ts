// Creates, watches and destroys sandboxes. One iframe, one worker, one canvas per life.
import type { BootOptions, GameMessage, HostMessage } from "../protocol/messages.ts";
import { parseGameMessage, RateLimit } from "../protocol/validate.ts";

const CSP =
  "default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:; style-src 'unsafe-inline'; img-src blob: data:; connect-src 'none'";

// Trusted glue inside the iframe. It hands the canvas and port to the worker and runs no game code.
const GLUE = `
let w;
const calls = {};
// Co-op: sends a live picture of the game straight to a friend. The game's own code can't touch any of this.
async function call(id, ice) {
  calls[id]?.close();
  const pc = (calls[id] = new RTCPeerConnection({ iceServers: ice }));
  pc.onicecandidate = (e) => e.candidate && parent.postMessage({ t: "sig", id, d: { ice: e.candidate.toJSON() } }, "*");
  const track = document.querySelector("canvas").captureStream(60).getVideoTracks()[0];
  track.contentHint = "motion";
  const s = pc.addTrack(track);
  await pc.setLocalDescription(await pc.createOffer());
  parent.postMessage({ t: "sig", id, d: { sdp: pc.localDescription.toJSON() } }, "*");
  const p = s.getParameters();
  if (p.encodings?.[0]) { p.encodings[0].maxBitrate = 8e6; p.degradationPreference = "balanced"; s.setParameters(p).catch(() => {}); }
}
addEventListener("message", async (e) => {
  if (e.source !== parent || !e.data) return;
  const { t, id, d, ice } = e.data;
  if (t === "call") call(id, ice);
  if (t === "hang") { calls[id]?.close(); delete calls[id]; }
  if (t === "sig" && calls[id]) { try { if (d.sdp) await calls[id].setRemoteDescription(d.sdp); else if (d.ice) await calls[id].addIceCandidate(d.ice); } catch {} }
});
addEventListener("message", (e) => {
  if (e.source !== parent || w || !e.data || e.data.t !== "boot") return;
  const canvas = document.querySelector("canvas").transferControlToOffscreen();
  w = new Worker(URL.createObjectURL(new Blob([e.data.code], { type: "text/javascript" })));
  w.onerror = (x) => parent.postMessage({ t: "crash", m: String(x.message) }, "*");
  w.postMessage({ boot: e.data.boot, canvas, port: e.ports[0] }, [canvas, e.ports[0]]);
});`;

const DOC = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${CSP}">
<style>html,body{margin:0;height:100%;overflow:hidden;background:#100c15}canvas{width:100%;height:100%;display:block}</style>
<canvas></canvas><script>${GLUE}</script>`;

export const LIMITS = { heartbeatMs: 2000, readyMs: 8000, errors: 5, errorWindowMs: 3000, entities: 20000, dropped: 3000 };

export type DeathCause = "frozen" | "never started" | "kept crashing" | "too many things" | "message flood";

export interface SandboxHandlers {
  message(m: GameMessage): void;
  dead(cause: DeathCause, detail: string): void;
  /** Connection details for a friend's video, on their way out. */
  signal?(id: string, d: unknown): void;
}

export class Sandbox {
  alive = true;
  private frame = document.createElement("iframe");
  private port: MessagePort | null = null;
  private limit = new RateLimit();
  private timer: number;
  private ready = false;
  private startedAt = performance.now();
  private beatAt = performance.now();
  private errors: number[] = [];
  private lastError = "";
  private on: SandboxHandlers;

  constructor(mount: HTMLElement, code: string, boot: BootOptions, on: SandboxHandlers) {
    this.on = on;
    this.frame.setAttribute("sandbox", "allow-scripts");
    this.frame.setAttribute("title", "Game");
    this.frame.tabIndex = -1;
    this.frame.srcdoc = DOC;
    this.frame.onload = () => {
      this.frame.onload = null;
      const ch = new MessageChannel();
      this.port = ch.port1;
      this.port.onmessage = (e) => this.receive(e.data);
      this.frame.contentWindow!.postMessage({ t: "boot", code, boot }, "*", [ch.port2]);
    };
    window.addEventListener("message", this.fromGlue);
    mount.append(this.frame);
    this.timer = window.setInterval(() => this.watch(), 250);
  }

  send(m: HostMessage) {
    this.port?.postMessage(m);
  }

  /** Starts sending live video to a friend. */
  call(id: string, ice: RTCIceServer[]) {
    this.frame.contentWindow?.postMessage({ t: "call", id, ice }, "*");
  }
  signal(id: string, d: unknown) {
    this.frame.contentWindow?.postMessage({ t: "sig", id, d }, "*");
  }
  hang(id: string) {
    this.frame.contentWindow?.postMessage({ t: "hang", id }, "*");
  }

  /** Restart the clocks after the tab was hidden, when browsers throttle everything. */
  forgive() {
    this.beatAt = this.startedAt = performance.now();
  }

  kill() {
    if (!this.alive) return;
    this.alive = false;
    clearInterval(this.timer);
    window.removeEventListener("message", this.fromGlue);
    this.port?.close();
    this.frame.remove(); // Destroys the document, and with it the worker, even mid-infinite-loop.
  }

  private fromGlue = (e: MessageEvent) => {
    if (e.source !== this.frame.contentWindow) return;
    if (e.data?.t === "sig") this.on.signal?.(String(e.data.id), e.data.d);
    if (e.data?.t === "crash") this.fault(String(e.data.m).slice(0, 300));
  };

  private receive(raw: unknown) {
    if (!this.alive) return;
    const type = typeof raw === "object" && raw !== null ? String((raw as { type?: unknown }).type) : "";
    if (!this.limit.allow(type, performance.now())) {
      if (this.limit.dropped > LIMITS.dropped) this.die("message flood");
      return;
    }
    const m = parseGameMessage(raw);
    if (!m) return;
    if (m.type === "ready") this.ready = true;
    if (m.type === "heartbeat") {
      this.beatAt = performance.now();
      if (m.entities > LIMITS.entities) return this.die("too many things", `${m.entities} entities`);
    }
    if (m.type === "error") this.fault(m.message);
    if (this.alive) this.on.message(m);
  }

  private fault(message: string) {
    const now = performance.now();
    this.lastError = message;
    this.errors = this.errors.filter((t) => now - t < LIMITS.errorWindowMs);
    this.errors.push(now);
    if (!this.ready || this.errors.length >= LIMITS.errors) this.die("kept crashing");
  }

  private watch() {
    if (document.hidden) return this.forgive();
    const now = performance.now();
    if (!this.ready && now - this.startedAt > LIMITS.readyMs) this.die("never started");
    else if (this.ready && now - this.beatAt > LIMITS.heartbeatMs) this.die("frozen");
  }

  private die(cause: DeathCause, detail = this.lastError) {
    if (!this.alive) return;
    this.kill();
    this.on.dead(cause, detail);
  }
}
