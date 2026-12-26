// Playing in a friend's game: their picture, your hands.
import type { InputState } from "../protocol/messages.ts";
import { GameAudio } from "./audio.ts";
import { calm } from "./calm.ts";
import { el, Hud } from "./hud.ts";
import { Input } from "./input.ts";
import { button, patchCard } from "./patch-screen.ts";
import { PartyGuest, type Job } from "./party.ts";

const view = document.querySelector<HTMLElement>("#view")!;
const ui = document.querySelector<HTMLElement>("#ui")!;
const code = (new URLSearchParams(location.hash.slice(1)).get("join") ?? "").slice(0, 12);
const audio = new GameAudio();
const hud = new Hud();
const input = new Input(view);
const COLORS = ["yellow", "blue", "pink", "green"];
let screen: HTMLElement | null = null;
let inside = false;

const party = new PartyGuest({
  seat(slot) {
    hud.version.textContent = `You're the ${COLORS[slot] ?? "other"} one`;
  },
  hud: (h) => hud.update(h),
  sound: (n, g, p, a) => audio.play(n, g, p, a),
  status(text, canWrite) {
    now.text = text;
    now.write = canWrite;
    render();
  },
  job(j) {
    now.job = j;
    if (j.step === "done") audio.play("legend");
    render();
  },
  blank(weapon) {
    now.blank = weapon;
    render();
  },
  news(title, text) {
    ui.querySelector(".toast")?.remove();
    const t = el("aside", "slab toast", "", el("strong", "", title), el("p", "", text));
    ui.append(t);
    setTimeout(() => t.remove(), 6000);
  },
  over(why) {
    inside = false;
    show(el("section", "screen center", "", el("div", "slab legend", "", el("h3", "", "That's it for now"), el("p", "", why), el("a", "", "Play your own"))));
    ui.querySelector("a")!.href = "/play";
  },
});

const now = { text: "", write: false, blank: "", job: null as Job | null };
/** Which screen is up, so a repeat of the same news doesn't wipe what's being typed. */
let up = "";
const panel = (...kids: Node[]) => el("section", "screen center", "", el("div", "slab legend", "", ...kids));

function render(): void {
  if (!inside) return;
  const j = now.job;
  const was = up;
  up = !now.text ? "" : now.blank ? "blank" : j?.step === "ask" ? "ask" : j?.step === "make" ? "make" : now.write ? `write ${j?.step === "no" ? j.says : ""}` : j?.step === "done" ? "done" : `wait ${now.text}`;
  if (!up) return show(null);
  if (up === "make" && was === "make") return paint(j!);
  if (up === was) return;
  if (up === "blank") return ask("Legendary", `One line on your ${now.blank} is blank, and it's yours to write. The fight is waiting for you.`, "every third hit calls down lightning", "Write it", (t) => (party.say({ k: "line", text: t }), (now.blank = ""), render()), () => (party.say({ k: "line", text: "" }), (now.blank = ""), render()));
  if (up === "ask") return choose(j!);
  if (up === "make") {
    show(panel(el("h3", "", "Your patch"), says, el("div", "gauge", "", bar), el("p", "dim", "If the host goes back in first, your patch joins the game between waves.")));
    return paint(j!);
  }
  if (up === "done") return show(panel(el("h3", "", "It's in"), patchCard({ ...j!, rule: mine, label: "" }), el("p", "dim", now.text)));
  if (now.write) return ask("Write one new rule", j?.step === "no" ? j.says : "The party fell. Everyone gets a patch, and yours changes the game for all of you.", "enemies explode when they die", "Patch it", (t) => ((mine = t), party.say({ k: "rule", text: t })));
  show(panel(el("h3", "", "Hang on"), el("p", "", now.text)));
}
let mine = "";
const says = el("p");
says.setAttribute("role", "status");
const bar = el("i");
function paint(j: Job) {
  says.textContent = j.says;
  bar.style.transform = `scaleX(${j.done})`;
}
function ask(title: string, under: string, hint: string, go: string, send: (t: string) => void, skip?: () => void) {
  const field = el("input");
  field.maxLength = skip ? 120 : 200;
  field.placeholder = hint;
  field.value = skip ? "" : mine;
  field.setAttribute("aria-label", title);
  field.oninput = () => party.say({ k: "writing" });
  const send1 = el("button", "", go);
  const form = el("form", "slab legend", "", el("h3", "", title), el("p", "", under), field, el("div", "row", "", send1, ...(skip ? [button("Leave it blank", skip, "quiet")] : [])));
  form.onsubmit = (e) => {
    e.preventDefault();
    const t = field.value.trim().replace(/\s+/g, " ");
    if (t.length < 3) return field.focus();
    send1.disabled = true;
    send(t);
  };
  show(el("section", "screen center", "", form));
  field.focus();
}
/** How it should look. One choice per question, or their own words. */
function choose(j: Job) {
  const form = el("form", "slab legend picks", "", el("h3", "", j.title), el("p", "cost", "", el("b", "", "The cost "), new Text(j.cost)));
  const fields = j.questions.map((q, n) => {
    const own = el("input");
    own.maxLength = 160;
    own.placeholder = "Or describe your own";
    own.setAttribute("aria-label", `${q.ask} Your own answer`);
    form.append(el("fieldset", "", "", el("legend", "", q.ask), ...q.options.map((o, i) => {
      const r = el("input");
      r.type = "radio";
      r.name = `q${n}`;
      r.value = o;
      r.checked = i === 0;
      return el("label", "", "", r, new Text(o));
    }), own));
    return () => own.value.trim() || form.querySelector<HTMLInputElement>(`input[name=q${n}]:checked`)?.value || "";
  });
  const go = el("button", "", "Sew it in");
  form.append(el("div", "row", "", go));
  form.onsubmit = (e) => {
    e.preventDefault();
    go.disabled = true;
    party.say({ k: "pick", picks: fields.map((f) => f()) });
  };
  show(el("section", "screen center", "", form));
}

function show(s: HTMLElement | null) {
  screen?.remove();
  screen = s;
  input.enabled = !s && inside;
  input.release();
  view.classList.toggle("play", input.enabled);
  hud.root.style.opacity = input.enabled ? "1" : "0";
  if (s) ui.append(s);
}

calm.watch((on) => audio.gentle(on));
view.append(party.video);
ui.append(hud.root);
const name = el("input");
name.maxLength = 16;
name.placeholder = "Your name";
name.setAttribute("aria-label", "Your name");
const why = el("p", "error");
const go = el("button", "", "Join");
const form = el("form", "slab legend", "", el("h3", "", `Room ${code}`), el("p", "", "Your friend is running the game. You get your own hero, and when the party falls you write a patch of your own."), name, el("div", "row", "", go), why, el("p", "dim", "WASD to move, click to attack, right click for the bow, Space to roll, Q for the potion, E to take loot."));
form.onsubmit = async (e) => {
  e.preventDefault();
  audio.start();
  go.disabled = true;
  why.textContent = "";
  go.textContent = "Joining";
  try {
    await party.join(code, name.value.trim());
    inside = true;
    show(null);
  } catch (x) {
    why.textContent = (x as Error).message;
    go.disabled = false;
    go.textContent = "Join";
  }
};
form.append(calm.button());
show(el("section", "screen center title", "", form));
name.focus();

/** The picture may not fill the window, so aim is measured against the picture. */
function framed(i: InputState): InputState {
  const { videoWidth: w, videoHeight: h } = party.video;
  if (!w || !h) return i;
  const scale = Math.min(innerWidth / w, innerHeight / h);
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  return { ...i, aimX: clamp(i.aimX / ((w * scale) / innerWidth)), aimY: clamp(i.aimY / ((h * scale) / innerHeight)) };
}
let sentAt = 0;
let last = "";
(function pump() {
  requestAnimationFrame(pump);
  if (!input.enabled) return;
  const i = framed(input.read());
  const key = `${i.moveX},${i.moveY},${i.down}`;
  const now = performance.now();
  if (!i.pressed.length && key === last && now - sentAt < 33) return;
  last = key;
  sentAt = now;
  party.input(i);
})();
