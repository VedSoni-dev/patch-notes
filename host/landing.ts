// The front page. The dungeon behind the title is the real game, played by the same bot that tests patches.
import "@fontsource/jersey-15";
import "@fontsource/atkinson-hyperlegible";
import "@fontsource/atkinson-hyperlegible/700.css";
import "./style.css";
import "./landing.css";
import { el } from "./hud.ts";
import { Sandbox } from "./sandbox.ts";

interface Sample { title: string; rule: string; note: string; cost: string; code: string }
// Real patches, with excerpts of the code exactly as the AI wrote it.
const SAMPLES: Sample[] = [
  { title: "Rest in Bounce", rule: "dead enemies leave behind a trampoline", note: "Dead enemies now leave squashed chicken cushions. The chickens have made no further comment.", cost: "Cushions pop you straight up, even when you are trying to collect nearby loot.",
    code: `for (const c of this.cushions) {
  if (c.age < ARM) continue;
  if ((h.x - c.x) ** 2 + (h.z - c.z) ** 2 > 1.05 ** 2) continue;
  if (Math.abs(floor - this.w.room.ground(c.x, c.z)) > 0.8) continue;
  flight.air = true;
  flight.vy = SPEED;
  flight.flare = 0.5;
  c.recoil = 0.45;
  h.y = floor + SPEED * dt;
  h.bounce();` },
  { title: "Fowl Play", rule: "every enemy is now a chicken", note: "Every enemy now looks like a chicken, complete with frantic waddles and a comb that has no sense of proportion.", cost: "Defeated chickens leave eggs behind for ten seconds. Step on one and you lose most of your footing.",
    code: `/** A moving chicken takes short, alternating sideways steps. */
waddle(e: Enemy, dt: number) {
  if (e.boss || e.puppet || e.dead || e.stun > 0) return;
  const speed = Math.hypot(e.vx, e.vz);
  if (speed < 0.25) return;
  const phase = e.t * 23 + e.x * 1.7 + e.z * 0.9;
  const sideways = Math.sin(phase) * Math.min(speed * 0.38, 1.15);
  e.vx += (e.vz / speed) * sideways * Math.min(1, dt * 18);` },
  { title: "Three Seconds, No Refunds", rule: "I can rewind time 3 seconds", note: "Press Use to retrace three seconds of footsteps. Defeated enemies reassemble from scattered cubes when you arrive.", cost: "Rewinding restores enemies you killed during those three seconds.",
    code: `const past = target.heroes.find((s) => s.hero === h);
if (!past) return false;

const path: { x: number; z: number }[] = [{ x: h.x, z: h.z }];
for (let i = this.frames.length - 1; i >= 0; i--) {
  const frame = this.frames[i]!;
  if (frame.time < target.time) break;
  const point = frame.heroes.find((s) => s.hero === h);
  if (point) path.push({ x: point.x, z: point.z });
}` },
];
const card = document.querySelector("#card")!;
const snippet = document.querySelector("#snippet")!;
const tabs = [...document.querySelectorAll<HTMLButtonElement>(".tries button")];
function pick(n: number) {
  const s = SAMPLES[n]!;
  tabs.forEach((t, i) => t.setAttribute("aria-selected", String(i === n)));
  card.replaceChildren(el("header", "", "", el("strong", "", s.title)), el("p", "said", `“${s.rule}”`), el("p", "", s.note), el("p", "cost", "", el("b", "", "The cost "), new Text(s.cost)));
  snippet.textContent = s.code;
}
tabs.forEach((t, i) => (t.onclick = () => pick(i)));
pick(0);

const live = document.querySelector<HTMLElement>("#live")!;
let box: Sandbox | null = null;
async function run() {
  const g = (await (await fetch("/game.json")).json()) as { code: string };
  let lives = 0;
  const boot = () => {
    if (lives++ > 2) return;
    box = new Sandbox(live, g.code, {
      width: live.clientWidth, height: live.clientHeight, dpr: 1, mode: "live", pick: 0, test: 0, seed: 21 + lives, patches: [], lines: [], resume: null, threat: 0,
      flags: { stress: 0, god: true, bot: true, room: [2, 5, 1][lives - 1]!, calm: false },
    }, { message: (m) => m.type === "ready" && live.classList.add("on"), dead: () => boot() });
  };
  boot();
  // No need to run a dungeon nobody can see.
  new IntersectionObserver(([e]) => box?.send({ type: e!.isIntersecting ? "resume" : "pause" })).observe(live);
  document.addEventListener("visibilitychange", () => box?.forgive());
  addEventListener("resize", () => box?.send({ type: "resize", width: live.clientWidth, height: live.clientHeight, dpr: 1 }));
}
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) void run().catch(() => {});
