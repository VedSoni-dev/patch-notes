import type { BootOptions, GameMessage, TestKind } from "../protocol/messages.ts";
import { GameAudio } from "./audio.ts";
import { aiSettings } from "./ai-settings.ts";
import { brain } from "./brain.ts";
import { calm } from "./calm.ts";
import { Crew, type Wanted } from "./crew.ts";
import { backstage, forge } from "./forge.ts";
import { el, Hud } from "./hud.ts";
import { Input } from "./input.ts";
import { button, patchCard, patchList, PatchScreen } from "./patch-screen.ts";
import { ICE, PartyHost } from "./party.ts";
import { Sandbox, type DeathCause } from "./sandbox.ts";
import { Save, type Version as SavedVersion } from "./save.ts";
import { build, move, patch, Problem, status, type Built, type Order, type Progress } from "./server.ts";

const view = document.querySelector<HTMLElement>("#view")!;
const ui = document.querySelector<HTMLElement>("#ui")!;
const query = new URLSearchParams(location.search);
const dev = query.has("dev");
const BOSS_ROOM = 10;

interface Version { label: string; code: string }
type Stats = Record<string, number>;

const audio = new GameAudio();
const hud = new Hud();
const input = new Input(view);
const save = new Save();

/** off: no server, or no AI. locked: there is one, but this browser needs a code. */
let ai: "off" | "locked" | "on" = "off";
let original = "";
/** Which unpatched game this is. Saves remember theirs. */
let base = "";
let era = 0;
let good: Version = { label: "v1.0", code: "" };
let box = null as Sandbox | null;
let screen: HTMLElement | null = null;
let patching: PatchScreen | null = null;
let playing = false;
let restores = 0;
let bootAt = 0;
let beat = null as Extract<GameMessage, { type: "heartbeat" }> | null;

/** Everything about the run in progress that has to outlive a reload of the sandbox. */
const run = {
  resume: null as string | null,
  stats: {} as Stats,
  /** Kept for the whole run, so a room looks the same after something is sewn in. */
  seed: 1,
  room: 1,
  /** A legendary line being written in the background. */
  item: null as { stop: AbortController } | null,
  /** A line that didn't work out, offered again at the next doorway. */
  retry: null as { uid: number; name: string; text: string; why: string } | null,
};
/** Finished while the run was going on. It drops in between waves, when nothing else is happening. */
let unsewn: Built | null = null;
/** The Maintainer's next patch. Written while the player fights, shown after they've patched. */
let reply: { order: Order; built: Promise<Built> } | null = null;

const log: { at: number; cause: DeathCause; detail: string; afterMs: number }[] = [];
const reports: string[] = [];
const timings: Record<string, number> = {};

const HOTFIX: Record<DeathCause, string> = {
  frozen: "The dungeon thought about something so hard it stopped. I have thrown that thought away.",
  "never started": "This one didn't even get out of bed. I've put yesterday's dungeon back.",
  "kept crashing": "It kept falling over, so I've stopped picking it up. The old one stands fine.",
  "too many things": "Somebody filled my dungeon to the ceiling. I have emptied it. You're welcome.",
  "message flood": "It wouldn't stop talking. I sympathise with the wall it was talking to.",
};

// ---- friends ----

const party = new PartyHost({
  changed() {
    crew.sync(party.friends);
    box?.send({ type: "party", size: party.friends.length + 1 });
    for (const f of party.friends) if (!shown.has(f.id)) shown.add(f.id), box?.call(f.id, ICE), toast(`${f.name} joined`, "Everyone gets your patches.");
    for (const id of shown) if (!party.friends.some((f) => f.id === id)) shown.delete(id), box?.hang(id), toast("A friend left", "They can come back with the same code.");
    tellFriends();
  },
  input: (slot, i) => playing && box?.send({ type: "input", slot, ...i }),
  writing: (id) => crew.writing(id),
  rule: (id, text) => void crew.rule(id, text),
  picked: (id, picks) => crew.picked(id, picks),
  line: (id, text) => void crew.line(id, text),
  signal: (id, d) => box?.signal(id, d),
});
/** Friends whose video is already running. */
const shown = new Set<string>();
/** What each friend is holding, for when a legendary needs its name. */
const weapons = new Map<number, string>();
/** Friends write patches of their own, made here with the host's AI. */
const crew = new Crew({
  save,
  send: (id, m) => party.tell(id, m),
  make: craft,
  shipped(name, b, line) {
    toast(line ? `${name}'s line is ready` : `${name}'s patch is in`, unsewn ? `${b.title}. It joins you after this wave.` : `${b.title}. ${b.note}`);
  },
  changed: tellFriends,
  written: () => screen?.classList.contains("holding") && show(null),
});
/** Whether friends may use the host's AI. */
const sharing = {
  get on() {
    try {
      return localStorage.getItem("patch-share") !== "0";
    } catch {
      return true;
    }
  },
  set(v: boolean) {
    try {
      localStorage.setItem("patch-share", v ? "1" : "0");
    } catch {
      /* Private window. */
    }
  },
};
/** Keeps friends in the loop while the host is in a menu. */
function tellFriends() {
  const text = playing ? "" : screen?.classList.contains("holding") ? "Someone is writing a line on their weapon." : crew.open ? "The party fell. The host is choosing what happens next." : "The host has paused.";
  for (const f of party.friends) party.tell(f.id, { k: "status", text, write: ai === "on" && sharing.on && crew.canWrite(f.id) });
  patching?.friends(ai === "on" && sharing.on ? crew.list() : []);
}
function shareBox() {
  const tick = el("input");
  tick.type = "checkbox";
  tick.checked = sharing.on;
  tick.onchange = () => (sharing.set(tick.checked), tellFriends());
  return el("label", "share", "", tick, new Text(" Friends can write patches with my AI"));
}
function friendsScreen() {
  const link = el("input");
  link.readOnly = true;
  link.setAttribute("aria-label", "Link for your friends");
  const copy = button("Copy link", () => void navigator.clipboard.writeText(link.value).then(() => (copy.textContent = "Copied")));
  copy.disabled = true;
  const code = el("div", "room", "Opening a room");
  const who = el("p", "", party.friends.length ? `Here now: ${party.friends.map((f) => f.name).join(", ")}.` : "Nobody's here yet. They can join any time, even mid-fight.");
  party.open().then((c) => {
    code.textContent = c;
    link.value = `${location.origin}/play#join=${c}`;
    copy.disabled = false;
  }, () => (code.textContent = "Couldn't open a room. Check your connection."));
  return el("section", "screen center", "", el("div", "slab legend invite", "", el("h3", "", "Play with friends"), el("p", "", "Up to three friends can join. The game runs on your computer, so they need nothing but the link, and everyone can write patches. They're all made with your AI."), code, el("div", "row", "", link, copy), who, shareBox(), el("p", "dim", "Keep this tab open and in front while you play together."), el("div", "row", "", button("Done", () => show(save.last || run.resume ? pauseScreen() : titleScreen()), "quiet"))));
}

// ---- running a version ----

function boot(version: Version, carry = false) {
  box?.kill();
  beat = null;
  unsewn = null;
  if (!carry) {
    run.resume = null;
    run.stats = {};
    run.retry = null;
    run.seed = Number(query.get("seed")) || Math.floor(Math.random() * 1e9);
  }
  hud.version.textContent = version.label;
  const startedAt = (bootAt = performance.now());
  box = new Sandbox(
    view,
    version.code,
    {
      width: innerWidth, height: innerHeight, dpr: devicePixelRatio, mode: "live", pick: 0, test: 0,
      seed: run.seed,
      flags: {
        stress: dev ? Number(query.get("stress")) || 0 : 0, god: dev && query.has("god"), bot: dev && query.has("bot"), calm: false,
        room: (dev && Number(query.get("room"))) || 1,
      },
      patches: version.code === original ? [] : save.marks,
      lines: save.lines, resume: run.resume, threat: dev && query.has("threat") ? Number(query.get("threat")) : save.threat, gentle: calm.on,
    },
    {
      message: receive,
      dead(cause, detail) {
        const afterMs = Math.round(performance.now() - startedAt);
        log.push({ at: Date.now(), cause, detail, afterMs });
        console.warn(`[sandbox] ${cause} after ${afterMs} ms`, detail);
        // The last good version has failed too. Stop retrying rather than loop forever.
        if (++restores > 3) return show(brokenScreen());
        void recover(version, cause);
      },
      signal: (id, d) => party.signal(id, d),
    },
  );
}

/** Loads whatever is on top of the player's stack. Falls back a patch at a time if one won't build. */
async function loadCurrent() {
  // Patches made for an older game stay in the save, untouched, until they've been moved over.
  if (save.last && save.last.base !== base) {
    good = { label: save.original, code: original };
    return;
  }
  while (save.last && ai === "on") {
    try {
      good = { label: save.label, code: (await build(save.changes)).code };
      return;
    } catch (e) {
      // Only a real build failure costs a patch. Being offline doesn't.
      if (!(e instanceof Problem) || !e.details.length) {
        toast("Playing the original for now", "I couldn't load your patches. They're safe. Reload to try again.");
        break;
      }
      console.warn("[save] this version no longer builds, taking it off", e);
      await save.pop();
    }
  }
  good = { label: save.original, code: original };
}

/** A version crashed while being played. If it was a patch, it comes off for good, and the run carries on. */
async function recover(version: Version, cause: DeathCause) {
  let pulled = "";
  if (version.label !== "test" && version.label === save.label && save.last) {
    pulled = save.last.title;
    await save.pop();
    await loadCurrent();
  }
  hotfix(cause, pulled);
  boot(good, version.label !== "test");
}

function receive(m: GameMessage) {
  if (m.type === "hud") {
    if (m.slot === 0) hud.update(m.hud);
    else weapons.set(m.slot, m.hud.weapon.name), party.send(m.slot, { k: "hud", h: m.hud });
  }
  else if (m.type === "audio") {
    audio.play(m.sound, m.gain, m.pitch, m.pan);
    party.all({ k: "snd", n: m.sound, g: m.gain, p: m.pitch, a: m.pan });
  }
  else if (m.type === "state") run.resume = m.data;
  else if (m.type === "heartbeat") {
    if (dev && !beat) timings.beat = performance.now() - bootAt;
    beat = m;
    // Five healthy seconds earns a clean record, whatever the frame rate.
    if (performance.now() - bootAt > 5000) restores = 0;
  } else if (m.type === "error") {
    if (dev) reports.push(m.message);
    console.warn("[game]", m.message);
  } else if (m.type === "ready") {
    if (dev) timings.ready = performance.now() - bootAt;
    box?.send({ type: "party", size: party.friends.length + 1 });
    for (const f of party.friends) box?.call(f.id, ICE);
    if (!playing) box?.send({ type: "pause" });
  } else if (m.type === "run") happened(m.event, m.stats);
}

/** The story, one event at a time. */
function happened(event: Extract<GameMessage, { type: "run" }>["event"], stats: Stats) {
  run.stats = { ...run.stats, ...stats };
  const fast = dev && query.has("bot");
  switch (event) {
    case "roomStarted":
      run.room = stats.depth ?? run.room;
      audio.mood("calm");
      sew();
      if (run.retry && playing) {
        const { uid, name, text, why } = run.retry;
        run.retry = null;
        blankLine(uid, name, text, why);
      }
      break;
    case "waveStarted":
      audio.mood("fight");
      if ((stats.depth ?? 1) >= 2 || (stats.seconds ?? 0) > 60) plot();
      break;
    case "waveCleared":
      sew();
      break;
    case "roomCleared":
      audio.mood("calm");
      break;
    case "bossStarted":
      audio.mood("boss");
      plot();
      break;
    case "blank":
      // The HUD catches up a moment after the pickup, and it's what knows the new weapon's name.
      setTimeout(() => {
        const slot = Math.round(stats.slot ?? 0);
        if (slot) return void (ai === "on" && sharing.on && playing && hold(slot, stats.uid ?? 0));
        if (ai === "on" && !run.item && playing && !fast) blankLine(stats.uid ?? 0, hud.weaponName || "This weapon");
      }, 150);
      break;
    case "won":
      audio.mood("calm");
      setTimeout(() => void ending(), fast ? 100 : 1200);
      break;
    case "died":
      audio.mood("calm");
      setTimeout(() => void afterDeath(), fast ? 200 : 1500);
      break;
    case "looted":
  }
}

// ---- patches ----

const shipPlayer = async (b: Built, rule: string, power: number, line?: { id: string; uid: number; text: string }) => {
  await save.push({ author: "player", rule, title: b.title, note: b.note, cost: b.cost, changes: b.changes, diff: b.diff, power, base, era, ...(line ? { line } : {}) });
  good = { label: save.label, code: b.code };
};

/** Starts The Maintainer writing his patch, once per death, while the player is busy. */
function plot() {
  if (ai !== "on" || reply) return;
  const order: Order = { kind: "boss", rule: "", title: "", cost: "", files: [], answers: [], versions: [...save.versions], changes: save.changes, stats: { ...run.stats, depth: run.room }, power: save.threat };
  const built = patch(order, 2, () => {}, new AbortController().signal);
  const mine = { order, built };
  reply = mine;
  built.catch((e) => {
    console.warn("[boss] couldn't write a patch", e);
    if (reply === mine) reply = null;
  });
}

function openPatchScreen(heading?: { title: string; under: string }) {
  const answer = reply;
  const p = new PatchScreen({
    save, stats: { ...run.stats, depth: run.room }, ...(heading ? { heading } : {}),
    reply: answer ?? undefined,
    ship: (b, rule, power) => shipPlayer(b, rule, power),
    turn: inTurn,
    busy: () => queued > 0,
    async replyShipped(b, power) {
      await save.push({ author: "boss", rule: "", title: b.title, note: b.note, cost: b.cost, changes: b.changes, diff: b.diff, power, base, era });
      good = { label: save.label, code: b.code };
      reply = null;
    },
    replyFailed: () => (reply = null),
    play: again,
    async undo() {
      await save.pop(save.mine.length);
      await loadCurrent();
      openPatchScreen(heading);
    },
    sound: (n, pitch = 1) => audio.play(n, 0.5, pitch),
  });
  show(p.root);
  patching = p;
  tellFriends();
}
function again() {
  show(null);
  boot(good);
}

async function afterDeath() {
  crew.round();
  if (run.item) toast("Your line was lost", "It wasn't finished when you died.");
  run.item?.stop.abort();
  run.item = null;
  if (ai === "on") openPatchScreen();
  else show(deathScreen());
}

// ---- legendary lines ----

function blankLine(uid: number, name: string, before = "", why = "") {
  const field = el("input");
  field.maxLength = 120;
  field.value = before;
  field.placeholder = "every third hit calls down lightning";
  field.setAttribute("aria-label", "The missing line");
  const go = button("Write it", () => form.requestSubmit());
  const form = el("form", "slab legend", "", el("h3", "", name), el("p", "", why || "Legendary. One line on it is blank, and it's yours to write."), field, el("div", "row", "", go, button("Leave it blank", () => show(null), "quiet")), el("p", "dim", "It takes about a minute to make. Keep fighting, and it takes hold between waves."));
  form.onsubmit = (e) => {
    e.preventDefault();
    const text = field.value.trim().replace(/\s+/g, " ");
    if (text.length < 3) return field.focus();
    show(null);
    void writeLine(uid, name, text);
  };
  show(el("section", "screen center", "", form));
  field.focus();
}
async function writeLine(uid: number, name: string, text: string) {
  const job = { stop: new AbortController() };
  run.item = job;
  toast("Being sewn into the blade", `\u201c${text}\u201d`);
  try {
    await craft({ kind: "item", rule: text, title: name, cost: "", files: [], answers: [], line: { uid, weapon: name } }, { progress() {}, testing() {} }, job.stop.signal);
    toast("The line is ready", run.room >= BOSS_ROOM ? "It'll be there on your next run." : "It takes hold after this wave.");
  } catch (e) {
    if (job.stop.signal.aborted) return;
    console.warn("[line] didn't work out", e);
    // Say what really happened: a problem with the service is not a problem with the line.
    const service = e instanceof Problem && e.message;
    run.retry = { uid, name, text, why: service ? `${service} Your line is still here.` : "I couldn't get that line to work after three tries. Try saying it more simply, like what happens and when." };
    toast(service ? "Your line is on hold" : "That line didn't work", service ? `${service} You can try again in the next room.` : "You can try another in the next room.");
  } finally {
    if (run.item === job) run.item = null;
  }
}
/** A friend picked up a blank legendary. The fight waits while they write on it, unless the host would rather not. */
function hold(slot: number, uid: number) {
  const friend = party.friends[slot - 1];
  const name = friend && crew.found(friend.id, uid, weapons.get(slot) ?? "This weapon");
  if (!name) return;
  show(el("section", "screen center holding", "", el("div", "slab legend", "", el("h3", "", "Legendary"), el("p", "", `${name} found a weapon with a blank line, and is writing on it.`), el("div", "row", "", button("Keep fighting", () => (crew.skipBlanks(), show(null)), "quiet")))));
}

// ---- one patch at a time ----

/** Each patch is built on top of the last one, so only one can be in the works. */
let lane: Promise<unknown> = Promise.resolve();
let queued = 0;
function inTurn<T>(go: () => Promise<T>, signal: AbortSignal): Promise<T> {
  queued++;
  const mine = lane.then(() => {
    signal.throwIfAborted();
    return go();
  }).finally(() => queued--);
  lane = mine.catch(() => {});
  return mine;
}
/** Makes and tests a patch out of sight, then puts it on the stack. */
function craft(w: Wanted, on: { progress(p: Progress): void; testing(k: TestKind, done: number): void }, signal: AbortSignal): Promise<Built> {
  return inTurn(async () => {
    const under = save.last;
    const stage = backstage();
    try {
      const id = `L${1 + save.lines.length + Math.floor(Math.random() * 900) * 10}`;
      const { line, ...ask } = w;
      const order: Order = { ...ask, versions: [...save.versions], changes: save.changes, ...(line ? { item: { id, name: line.weapon, weapon: "sword or hammer" } } : {}) };
      const { built, power } = await forge(order, { stage, marks: save.marks, ...on }, signal);
      // Something was taken off the stack, or the save was swapped, while this was being made.
      if (save.last !== under) throw new Problem("The dungeon was changed while that was being made. Try it again.");
      await shipPlayer(built, w.rule, power, line ? { id, uid: line.uid, text: w.rule } : undefined);
      if (!crew.open) unsewn = built;
      return built;
    } finally {
      stage.remove();
    }
  }, signal);
}
/** Swaps in anything finished since the last pause in the fighting. */
function sew() {
  const b = unsewn;
  if (!b) return;
  boot(good, true);
  toast(b.title, b.note);
}

// ---- endings ----

/** He's beaten. Nothing is taken away: the reward is another patch, and he comes back angrier. */
async function ending() {
  save.wins++;
  await save.store();
  crew.round();
  run.item?.stop.abort();
  run.item = null;
  const s = run.stats;
  const stat = (n: number, what: string) => el("div", "", "", el("strong", "", String(Math.round(n || 0))), el("span", "", what));
  const onward = button(ai === "on" ? "Write your reward" : "Go again", () =>
    ai === "on" ? openPatchScreen({ title: "You beat him.", under: `He'll be back at Threat ${Math.round(save.threat)}. Write something to be ready.` }) : again());
  const quotes = ["Fine. You maintain it, then. See how you like the tickets.", "I'm not gone. I'm on leave. There's a difference.", "I'll be back with a rewrite. In a better language."];
  show(el("section", "screen credits", "", el("h2", "", save.wins > 1 ? `Beaten ${save.wins} times.` : "The dungeon is yours."),
    el("p", "", `\u201c${quotes[(save.wins - 1) % quotes.length]}\u201d`), el("div", "stats", "", stat(Math.max(1, (s.seconds ?? 0) / 60), "minutes"), stat(s.kills ?? 0, "defeated"), stat(s.dealt ?? 0, "damage"), stat(s.gold ?? 0, "gold")),
    el("p", "", "Your patches are all still yours. But he's been taking notes, so next time everything down there hits harder."), el("div", "row", "", onward),
    ...(save.versions.length ? [el("div", "roll", "", el("h3", "", "The build that did it"), el("div", "stack", "", ...save.versions.map((v) => patchCard(v))))] : [])));
}

// ---- screens ----

function show(s: HTMLElement | null) {
  patching?.close();
  patching = null;
  screen?.remove();
  screen = s;
  playing = !s;
  input.enabled = playing;
  input.release();
  view.classList.toggle("play", playing);
  hud.root.style.opacity = playing ? "1" : "0";
  box?.send({ type: playing ? "resume" : "pause" });
  if (playing) crew.close();
  tellFriends();
  if (s) {
    ui.append(s);
    if (!s.querySelector("input, textarea")) s.querySelector("button")?.focus();
  }
}
const start = (text: string, go: () => void) =>
  button(text, () => {
    audio.start();
    go();
  });
const key = (k: string, what: string) => el("div", "", "", el("kbd", "", k), new Text(what));
const keys = () =>
  el("div", "keys", "", key("WASD", "Move"), key("Click", "Attack, hold for combo"), key("Right click", "Bow"), key("Space", "Dodge roll"), key("Q", "Potion"), key("E", "Take loot"));

function titleScreen(message = ""): HTMLElement {
  const h = el("h1", "", "", el("span", "p", "PATCH"), el("span", "", "NOTES"));
  const s = el("section", "screen title", "", h, el("p", "", "Die. Write one new rule. Play the game you just changed."), keys(), start(save.last ? `Enter ${save.label}` : "Enter the dungeon", () => show(null)));
  if (message) s.append(el("p", /^(Loaded|Fresh)/.test(message) ? "good" : "error", message));
  if (ai !== "on") s.append(el("p", "nudge", "You can play right now. To write your own rules, connect an AI first."));
  s.append(menu(() => titleScreen()));
  if (save.last && ai === "on") {
    const mine = save.versions.length;
    const all = el("details", "diff mine", "", el("summary", "", `${mine} ${mine > 1 ? "patches" : "patch"} so far`));
    all.append(patchList(save.versions, async () => {
      await save.pop(save.mine.length);
      await loadCurrent();
      boot(good);
      show(titleScreen());
    }));
    s.append(all);
  }
  const file = el("input");
  file.type = "file";
  file.accept = ".json,application/json";
  file.hidden = true;
  file.onchange = async () => {
    const f = file.files?.[0];
    if (!f) return;
    const before = save.file();
    let why = save.read(await f.text());
    if (!why) {
      const label = save.label;
      await loadCurrent();
      if (save.label !== label) (why = "That save doesn't work with this version of the game, so I've left yours alone."), save.read(before), await loadCurrent();
    }
    await save.store();
    boot(good);
    show(titleScreen(why || `Loaded ${save.label}.`));
  };
  if (ai === "on") s.append(el("div", "row links", "", ...(save.last ? [button("Save to a file", download, "link")] : []), button("Load a save", () => file.click(), "link"), file));
  return s;
}
function download() {
  const a = el("a");
  a.href = URL.createObjectURL(new Blob([save.file()], { type: "application/json" }));
  a.download = `patch-notes-${save.label}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
/** Opens AI settings, then picks up wherever things were. */
function openAi(back: () => HTMLElement) {
  show(aiSettings(base, async () => {
    const before = ai;
    await connect();
    if (ai === "on" && before !== "on") {
      const note = el("p", "dim", "Setting up");
      show(el("section", "screen title", "", el("h2", "", "One moment."), note));
      await upgrade(note);
      await loadCurrent();
      if (!run.resume || save.last) boot(good);
    }
    show(back());
  }));
}
/** Opens AI settings. On a prepaid link it also says how much is left, once the server has answered. */
const aiLink = (back: () => HTMLElement) => {
  const b = button(ai === "on" ? `AI: ${brain.name}` : "Set up your AI", () => openAi(back), "link");
  if (ai === "on" && brain.now.kind === "house") void status().then((s) => s?.left !== undefined && (b.textContent = `AI: $${s.left.toFixed(2)} left`));
  return b;
};
const menu = (back: () => HTMLElement) =>
  el("div", "row links", "", calm.button(), aiLink(back), button("Play with friends", () => show(friendsScreen()), "link"),
    ...(save.used ? [button("Start over", () => show(startOverScreen(back)), "link")] : []), ...(save.shelf ? [button(save.used ? "Switch to my other save" : "Bring back my old save", () => void swapSaves(), "link")] : []));

/** Drops the run in progress, and anything still being written for it. */
function forgetRun() {
  reply = null;
  run.item?.stop.abort();
  run.item = run.retry = run.resume = null;
  run.stats = {};
  run.room = 1;
}
function startOverScreen(back: () => HTMLElement): HTMLElement {
  const n = save.versions.length;
  const error = el("p", "error");
  const go = button("Start over", async () => {
    go.disabled = true;
    try {
      await save.startOver();
    } catch {
      go.disabled = false;
      error.textContent = "I couldn't put your save away safely, so nothing has changed. Save it to a file first, then try again.";
      return;
    }
    forgetRun();
    await loadCurrent();
    boot(good);
    show(titleScreen("Fresh start. Your old save is put away."));
  });
  return el("section", "screen", "", el("h2", "", "Start over?"),
    el("p", "", `You'll go back to the original game${n ? `, without your ${n === 1 ? "patch" : `${n} patches`}` : ""}. The run you're in ends${save.wins ? ", and The Maintainer forgets you ever beat him" : ""}.`),
    el("p", "", save.shelf ? "This save is kept, so you can switch back. It takes the place of the other one you put away." : "This save is kept, so you can bring it back from the menu whenever you like."),
    error, el("div", "row", "", go, button("Never mind", () => show(back()), "quiet")));
}
async function swapSaves() {
  const note = el("p", "dim", "Getting your save");
  show(el("section", "screen title", "", el("h2", "", "One moment."), note));
  let why = "";
  try {
    why = await save.swap();
  } catch {
    why = "I couldn't switch saves. Try again.";
  }
  if (!why) {
    forgetRun();
    await upgrade(note);
    await loadCurrent();
    boot(good);
  }
  show(titleScreen(why || `Loaded ${save.label}.`));
}

function pauseScreen(): HTMLElement {
  return el("section", "screen", "", el("h2", "", "Paused"), keys(), el("p", "", "Press M to mute."), el("div", "row", "", start("Keep going", () => show(null)), button("Give up this run", () => void afterDeath(), "quiet")), menu(() => pauseScreen()));
}
function deathScreen() {
  const s = run.stats;
  const stat = (n: number, what: string) => el("div", "", "", el("strong", "", String(Math.round(n || 0))), el("span", "", what));
  const d = el("section", "screen", "", el("h2", "", "You died."), el("div", "stats", "", stat(run.room, "room"), stat(s.kills ?? 0, "defeated"), stat(s.gold ?? 0, "gold")), start("Go again", again));
  if (ai !== "on") d.append(el("p", "nudge", "This is where you'd write a new rule. Connect an AI and every death changes the game."), button("Set up your AI", () => openAi(() => deathScreen()), "quiet"));
  return d;
}
function brokenScreen() {
  return el("section", "screen", "", el("h2", "", "The dungeon won't open."),
    el("p", "", "It failed several times in a row. This can happen if your browser has 3D graphics turned off. Reloading the page is the best first step."),
    button("Reload", () => location.reload()));
}

/**
 * The game underneath has changed since these patches were made. Each one is sewn onto the new version in order,
 * asking the AI only where it no longer fits. Nothing is replaced until the whole stack works.
 * After a small update the AI is a last resort: patches that can't be re-sewn for free are carried over as they are.
 */
async function upgrade(say: HTMLElement) {
  if (!save.last || save.last.base === base || ai !== "on") return;
  if (save.last.era === era && (await carryOver(say))) return;
  await save.backup();
  const old = [...save.versions];
  const done: SavedVersion[] = [];
  const lost: string[] = [];
  const signal = new AbortController().signal;
  let changes: Record<string, string> = {};
  let power = 0;
  for (const [i, v] of old.entries()) {
    say.textContent = `The game got bigger. Moving your patches over: ${i + 1} of ${old.length}, ${v.title}`;
    const order: Order = {
      kind: v.author === "boss" ? "boss" : v.line ? "item" : "player", rule: v.rule, title: v.title, cost: v.cost, files: [...new Set(v.diff.map((d) => d.file))].slice(0, 8), answers: [], versions: done, changes,
      ...(v.line ? { item: { id: v.line.id, name: "this weapon", weapon: "any" } } : {}), replay: { note: v.note, tests: "", diff: v.diff },
    };
    try {
      let b: Built;
      if (i === old.length - 1) {
        say.textContent = "Checking it all still plays well";
        const stage = backstage();
        try {
          ({ built: b, power } = await forge(order, { stage, marks: [], progress() {}, testing() {} }, signal));
        } finally {
          stage.remove();
        }
      } else b = await patch(order, 2, () => {}, signal);
      changes = b.changes;
      done.push({ ...v, label: `v${save.major}.${done.length + 1}`, changes, diff: b.diff, base, era, cost: b.cost || v.cost });
    } catch (e) {
      console.warn("[upgrade]", v.title, e);
      // A service problem is no reason to drop anyone's patch. Try the whole move again next time.
      if (e instanceof Problem && e.message) {
        ai = "off"; // Nothing new can go on top until the old ones have moved.
        return void toast("Your patches are waiting", `${e.message} Reload to try moving them again.`);
      }
      lost.push(v.title);
    }
  }
  const last = done.at(-1);
  if (last) last.power = power || Math.min(8, done.length * 0.6);
  save.versions = done;
  await save.store();
  toast("Your patches made it", lost.length ? `All but ${lost.join(" and ")}, which wouldn't fit the new version.` : "Every one of them works in the bigger game.");
}

/** Moves every patch to a slightly newer game without the AI. Returns false if that can't be done. */
async function carryOver(say: HTMLElement): Promise<boolean> {
  say.textContent = "The game has been updated. Fitting your patches to it";
  try {
    let done: SavedVersion[] = [];
    for (const v of save.versions) {
      const { changes } = await move(v.base ?? "", v.changes);
      if (!changes) break;
      done.push({ ...v, changes, base, era });
    }
    if (done.length < save.versions.length) {
      // The update touched the same lines as a patch. The files as they were may still work, just without the update in them.
      for (const v of save.versions) await build(v.changes, true);
      done = save.versions.map((v) => ({ ...v, base, era }));
    }
    await save.backup();
    save.versions = done;
    await save.store();
    return true;
  } catch (e) {
    console.warn("[upgrade] needs the AI after all", e);
    return false;
  }
}

function toast(title: string, text: string) {
  party.all({ k: "news", title, text });
  ui.querySelector(".toast")?.remove();
  const t = el("aside", "slab toast", "", el("strong", "", title), el("p", "", text));
  t.setAttribute("role", "status");
  ui.append(t);
  setTimeout(() => t.remove(), 6000);
}
function hotfix(cause: DeathCause, pulled = "") {
  audio.play("hotfix");
  ui.querySelector(".hotfix")?.remove();
  const card = el("aside", "slab hotfix", "", el("strong", "", "Emergency hotfix"), el("p", "", HOTFIX[cause]), ...(pulled ? [el("p", "", `Your patch “${pulled}” has been taken off.`)] : []), el("small", "", `The Maintainer. Restored ${good.label}.`));
  card.setAttribute("role", "status");
  ui.append(card);
  setTimeout(() => card.classList.add("out"), 5200);
  setTimeout(() => card.remove(), 5600);
}

// ---- wiring ----

ui.append(hud.root);
calm.watch((on) => (audio.gentle(on), box?.send({ type: "gentle", on })));
input.onPause = () => {
  if (playing) show(pauseScreen());
  else if (screen?.querySelector("h2")?.textContent === "Paused") show(null);
};
input.onKey = (c) => {
  if (c === "KeyM") audio.toggle();
};
addEventListener("resize", () => box?.send({ type: "resize", width: innerWidth, height: innerHeight, dpr: devicePixelRatio }));
document.addEventListener("visibilitychange", () => {
  box?.forgive();
  if (document.hidden && playing && !dev && !party.friends.length) show(pauseScreen());
});
(function pump() {
  requestAnimationFrame(pump);
  if (playing) box?.send({ type: "input", slot: 0, ...input.read() });
})();

async function connect() {
  const s = await status();
  if (!s) ai = "off";
  else if (brain.now.kind !== "house") ai = s.base === base || !base ? "on" : "off";
  else ai = s.ai && s.unlocked ? "on" : "locked";
}

// The hosted server can take a few seconds to wake up, so there's something to look at from the start.
const loading = el("p", "dim", "Opening the dungeon");
show(el("section", "screen title", "", el("h1", "", "", el("span", "p", "PATCH"), el("span", "", "NOTES")), loading));
const [loaded] = await Promise.all([
  fetch("/game.json").then((r) => r.json() as Promise<{ code?: string; error?: string; base?: string; era?: number }>).catch((e: unknown): { code?: string; error?: string; base?: string; era?: number } => ({ code: "", error: String(e) })),
  ((save.pretend = dev && query.has("nosave")) ? Promise.resolve() : save.load()).then(() => save.last && (loading.textContent = `Unfolding ${save.label}`)),
]);
if (loaded.code) {
  original = loaded.code;
  base = loaded.base ?? "";
  era = loaded.era ?? 0;
  await connect();
  await upgrade(loading);
  await loadCurrent();
  if (!dev || !query.has("play")) show(titleScreen());
  else show(null);
  boot(good);
} else {
  console.error("error" in loaded ? loaded.error : "");
  show(brokenScreen());
}

if (dev) {
  const attack = async (name: string) => {
    const { attacks } = await import("../tests/attacks.ts");
    const a = attacks[name]!;
    const n = log.length;
    reports.length = 0;
    restores = 0;
    boot({ label: "test", code: a.make(original) });
    let worst = 0;
    let last = performance.now();
    const end = last + a.wait;
    await new Promise<void>((done) =>
      (function f() {
        const now = performance.now();
        worst = Math.max(worst, now - last);
        last = now;
        if (now < end) requestAnimationFrame(f);
        else done();
      })(),
    );
    const d = log[n];
    return {
      name, pass: (d?.cause ?? null) === a.expect, killedFor: d?.cause ?? null, afterMs: d?.afterMs ?? null, detail: d?.detail.slice(0, 80),
      report: reports.find((r) => r.startsWith("REPORT")), hostWorstFrameMs: Math.round(worst), tick: beat?.tick, entities: beat?.entities,
      sandboxes: document.querySelectorAll("iframe").length, pwned: (window as { pwned?: unknown }).pwned ?? null,
    };
  };
  const trial = async (code = original) => {
    const stage = backstage();
    stage.classList.add("seen");
    try {
      return await (await import("./trial.ts")).trial(stage, code, [], () => {}, new AbortController().signal);
    } finally {
      stage.remove();
    }
  };
  Object.assign(window, {
    pn: {
      log, reports, timings, save, run, attack, trial, input, happened, beat: () => beat, reply: () => reply, ai: () => ai, source: () => good.code,
      line: async (text: string, kind = "cleaver") => {
        const stage = backstage();
        const seen: string[] = [];
        const warn = console.warn;
        console.warn = (...x: unknown[]) => (seen.push(x.map((y) => (typeof y === "string" ? y : JSON.stringify(y))).join(" ")), warn(...x));
        try {
          const order: Order = { kind: "item", rule: text, title: "Force Push", cost: "", files: [], answers: [], versions: [...save.versions], changes: save.changes, item: { id: "L77", name: "Force Push", weapon: kind } };
          const { built } = await forge(order, { stage, marks: [], progress: (p) => p.stage && seen.push(`${p.stage} ${p.why ?? ""}`), testing() {} }, new AbortController().signal);
          return { ok: true, left: built.repairsLeft, title: built.title, note: built.note, cost: built.cost, seen, tests: built.tests, diff: built.diff, code: built.code };
        } catch (e) {
          return { ok: false, seen, error: String(e), details: (e as { details?: string[] }).details };
        } finally {
          stage.remove();
          console.warn = warn;
        }
      },
      carry: (state: object) => ((run.resume = JSON.stringify(state)), boot(good, true)), reboot: () => boot(good),
      die: () => ((run.stats = { kills: 3, gold: 12, seconds: 90, rolls: 40, swings: 90, taken: 80 }), afterDeath()),
      sabotage: (code: string) => boot({ label: save.label, code: `${good.code};${code}` }, true),
    },
  });
}
