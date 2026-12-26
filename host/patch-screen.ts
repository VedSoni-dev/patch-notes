// Where a death turns into a new rule: write it, choose how it looks, watch it get tested, play it.
import type { PatchMark, TestKind } from "../protocol/messages.ts";
import { el } from "./hud.ts";
import { Sandbox } from "./sandbox.ts";
import type { Diff, Save, Version } from "./save.ts";
import { forge } from "./forge.ts";
import { getPlan } from "./publik.ts";
import { plan, previews, Problem, type Built, type Order, type Plan } from "./server.ts";
import { options } from "./trial.ts";

export interface PatchScreenOptions {
  save: Save;
  stats: Record<string, number>;
  /** Called with the finished version. The screen stays up until the player presses play. */
  ship(v: Built, rule: string, power: number): Promise<void>;
  play(): void;
  /** The Maintainer's answer, if he has one ready or on the way. */
  reply?: { order: Order; built: Promise<Built> } | undefined;
  /** Called when his patch has passed its tests. */
  replyShipped(v: Built, power: number): Promise<void>;
  /** Called when it didn't, so he thinks of something else next time. */
  replyFailed(): void;
  /** Opening line, when this isn't about dying. */
  heading?: { title: string; under: string };
  undo(): Promise<void>;
  sound(name: string, pitch?: number): void;
  /** Patches are built on top of each other, so they're made one at a time. A friend's may be ahead of this one. */
  turn<T>(go: () => Promise<T>, signal: AbortSignal): Promise<T>;
  busy(): boolean;
}

/** A preview the player chose, to replay while they wait. */
interface Look { code: string; pick: number }

const IDEAS = ["enemies explode when they die", "gold heals me", "my sword gets bigger every time I miss", "every enemy is now a chicken", "I can rewind time 3 seconds", "I'm invincible"];
const STEPS: [string, string][] = [["write", "Write the code"], ["check", "Check it for mistakes"], ["rules", "Try the new rule"], ["play", "A bot plays for a minute"], ["clear", "Make sure a room can be won"], ["boss", "Make sure the boss can be beaten"]];
/** How far along the seam each step begins. */
const START: Record<string, number> = { write: 0, check: 0.5, rules: 0.55, play: 0.61, clear: 0.74, boss: 0.87 };
const GRUMBLES = [
  "I tried your idea. It tried to take the building with it. I've put everything back the way it was.",
  "Three attempts. Three. I have swept up what was left, and your old dungeon is fine.",
  "That one doesn't hold together, and I should know, I hold everything together. Nothing in your game has changed.",
];

export const button = (text: string, go: () => void, cls = "") => {
  const b = el("button", cls, text);
  b.type = "button";
  b.onclick = go;
  return b;
};

export function patchCard(v: { label?: string; title: string; note: string; cost: string; rule: string; author?: string; line?: unknown }) {
  return el("article", `note ${v.author === "boss" ? "boss" : ""}`, "",
    el("header", "", "", el("strong", "", v.title), el("span", "tagline", v.label ?? "")),
    ...(v.author === "boss" ? [el("p", "said", "By The Maintainer")] : [el("p", "said", `“${v.rule}”`)]), el("p", "", v.note),
    el("p", "cost", "", el("b", "", v.author === "boss" ? "The way around it " : v.line ? "The catch " : "The cost "), new Text(v.cost)));
}

export function diffView(diff: Diff[]) {
  const d = el("details", "diff", "", el("summary", "", `See the code (${new Set(diff.map((x) => x.file)).size} files)`));
  d.addEventListener("toggle", () => {
    if (!d.open || d.childElementCount > 1) return;
    d.append(...diff.map((x) => el("div", "", "", el("h4", "", x.file), ...(x.before ? [el("pre", "old", x.before)] : []), el("pre", "new", x.after))));
  });
  return d;
}

/** The stack so far, newest first, with a way to take the last one off. */
export function patchList(versions: Version[], undo: () => Promise<void>) {
  const box = el("div", "stack");
  const last = versions.findLast((v) => v.author === "player");
  const above = last ? versions.length - 1 - versions.indexOf(last) : 0;
  [...versions].reverse().forEach((v) => {
    const c = patchCard(v);
    c.append(diffView(v.diff));
    if (v === last) {
      const b = button("Unpick this patch", async () => {
        if (b.dataset.sure) {
          b.disabled = true;
          return undo();
        }
        b.dataset.sure = "1";
        b.textContent = above ? "Really? His patch on top goes too" : "Really remove it?";
      }, "quiet");
      c.append(b);
    }
    box.append(c);
  });
  return box;
}

export class PatchScreen {
  readonly root = el("section", "screen patching");
  private left = el("div", "same");
  private crowd = el("div", "crowd");
  private right = el("div", "slab right");
  private boxes: Sandbox[] = [];
  private stop = new AbortController();
  private o: PatchScreenOptions;
  private rule = "";

  constructor(o: PatchScreenOptions) {
    this.o = o;
    this.root.append(el("div", "left", "", this.left, this.crowd), this.right);
    this.write();
  }

  /** What everyone else is up to. */
  friends(list: { name: string; says: string }[]) {
    this.crowd.replaceChildren(...(list.length ? [el("h3", "", "Your friends"), el("ul", "others", "", ...list.map((f) => el("li", "", "", el("strong", "", f.name), el("span", "", f.says)))), el("p", "dim", "Everyone gets a patch. If you go in early, theirs join you between waves.")] : []));
  }

  close() {
    this.stop.abort();
    this.clear();
    this.root.remove();
  }
  private clear() {
    for (const b of this.boxes) b.kill();
    this.boxes = [];
  }
  private marks(extra = false): PatchMark[] {
    const list = this.o.save.marks;
    return extra ? [...list, { author: "player", seed: 4 }] : list;
  }
  private head(title: string, under: string) {
    return el("div", "", "", el("h2", "", title), el("p", "", under));
  }

  // 1. The rule.
  /** `blame` is for when the rule itself didn't work out, rather than the service behind it. */
  private write(message = "", details: string[] = [], blame = false, broke = false) {
    this.clear();
    this.stop.abort();
    this.stop = new AbortController();
    const { save, stats } = this.o;
    const input = el("textarea");
    input.maxLength = 200;
    input.rows = 3;
    input.id = "rule";
    input.placeholder = "enemies explode when they die";
    input.value = this.rule;
    const go = button("Patch it", () => form.requestSubmit());
    const form = el("form", "slab", "");
    const label = el("label", "", "Write one new rule");
    label.htmlFor = "rule";
    const error = el("p", "error");
    error.setAttribute("role", "alert");
    form.append(label, input, el("p", "dim", `Say it however you like. It ships as ${save.nextLabel}.`), error, el("div", "row", "", go, button("Skip, just go again", () => this.o.play(), "quiet")));
    form.onsubmit = (e) => {
      e.preventDefault();
      this.rule = input.value.trim().replace(/\s+/g, " ");
      if (this.rule.length < 3) {
        error.textContent = "Type a rule first.";
        input.focus();
      } else void this.think();
    };
    input.onkeydown = (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        form.requestSubmit();
      }
    };
    const fell = `Room ${Math.round(stats.depth ?? 1)}, ${Math.round(stats.kills ?? 0)} defeated, ${Math.round(stats.gold ?? 0)} gold.`;
    this.left.replaceChildren(this.head(!message ? (this.o.heading?.title ?? "You died.") : blame ? "Patch rejected." : "Not this time.", message ? "Your game is exactly as it was." : (this.o.heading?.under ?? fell)), form);
    const ideas = el("div", "ideas", "", ...IDEAS.map((i) => button(i, () => ((input.value = i), input.focus()), "idea")));
    if (message) {
      const why = el("details", "diff", "", el("summary", "", "What went wrong"), ...details.map((d) => el("pre", "", d)));
      this.right.replaceChildren(el("div", "letter", "", el("strong", "", blame ? "A note from The Maintainer" : "That didn't go through"), el("p", "", message), ...(details.length ? [why] : []), ...(broke ? [button("Get a plan", () => void getPlan(), "quiet"), el("p", "dim", "Or use your own key: go back to the title screen and open AI settings.")] : []), ...(blame ? [el("p", "dim", "Try wording it differently, or ask for something a little smaller.")] : [])));
    } else if (save.versions.length) this.right.replaceChildren(el("h3", "", "Your patches so far"), patchList(save.versions, () => this.o.undo()));
    else this.right.replaceChildren(el("h3", "", "Some ideas"), ideas, el("p", "dim", "Every patch works, but each one has a catch. The bigger the wish, the nastier the catch."));
    queueMicrotask(() => input.focus());
  }

  // 2. The plan and its questions.
  private async think() {
    const signal = this.stop.signal;
    this.left.replaceChildren(this.head("Hold on.", "The Maintainer is reading your rule and sighing."), this.ruleSlab());
    this.right.replaceChildren(el("div", "waiting", "", el("div", "spool"), el("p", "", "Working out what that would take")));
    try {
      const { save } = this.o;
      const p = await plan(this.rule, save.versions, save.changes, signal);
      if (p.no) return this.write(p.no, [], true);
      this.o.sound("equip");
      // Every question's previews are made at the same time, so later ones are usually ready.
      const jobs = p.questions.map((q) => previews(this.rule, p.title, q, save.changes, signal).catch(() => null));
      this.question(p, jobs, 0, []);
    } catch (e) {
      this.trouble(e);
    }
  }
  private ruleSlab() {
    return el("div", "slab", "", el("label", "", "Your new rule"), el("div", "rule", this.rule));
  }
  private costSlab(cost: string) {
    return el("div", "slab costly", "", el("b", "", "The cost"), el("p", "", cost));
  }

  private question(p: Plan, jobs: Promise<{ code: string; ok: boolean[] } | null>[], n: number, answers: { ask: string; answer: string }[], look?: Look) {
    this.clear();
    const q = p.questions[n]!;
    const signal = this.stop.signal;
    this.left.replaceChildren(this.head(p.title, `How it looks is up to you.`), this.ruleSlab(), this.costSlab(p.cost));
    let chosen = -1;
    let made: { code: string; ok: boolean[] } | null = null;
    const own = el("input");
    own.maxLength = 160;
    own.placeholder = "Or describe your own";
    own.setAttribute("aria-label", "Describe your own look");
    const done = (answer: string) => {
      const all = [...answers, { ask: q.ask, answer }];
      const shown = made?.ok[chosen] && !own.value.trim() && chosen >= 0 ? { code: made.code, pick: chosen } : look;
      if (n + 1 < p.questions.length) this.question(p, jobs, n + 1, all, shown);
      else void this.make(p, all, shown);
    };
    const next = button(n + 1 < p.questions.length ? "Next" : "Sew it in", () => done(own.value.trim() || q.options[chosen]!));
    next.disabled = true;
    const sync = () => {
      cards.forEach((c, i) => c.setAttribute("aria-checked", String(i === chosen && !own.value.trim())));
      next.disabled = chosen < 0 && !own.value.trim();
    };
    own.oninput = sync;
    own.onkeydown = (e) => {
      if (e.key === "Enter" && !next.disabled) next.click();
    };
    const stages = q.options.map(() => el("div", "stage loading", "", el("div", "spool")));
    const cards = q.options.map((o, i) => {
      const c = el("button", "option", "", stages[i]!, el("span", "", o));
      c.type = "button";
      c.setAttribute("role", "radio");
      c.onclick = () => {
        chosen = i;
        own.value = "";
        this.o.sound("tick", 1 + i * 0.15);
        sync();
      };
      return c;
    });
    const group = el("div", "options", "", ...cards);
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", q.ask);
    this.right.replaceChildren(
      el("div", "top3", "", el("h3", "", q.ask), el("span", "dim", p.questions.length > 1 ? `Question ${n + 1} of ${p.questions.length}` : "")),
      group, el("div", "row", "", own, button("Surprise me", () => done("Surprise me: do something clever that none of the options describe."), "quiet"), next));
    sync();
    void jobs[n]!.then((m) => {
      made = m;
      if (signal.aborted || !group.isConnected) return;
      stages.forEach((s, i) => {
        s.replaceChildren();
        s.classList.remove("loading");
        const none = () => (s.classList.add("none"), s.replaceChildren(el("p", "", "No preview for this one, but you can still pick it.")));
        if (!m?.ok[i]) return none();
        this.boxes.push(new Sandbox(s, m.code, options(s, "preview", i, []), { message() {}, dead: none }));
      });
    });
  }

  // 3. Code, tests, repairs.
  private async make(p: Plan, answers: { ask: string; answer: string }[], look?: Look) {
    this.clear();
    const signal = this.stop.signal;
    const { save } = this.o;
    this.left.replaceChildren(this.head(p.title, "Watch the bot try your rule before you do."), this.ruleSlab(), this.costSlab(p.cost));
    const theatre = el("div", "stage theatre");
    const codeView = el("pre", "typing");
    const caption = el("p", "caption", "Writing real code");
    caption.setAttribute("role", "status");
    const steps = STEPS.map(([id, text]) => el("li", "", "", el("i"), el("span", "", text), el("small")));
    const list = el("ol", "steps", "", ...steps);
    const seam = el("div", "seam", "", ...Array.from({ length: 48 }, () => el("i")));
    this.right.replaceChildren(el("div", "top3", "", el("h3", "", "Sewing it in"), button("Stop", () => this.write(), "quiet small")), seam, theatre, caption, list);

    let furthest = 0;
    const along = (v: number) => {
      const lit = Math.round(v * 48);
      if (lit > furthest) this.o.sound("tick", 0.8 + v);
      furthest = lit;
      [...seam.children].forEach((c, i) => c.classList.toggle("on", i < lit));
    };
    const at = (id: string, note = "") => {
      const k = STEPS.findIndex((s) => s[0] === id);
      steps.forEach((s, i) => (s.className = i < k ? "done" : i === k ? "now" : ""));
      steps[k]!.lastElementChild!.textContent = note;
    };
    const files = new Set<string>();
    /** While the AI works, keep showing the look that was picked, with the code scrolling over it. */
    const working = () => {
      this.clear();
      codeView.textContent = "";
      theatre.replaceChildren(codeView);
      theatre.classList.toggle("bare", !look);
      if (look) this.boxes.push(new Sandbox(theatre, look.code, options(theatre, "preview", look.pick, []), { message() {}, dead: () => theatre.classList.add("bare") }));
    };
    // Before the first line of code arrives the AI is reading, so say what.
    const reading = ["game/main.ts", "game/enemies/enemy.ts", "game/rules/combat.ts", ...p.files].map((f) => f.split("/").pop()!);
    let page = 0;
    const idle = window.setInterval(() => {
      if (typed || !codeView.isConnected) return;
      caption.textContent = page < reading.length ? `Reading ${reading[page]}` : page % 3 ? "Thinking about what could go wrong" : "Working out the catch";
      page++;
    }, 1300);
    signal.addEventListener("abort", () => clearInterval(idle));
    let typed = 0;
    let mending = false;
    const progress = (e: { stage?: string; why?: string; file?: string; code?: string }) => {
      if (e.stage === "write" || e.stage === "repair") {
        typed = 0;
        mending = e.stage === "repair";
        at("write", mending ? "mending" : "");
        along(0);
        working();
        caption.textContent = mending ? "Something didn't work. Fixing it" : "Writing real code";
      }
      if (e.stage === "check") at("check"), along(START.check!), (caption.textContent = "Reading it back for mistakes");
      if (e.file) {
        files.add(e.file);
        caption.textContent = `${mending ? "Mending" : "Stitching"} ${e.file.split("/").pop()}`;
        at("write", `${files.size} file${files.size > 1 ? "s" : ""}`);
      }
      if (e.code) {
        codeView.textContent = e.code;
        codeView.scrollTop = codeView.scrollHeight;
        typed++;
        along(START.check! * (1 - Math.exp(-typed / 130)));
      }
    };
    const testing = (kind: TestKind, done: number) => {
      const k = STEPS.findIndex((s) => s[0] === kind);
      const from = START[kind]!;
      const to = START[STEPS[k + 1]?.[0] ?? ""] ?? 1;
      at(kind);
      caption.textContent = watching[kind];
      along(from + (to - from) * done);
    };
    const watching: Record<TestKind, string> = { rules: "Setting up small tests of your rule", play: "A bot is playing your version, sped up", clear: "Now a bot that can't die has to win a room", boss: "And the same bot has to beat the boss" };
    try {
      const order: Order = { kind: "player", rule: this.rule, title: p.title, cost: p.cost, files: p.files, answers, versions: save.versions, changes: save.changes };
      if (this.o.busy()) (caption.textContent = "Waiting for a friend's patch to finish"), clearInterval(idle);
      const { built, notes } = await this.o.turn(async () => {
        // Whatever a friend added while this one waited is underneath it now.
        Object.assign(order, { versions: [...save.versions], changes: save.changes });
        const made = await forge(order, {
          stage: theatre, marks: this.marks(true), progress,
          testing: (kind, done) => {
            if (done === 0) this.clear(), theatre.replaceChildren(...theatre.querySelectorAll("iframe")), theatre.classList.remove("bare");
            testing(kind, done);
          },
        }, signal);
        along(1);
        await this.o.ship(made.built, this.rule, made.power);
        return made;
      }, signal);
      this.shipped(built, notes);
    } catch (e) {
      this.trouble(e);
    } finally {
      clearInterval(idle);
    }
  }

  // 4. Either way, say what happened.
  private shipped(b: Built, notes: string[]) {
    this.clear();
    this.o.sound("legend");
    const label = this.o.save.label;
    const reply = this.o.reply;
    const play = reply ? button("See what he thinks", () => void this.answer(reply)) : button(`Play ${label}`, () => this.o.play());
    this.left.replaceChildren(this.head(`${label} is out.`, reply ? "It passed every test. The Maintainer has been watching you play, and he has a patch of his own." : "It passed every test, and it's sewn into your dungeon for good."), el("div", "row", "", play));
    this.right.replaceChildren(el("h3", "", "Patch notes"), patchCard({ ...b, label, rule: this.rule }), el("ul", "proof", "", ...notes.map((n) => el("li", "", `Bot: ${n.toLowerCase()}`))), diffView(b.diff));
    play.focus();
  }
  // 5. The Maintainer's turn. His patch was written during the run, and now has to fit on top of the new version.
  private async answer(reply: NonNullable<PatchScreenOptions["reply"]>) {
    this.clear();
    const signal = this.stop.signal;
    const { save } = this.o;
    const theatre = el("div", "stage theatre coralled");
    const caption = el("p", "caption", "He's clearing his throat");
    caption.setAttribute("role", "status");
    const skip = button("Skip his patch", () => this.o.play(), "quiet small");
    this.left.replaceChildren(this.head("His turn.", "He gets one patch too. It always leaves you a way to win."));
    this.right.replaceChildren(el("div", "top3", "", el("h3", "coral", "The Maintainer is typing"), skip), theatre, caption);
    const lines = ["Straightening his glasses", "Reading your code and tutting", "Making sure it's still fair. Reluctantly"];
    let n = 0;
    const chat = window.setInterval(() => (caption.textContent = lines[n++ % lines.length]!), 2600);
    try {
      const first = await reply.built;
      signal.throwIfAborted();
      const built = await this.o.turn(async () => {
        const order: Order = { ...reply.order, title: first.title, cost: first.cost, versions: [...save.versions], changes: save.changes, replay: { note: first.note, tests: first.tests, diff: first.diff } };
        const made = await forge(order, { stage: theatre, marks: [...save.marks, { author: "boss", seed: 9 }], repairs: 2, progress() {}, testing() {} }, signal);
        await this.o.replyShipped(made.built, made.power);
        return made.built;
      }, signal);
      this.o.sound("bossup");
      const play = button(`Play ${save.label}`, () => this.o.play());
      this.left.replaceChildren(this.head("Ugh.", `${save.label} is live, whether you like it or not.`), el("div", "row", "", play));
      this.right.replaceChildren(el("h3", "coral", "A patch from The Maintainer"), patchCard({ ...built, label: save.label, author: "boss", rule: "" }), diffView(built.diff));
      play.focus();
    } catch (e) {
      if (signal.aborted) return;
      console.warn("[boss] his patch didn't make it", e);
      this.o.replyFailed();
      const play = button(`Play ${save.label}`, () => this.o.play());
      this.left.replaceChildren(this.head("Never mind.", "His patch didn't compile."), el("div", "row", "", play));
      this.right.replaceChildren(el("div", "letter", "", el("strong", "", "A note from The Maintainer"), el("p", "", "There was going to be a patch. There isn't. We won't be discussing it.")));
      play.focus();
    } finally {
      clearInterval(chat);
    }
  }

  private trouble(e: unknown) {
    if (this.stop.signal.aborted) return;
    this.o.sound("hotfix");
    if (e instanceof Problem) return e.message ? this.write(e.message, [], false, e.plan) : this.write(GRUMBLES[Math.floor(Math.random() * GRUMBLES.length)]!, e.details, true);
    console.error(e);
    this.write("Something on my end fell over. Your game hasn't changed. Give it another go.");
  }
}
