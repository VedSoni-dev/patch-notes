// The host trusts nothing from the sandbox. Every message is rebuilt field by field here,
// so unknown keys, huge strings, NaN and wrong types never reach the page.
import { ACTIONS, RUN_EVENTS, type Action, type InputState, TEST_KINDS, type TestKind, type GameMessage, type HudState, type ItemCard, type RunEvent } from "./messages.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number, d = 0) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const list = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : []);

function card(v: unknown): ItemCard {
  const o = isObj(v) ? v : {};
  return {
    name: str(o.name, 60),
    rarity: Math.round(num(o.rarity, 0, 2)),
    lines: list(o.lines, 6).map((l) => str(l, 160)),
    verdict: str(o.verdict, 60),
  };
}

function hud(o: Obj): HudState {
  return {
    hp: num(o.hp, 0, 1e6),
    maxHp: num(o.maxHp, 1, 1e6, 1),
    gold: num(o.gold, -1e9, 1e9),
    arrows: num(o.arrows, 0, 9999),
    potion: num(o.potion, 0, 1),
    roll: num(o.roll, 0, 20),
    rollMax: Math.round(num(o.rollMax, 0, 10)),
    depth: num(o.depth, 0, 9999),
    wave: num(o.wave, 0, 99),
    waves: num(o.waves, 0, 99),
    left: num(o.left, 0, 1e5),
    weapon: card(o.weapon),
    armor: card(o.armor),
    prompt: isObj(o.prompt) ? card(o.prompt) : null,
    hint: str(o.hint, 120),
    speech: str(o.speech, 200),
    boss: isObj(o.boss) ? { name: str(o.boss.name, 40), hp: num(o.boss.hp, 0, 1e7), maxHp: num(o.boss.maxHp, 1, 1e7, 1) } : null,
    threat: num(o.threat, 0, 99),
    buffs: list(o.buffs, 8).filter(isObj).map((b) => ({ label: str(b.label, 30), value: str(b.value, 20) })),
  };
}

export function parseGameMessage(raw: unknown): GameMessage | null {
  if (!isObj(raw)) return null;
  switch (raw.type) {
    case "ready":
      return { type: "ready" };
    case "heartbeat":
      return {
        type: "heartbeat",
        tick: num(raw.tick, 0, Number.MAX_SAFE_INTEGER),
        fps: num(raw.fps, 0, 1000),
        entities: num(raw.entities, 0, 1e9),
        cpuMs: num(raw.cpuMs, 0, 1e6),
      };
    case "hud":
      return isObj(raw.hud) ? { type: "hud", slot: Math.round(num(raw.slot, 0, 3)), hud: hud(raw.hud) } : null;
    case "audio":
      return {
        type: "audio",
        sound: str(raw.sound, 24),
        gain: num(raw.gain, 0, 1.5, 1),
        pitch: num(raw.pitch, 0.25, 4, 1),
        pan: num(raw.pan, -1, 1),
      };
    case "run": {
      if (!RUN_EVENTS.includes(raw.event as RunEvent)) return null;
      const stats: Record<string, number> = {};
      if (isObj(raw.stats))
        for (const k of Object.keys(raw.stats).slice(0, 24)) stats[k.slice(0, 24)] = num(raw.stats[k], -1e9, 1e9);
      return { type: "run", event: raw.event as RunEvent, stats };
    }
    case "state":
      return typeof raw.data === "string" && raw.data.length <= 20_000 ? { type: "state", data: raw.data } : null;
    case "test": {
      const r = raw.report;
      return {
        type: "test",
        done: num(raw.done, 0, 1),
        report: isObj(r) && TEST_KINDS.includes(r.kind as TestKind)
          ? {
              kind: r.kind as TestKind,
              problems: list(r.problems, 12).map((p) => str(p, 900)),
              notes: list(r.notes, 12).map((p) => str(p, 200)),
              seconds: num(r.seconds, 0, 1e5),
              maxEntities: num(r.maxEntities, 0, 1e9),
              frameMs: num(r.frameMs, 0, 1e6),
              left: Math.round(num(r.left, 0, 20)),
              taken: num(r.taken, 0, 1e6),
              healed: num(r.healed, 0, 1e6),
            }
          : null,
      };
    }
    case "error":
      return { type: "error", message: str(raw.message, 600) };
    default:
      return null;
  }
}

/** Controls from a friend's browser. Only named actions and sane numbers get through. */
export function parseInput(raw: unknown): InputState {
  const o = isObj(raw) ? raw : {};
  const acts = (v: unknown) => list(v, 5).filter((a): a is Action => ACTIONS.includes(a as Action));
  let x = num(o.moveX, -1, 1);
  let y = num(o.moveY, -1, 1);
  const l = Math.hypot(x, y);
  if (l > 1) (x /= l), (y /= l);
  return { moveX: x, moveY: y, aimX: num(o.aimX, -1, 1), aimY: num(o.aimY, -1, 1), down: acts(o.down), pressed: acts(o.pressed) };
}

/** Token bucket per message type. Extra messages are dropped, and counted. */
export class RateLimit {
  static readonly perSecond: Record<string, number> = { ready: 1, heartbeat: 10, hud: 90, audio: 60, run: 20, error: 20, test: 60, state: 4 };
  dropped = 0;
  private buckets = new Map<string, { tokens: number; at: number }>();
  allow(type: string, now: number): boolean {
    const rate = RateLimit.perSecond[type];
    if (!rate) return this.drop();
    const b = this.buckets.get(type) ?? { tokens: rate, at: now };
    b.tokens = Math.min(rate, b.tokens + ((now - b.at) / 1000) * rate);
    b.at = now;
    this.buckets.set(type, b);
    if (b.tokens < 1) return this.drop();
    b.tokens--;
    return true;
  }
  private drop() {
    this.dropped++;
    return false;
  }
}
