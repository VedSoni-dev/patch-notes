// Co-op. The host's browser runs the game. Friends get live video of it, plus their own HUD and sound, and send back
// their controls. Nobody but the host ever runs patched code or touches the AI, so any patch works with friends.
import type { DataConnection, Peer } from "peerjs";
import { MAX_PLAYERS, type HudState, type InputState } from "../protocol/messages.ts";
import { parseGameMessage, parseInput } from "../protocol/validate.ts";

const PREFIX = "patch-notes-v1-";
export const ICE: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null ? (v as Obj) : {});

async function connect(id?: string): Promise<Peer> {
  const { Peer } = await import("peerjs");
  return new Promise((ok, no) => {
    const p = id ? new Peer(id, { config: { iceServers: ICE } }) : new Peer({ config: { iceServers: ICE } });
    const slow = setTimeout(() => (p.destroy(), no(new Error("The matchmaking service didn't answer. Try again in a moment."))), 12_000);
    p.once("open", () => (clearTimeout(slow), ok(p)));
    p.once("error", (e) => (clearTimeout(slow), p.destroy(), no(e)));
  });
}

export interface Friend { id: string; name: string; conn: DataConnection; heard: number }
/** Closing a tab doesn't always say goodbye, so friends check in every second. */
const SILENT = 8000;
export interface HostHooks {
  /** Someone joined or left. Friends are in slot order, starting at 1. */
  changed(): void;
  input(slot: number, i: InputState): void;
  /** A friend's part in writing a patch. */
  writing(id: string): void;
  rule(id: string, text: string): void;
  picked(id: string, picks: string[]): void;
  line(id: string, text: string): void;
  signal(id: string, d: unknown): void;
}

export class PartyHost {
  friends: Friend[] = [];
  code = "";
  private peer: Peer | null = null;
  private on: HostHooks;
  constructor(on: HostHooks) {
    this.on = on;
  }
  async open(): Promise<string> {
    if (this.code) return this.code;
    const pick = crypto.getRandomValues(new Uint8Array(6));
    const code = [...pick].map((n) => LETTERS[n % LETTERS.length]).join("");
    this.peer = await connect(PREFIX + code);
    this.code = code;
    this.peer.on("connection", (c) => this.greet(c));
    setInterval(() => {
      const gone = this.friends.filter((f) => performance.now() - f.heard > SILENT);
      if (!gone.length) return;
      this.friends = this.friends.filter((f) => !gone.includes(f));
      for (const f of gone) f.conn.close();
      this.seats();
    }, 1000);
    this.peer.on("disconnected", () => setTimeout(() => this.peer?.reconnect(), 2000));
    return code;
  }
  private greet(conn: DataConnection) {
    let me: Friend | null = null;
    let asks = 0;
    conn.on("data", (raw) => {
      const m = obj(raw);
      if (!me) {
        if (m.k !== "hi") return;
        if (this.friends.length >= MAX_PLAYERS - 1) {
          conn.send({ k: "full" });
          setTimeout(() => conn.close(), 500);
          return;
        }
        me = { id: conn.connectionId, name: text(m.name, 16) || `Player ${this.friends.length + 2}`, conn, heard: performance.now() };
        this.friends.push(me);
        this.seats();
        return;
      }
      me.heard = performance.now();
      const slot = this.friends.indexOf(me) + 1;
      if (!slot) return;
      if (m.k === "in") this.on.input(slot, parseInput(m.i));
      else if (m.k === "sig") this.on.signal(me.id, m.d);
      else if (asks++ > 400) return;
      else if (m.k === "writing") this.on.writing(me.id);
      else if (m.k === "rule" && text(m.text, 200).length > 2) this.on.rule(me.id, text(m.text, 200));
      else if (m.k === "pick") this.on.picked(me.id, (Array.isArray(m.picks) ? m.picks.slice(0, 3) : []).map((p) => text(p, 160)));
      else if (m.k === "line") this.on.line(me.id, text(m.text, 120));
    });
    const gone = () => {
      if (!me || !this.friends.includes(me)) return;
      this.friends = this.friends.filter((f) => f !== me);
      this.seats();
    };
    conn.on("close", gone);
    conn.on("error", gone);
    conn.on("iceStateChanged", (s) => (s === "disconnected" || s === "failed") && setTimeout(() => conn.peerConnection?.iceConnectionState !== "connected" && gone(), 5000));
  }
  private seats() {
    this.friends.forEach((f, i) => f.conn.send({ k: "seat", slot: i + 1, size: this.friends.length + 1 }));
    this.on.changed();
  }
  send(slot: number, m: Obj) {
    const f = this.friends[slot - 1];
    if (f?.conn.open) f.conn.send(m);
  }
  all(m: Obj) {
    for (let i = 1; i <= this.friends.length; i++) this.send(i, m);
  }
  tell(id: string, m: Obj) {
    const f = this.friends.find((x) => x.id === id);
    if (f?.conn.open) f.conn.send(m);
  }
  signal(id: string, d: unknown) {
    this.friends.find((f) => f.id === id)?.conn.send({ k: "sig", d });
  }
}

/** How a friend's patch is getting on. */
export interface Job { step: "" | "ask" | "make" | "done" | "no"; says: string; done: number; title: string; note: string; cost: string; questions: { ask: string; options: string[] }[] }
const parseJob = (m: Obj): Job => ({
  step: (["ask", "make", "done", "no"] as const).find((s) => s === m.step) ?? "", says: text(m.says, 400), done: Math.min(1, Math.max(0, Number(m.done) || 0)), title: text(m.title, 60), note: text(m.note, 300), cost: text(m.cost, 300),
  questions: (Array.isArray(m.questions) ? m.questions.slice(0, 3) : []).map(obj).map((q) => ({ ask: text(q.ask, 120), options: (Array.isArray(q.options) ? q.options.slice(0, 3) : []).map((o) => text(o, 60)) })),
});

export interface GuestHooks {
  seat(slot: number, size: number): void;
  hud(h: HudState): void;
  sound(name: string, gain: number, pitch: number, pan: number): void;
  /** What the host is up to. Playing when the text is empty. */
  status(text: string, canWrite: boolean): void;
  job(j: Job): void;
  /** They hold a legendary weapon with a blank line. Empty when it's too late to fill in. */
  blank(weapon: string): void;
  news(title: string, text: string): void;
  over(why: string): void;
}

export class PartyGuest {
  readonly video = document.createElement("video");
  private conn: DataConnection | null = null;
  private peer: Peer | null = null;
  private pc: RTCPeerConnection | null = null;
  private waiting: RTCIceCandidateInit[] = [];
  private on: GuestHooks;
  constructor(on: GuestHooks) {
    this.on = on;
    this.video.autoplay = this.video.muted = this.video.playsInline = true;
  }
  async join(code: string, name: string) {
    this.peer = await connect();
    const c = (this.conn = this.peer.connect(PREFIX + code.toUpperCase().replace(/[^A-Z0-9]/g, ""), { reliable: true }));
    await new Promise<void>((ok, no) => {
      const slow = setTimeout(() => no(new Error("Couldn't reach that room. Check the code, and that the host still has the game open. Some school and office networks block this.")), 15_000);
      c.once("open", () => (clearTimeout(slow), ok()));
      this.peer!.once("error", () => (clearTimeout(slow), no(new Error("No room with that code."))));
    });
    c.send({ k: "hi", name });
    setInterval(() => c.open && c.send({ k: "here" }), 1000);
    addEventListener("pagehide", () => c.close());
    c.on("data", (d) => void this.receive(obj(d)));
    c.on("close", () => this.on.over("The host has left."));
  }
  private async receive(m: Obj) {
    if (m.k === "seat") this.on.seat(Number(m.slot) || 1, Number(m.size) || 2);
    else if (m.k === "full") this.on.over("That party is full.");
    else if (m.k === "hud") {
      const p = parseGameMessage({ type: "hud", hud: m.h });
      if (p?.type === "hud") this.on.hud(p.hud);
    } else if (m.k === "snd") {
      const p = parseGameMessage({ type: "audio", sound: m.n, gain: m.g, pitch: m.p, pan: m.a });
      if (p?.type === "audio") this.on.sound(p.sound, p.gain, p.pitch, p.pan);
    } else if (m.k === "status") this.on.status(text(m.text, 200), m.write === true);
    else if (m.k === "job") this.on.job(parseJob(m));
    else if (m.k === "blank") this.on.blank(text(m.name, 60));
    else if (m.k === "news") this.on.news(text(m.title, 80), text(m.text, 300));
    else if (m.k === "sig") await this.picture(obj(m.d));
  }
  /** The host sends a fresh offer every time the game restarts. */
  private async picture(d: Obj) {
    try {
      if (d.sdp) {
        this.pc?.close();
        const pc = (this.pc = new RTCPeerConnection({ iceServers: ICE }));
        pc.onicecandidate = (e) => e.candidate && this.conn?.send({ k: "sig", d: { ice: e.candidate.toJSON() } });
        pc.ontrack = (e) => {
          // Smooth beats perfect: don't let the browser hold frames back.
          (e.receiver as unknown as { jitterBufferTarget?: number }).jitterBufferTarget = 0;
          this.video.srcObject = new MediaStream([e.track]);
          void this.video.play().catch(() => {});
        };
        await pc.setRemoteDescription(d.sdp as RTCSessionDescriptionInit);
        for (const c of this.waiting.splice(0)) await pc.addIceCandidate(c);
        // Ask for a sharp picture from the start, instead of working up to it.
        const a = await pc.createAnswer();
        a.sdp = a.sdp?.replace(/(a=fmtp:\d+ )/g, "$1x-google-start-bitrate=4000;x-google-min-bitrate=1200;").replace(/a=rtpmap:(\d+) VP8\/90000\r\n/g, "$&a=fmtp:$1 x-google-start-bitrate=4000;x-google-min-bitrate=1200\r\n");
        await pc.setLocalDescription(a);
        this.conn?.send({ k: "sig", d: { sdp: pc.localDescription!.toJSON() } });
      } else if (d.ice) {
        if (this.pc?.remoteDescription) await this.pc.addIceCandidate(d.ice as RTCIceCandidateInit);
        else this.waiting.push(d.ice as RTCIceCandidateInit);
      }
    } catch (e) {
      console.warn("[party]", e);
    }
  }
  input(i: InputState) {
    if (this.conn?.open) this.conn.send({ k: "in", i });
  }
  say(m: { k: "writing" } | { k: "rule" | "line"; text: string } | { k: "pick"; picks: string[] }) {
    if (this.conn?.open) this.conn.send(m);
  }
}
