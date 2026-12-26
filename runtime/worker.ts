// Fixed code that runs inside the sandboxed worker around the editable game.
// It owns the loop, the message port and error reporting. The in-game AI cannot edit it.
import { ACTIONS, MAX_PLAYERS, type Action, type BootOptions, type GameMessage, type HostMessage, type InputState } from "../protocol/messages.ts";
import { gentle } from "../game/core/gentle.ts";
import { createGame } from "../game/main.ts";
import type { Game } from "./api.ts";
import { Bot } from "./bot.ts";
import { createPreview } from "./preview.ts";
import { runTests } from "./tester.ts";

const scope = self as unknown as { onmessage: ((e: MessageEvent) => void) | null };

scope.onmessage = (e: MessageEvent) => {
  const { boot, canvas, port } = e.data as { boot: BootOptions; canvas: OffscreenCanvas; port: MessagePort };
  scope.onmessage = null;
  gentle.on = boot.gentle === true;
  start(boot, canvas, port);
};

function start(boot: BootOptions, canvas: OffscreenCanvas, port: MessagePort) {
  const send = (m: GameMessage) => port.postMessage(m);
  const fail = (err: unknown) => send({ type: "error", message: String((err as Error)?.stack ?? err) });
  const blank = (): InputState => ({ moveX: 0, moveY: 0, aimX: 0, aimY: 0, down: [], pressed: [] });
  /** Controls for each player. The host is first. */
  const inputs: InputState[] = [blank()];
  let paused = false;
  let tick = 0;
  let fps = 60;
  let cpuMs = 0;
  let last = 0;
  let hudAt = 0;
  let hudTurn = 0;
  let drawAt = 0;
  let game: Game;

  if (boot.mode === "test") {
    send({ type: "ready" });
    const beat = () => send({ type: "heartbeat", tick, fps, entities: 0, cpuMs });
    setInterval(beat, 250);
    runTests(boot, canvas, (done, report) => {
      tick++;
      send({ type: "test", done, report });
    });
    return;
  }

  try {
    game = (boot.mode === "preview" ? createPreview : createGame)({
      canvas,
      ...boot,
      sound: (sound, o) => send({ type: "audio", sound, gain: o?.gain ?? 1, pitch: o?.pitch ?? 1, pan: o?.pan ?? 0 }),
      save: (data) => send({ type: "state", data }),
      run: (event, stats) => send({ type: "run", event, stats: stats ?? {} }),
    });
  } catch (err) {
    fail(err);
    return;
  }

  const bot = boot.flags.bot ? new Bot() : null;

  port.onmessage = (ev: MessageEvent) => {
    const m = ev.data as HostMessage;
    if (m.type === "input") {
      const input = inputs[m.slot];
      if (!input) return;
      input.moveX = m.moveX;
      input.moveY = m.moveY;
      input.aimX = m.aimX;
      input.aimY = m.aimY;
      input.down = m.down.filter((a) => ACTIONS.includes(a));
      for (const a of m.pressed) if (ACTIONS.includes(a) && !input.pressed.includes(a)) input.pressed.push(a as Action);
    } else if (m.type === "party") {
      const n = Math.max(1, Math.min(MAX_PLAYERS, m.size));
      while (inputs.length < n) inputs.push(blank());
      inputs.length = n;
    } else if (m.type === "resize") game.resize(m.width, m.height, m.dpr);
    else if (m.type === "gentle") gentle.on = m.on === true;
    else if (m.type === "pause") paused = true;
    else if (m.type === "resume") {
      paused = false;
      last = 0;
    }
  };

  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const real = last ? (now - last) / 1000 : 1 / 60;
    last = now;
    if (real > 0) fps += (1 / real - fps) * 0.05;
    const t0 = performance.now();
    try {
      if (!paused) {
        // Long frames are split so fast things never tunnel through walls.
        const dt = Math.min(real, 0.1);
        const steps = Math.max(1, Math.ceil(dt / (1 / 50)));
        for (let i = 0; i < steps; i++) {
          game.step(dt / steps, bot ? bot.think(dt / steps, game.observe()) : inputs[0]!, inputs.slice(1));
          for (const i of inputs) i.pressed.length = 0;
        }
        tick++;
      }
      // A paused game only needs the odd redraw, in case the window changed size.
      if (paused && now - drawAt < 400) return;
      drawAt = now;
      game.draw(Math.min(real, 0.1));
      if (now - hudAt > 40) {
        hudAt = now;
        for (let slot = 0; slot < inputs.length; slot++) if (slot === 0 || hudTurn % 3 === 0) send({ type: "hud", slot, hud: game.hud(slot) });
        hudTurn++;
      }
    } catch (err) {
      fail(err);
    }
    cpuMs += (performance.now() - t0 - cpuMs) * 0.05;
  };
  requestAnimationFrame(frame);
  setInterval(() => send({ type: "heartbeat", tick, fps, entities: game.entities(), cpuMs }), 250);
  send({ type: "ready" });
}
