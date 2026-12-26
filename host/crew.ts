// Patches written by friends. They type the words and pick the look. Everything else happens here, in the host's
// browser, with the host's AI, so a friend needs no key and never runs patched code.
import type { TestKind } from "../protocol/messages.ts";
import { plan, Problem, type Built, type Plan, type Progress } from "./server.ts";
import type { Save } from "./save.ts";

type Stage = "" | "writing" | "planning" | "asking" | "making" | "done" | "no";
interface Member {
  id: string;
  name: string;
  stage: Stage;
  /** Wrote a patch this round. A failed one doesn't count. */
  used: boolean;
  done: number;
  answer: ((picks: string[]) => void) | null;
  /** A legendary weapon in their hands with a blank line. */
  blank: { uid: number; weapon: string } | null;
}
export interface Wanted { kind: "player" | "item"; rule: string; title: string; cost: string; files: string[]; answers: { ask: string; answer: string }[]; line?: { uid: number; weapon: string } }
export interface CrewHooks {
  save: Save;
  send(id: string, m: Record<string, unknown>): void;
  /** Makes it, tests it and adds it to the stack, once it's its turn. */
  make(w: Wanted, on: { progress(p: Progress): void; testing(k: TestKind, done: number): void }, signal: AbortSignal): Promise<Built>;
  shipped(name: string, b: Built, line: boolean): void;
  /** Something to show the host has changed. */
  changed(): void;
  /** Nobody is writing a line any more, so the fight can go on. */
  written(): void;
}

const SURPRISE = "Surprise me: do something clever that none of the options describe.";
const FROM: Record<TestKind, [number, number, string]> = {
  rules: [0.55, 0.06, "Trying the new rule"], play: [0.61, 0.13, "A bot is playing it"], clear: [0.74, 0.13, "Making sure a room can be won"], boss: [0.87, 0.13, "Making sure the boss can be beaten"],
};
const SAYS: Record<Stage, string> = { "": "Deciding", writing: "Writing a rule", planning: "Rule sent", asking: "Picking how it looks", making: "Being made", done: "It's in", no: "Didn't work, trying again" };

export class Crew {
  /** The party is down, so everyone can write. */
  open = false;
  private members = new Map<string, Member>();
  private on: CrewHooks;
  constructor(on: CrewHooks) {
    this.on = on;
  }

  sync(friends: { id: string; name: string }[]) {
    for (const { id, name } of friends) if (!this.members.has(id)) this.members.set(id, { id, name, stage: "", used: false, done: 0, answer: null, blank: null });
    for (const [id, m] of this.members) {
      if (friends.some((f) => f.id === id)) continue;
      // They've gone, but what they asked for still gets made.
      this.members.delete(id);
      m.answer?.([]);
      if (m.blank) (m.blank = null), this.on.written();
    }
  }
  /** Everyone gets one patch each time the party falls. */
  round() {
    this.open = true;
    for (const m of this.members.values()) {
      m.blank = null;
      if (this.busy(m)) continue;
      m.used = false;
      m.stage = "";
      this.on.send(m.id, { k: "job", step: "" });
    }
  }
  /** Back into the dungeon. Anyone still choosing a look gets a surprise. */
  close() {
    this.open = false;
    for (const m of this.members.values()) {
      if (m.stage === "writing") m.stage = "";
      m.answer?.([]);
    }
  }
  private busy(m: Member) {
    return m.stage === "planning" || m.stage === "asking" || m.stage === "making";
  }
  canWrite(id: string) {
    const m = this.members.get(id);
    return this.open && !!m && !m.used && !this.busy(m);
  }
  /** Who's doing what, for the host's screen. */
  list() {
    return [...this.members.values()].map((m) => ({ name: m.name, says: m.stage === "making" ? `${SAYS.making}, ${Math.round(m.done * 100)}%` : SAYS[m.stage] }));
  }
  get making() {
    return [...this.members.values()].some((m) => this.busy(m));
  }

  writing(id: string) {
    const m = this.members.get(id);
    if (!m || !this.canWrite(id) || m.stage === "writing") return;
    m.stage = "writing";
    this.on.changed();
  }
  picked(id: string, picks: string[]) {
    this.members.get(id)?.answer?.(picks);
  }
  async rule(id: string, rule: string) {
    const m = this.members.get(id);
    if (!m || !this.canWrite(id)) return;
    m.used = true;
    this.stage(m, "planning", { step: "make", says: "The Maintainer is reading your rule", done: 0 });
    const { save } = this.on;
    try {
      const p = await plan(rule, save.versions, save.changes, new AbortController().signal);
      if (p.no) throw new Problem(p.no);
      const picks = this.open && this.members.has(id) ? await this.ask(m, p) : [];
      await this.make(m, { kind: "player", rule, title: p.title, cost: p.cost, files: p.files, answers: p.questions.map((q, i) => ({ ask: q.ask, answer: picks[i] || SURPRISE })) });
    } catch (e) {
      this.failed(m, e);
    }
  }
  private ask(m: Member, p: Plan): Promise<string[]> {
    if (!p.questions.length) return Promise.resolve([]);
    this.stage(m, "asking", { step: "ask", title: p.title, cost: p.cost, questions: p.questions });
    return new Promise((ok) => {
      m.answer = (picks) => {
        m.answer = null;
        ok(picks);
      };
    });
  }

  /** They picked up a weapon with a blank line. Returns whether they've been asked to fill it in. */
  found(id: string, uid: number, weapon: string): string {
    const m = this.members.get(id);
    if (!m || m.blank || this.busy(m)) return "";
    m.blank = { uid, weapon };
    this.on.send(id, { k: "blank", name: weapon });
    return m.name;
  }
  /** The fight is going on without waiting for them. */
  skipBlanks() {
    for (const m of this.members.values()) if (m.blank) (m.blank = null), this.on.send(m.id, { k: "blank", name: "" });
  }
  async line(id: string, text: string) {
    const m = this.members.get(id);
    const b = m?.blank;
    if (!m || !b) return;
    m.blank = null;
    this.on.written();
    if (text.length < 3) return;
    try {
      await this.make(m, { kind: "item", rule: text, title: b.weapon, cost: "", files: [], answers: [], line: b });
    } catch (e) {
      this.failed(m, e);
    }
  }

  private async make(m: Member, w: Wanted) {
    this.stage(m, "making", { step: "make", says: "Waiting for its turn", done: 0 });
    m.done = 0;
    let typed = 0;
    let told = 0;
    const tell = (done: number, says: string, now = false) => {
      m.done = done;
      if (!now && performance.now() - told < 400) return;
      told = performance.now();
      this.on.send(m.id, { k: "job", step: "make", says, done });
      this.on.changed();
    };
    const built = await this.on.make(w, {
      progress: (p) => {
        if (p.stage === "write" || p.stage === "repair") (typed = 0), tell(0.02, p.stage === "repair" ? "Something didn't work. Fixing it" : "Writing real code", true);
        else if (p.stage === "check") tell(0.5, "Reading it back for mistakes", true);
        else if (p.code) tell(0.5 * (1 - Math.exp(-++typed / 130)), "Writing real code");
      },
      testing: (k, d) => tell(FROM[k][0] + FROM[k][1] * d, FROM[k][2], d === 0),
    }, new AbortController().signal);
    m.done = 1;
    this.stage(m, "done", { step: "done", title: built.title, note: built.note, cost: built.cost });
    this.on.shipped(m.name, built, w.kind === "item");
  }
  private stage(m: Member, stage: Stage, job: Record<string, unknown>) {
    m.stage = stage;
    this.on.send(m.id, { k: "job", ...job });
    this.on.changed();
  }
  private failed(m: Member, e: unknown) {
    console.warn("[crew]", m.name, e);
    m.used = false;
    const why = e instanceof Problem ? e.message || "That one didn't hold together after three tries. Try saying it more simply, or asking for something smaller." : "Something went wrong on the host's end. Try again.";
    this.stage(m, "no", { step: "no", says: why });
  }
}
