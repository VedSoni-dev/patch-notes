// Plays a new version at high speed before anyone sees it, and writes down everything wrong with it.
import { TEST_KINDS, type BootOptions, type InputState, type TestReport } from "../protocol/messages.ts";
import type { World } from "../game/core/world.ts";
import type { Enemy } from "../game/enemies/enemy.ts";
import { createGame } from "../game/main.ts";
import { BOSS_ROOM, type Kind } from "../game/rules/roster.ts";
import type { Hero } from "../game/player/hero.ts";
import type { Game } from "./api.ts";
import { Bot } from "./bot.ts";
import { tests } from "./patch-tests.ts";
import { clearStage, spawnPuppet } from "./preview.ts";

export interface TestKit {
  w: World;
  hero: Hero;
  spawn(kind: Kind, dx: number, dz: number): Enemy;
  step(seconds: number, input?: Partial<InputState>): void;
  aim(x: number, z: number): { aimX: number; aimY: number };
  check(condition: boolean, message: string): void;
}
export interface PatchTest { name: string; run(t: TestKit): void }

const DT = 1 / 60;
const LIMIT = { entities: 5000, frameMs: 5, play: 60, clear: 200, boss: 280, quickDeath: 6 };
const say = (e: unknown) => String((e as Error)?.stack ?? e).split("\n").slice(0, 7).join("\n").replace(/blob:[^\s)]+/g, "game");

export function runTests(boot: BootOptions, canvas: OffscreenCanvas, send: (done: number, report: TestReport | null) => void) {
  const kind = TEST_KINDS[boot.pick] ?? "rules";
  const r: TestReport = { kind, problems: [], notes: [], seconds: 0, maxEntities: 0, frameMs: 0, left: 0, taken: 0, healed: 0 };
  let died = 0;
  let cleared = 0;
  let game: Game | undefined;
  const finish = () => {
    if (game) (r.taken = game.world.stats.taken), (r.healed = game.world.stats.healed);
    send(1, r);
  };
  try {
    game = createGame({
      canvas, ...boot,
      flags: { ...boot.flags, bot: false, stress: 0, room: kind === "boss" ? BOSS_ROOM : 1, calm: kind === "rules", god: kind === "clear" || kind === "boss" },
      resume: null, threat: 0, save: () => {},
      sound: () => {},
      run: (e) => {
        if (e === "died" && !died) died = r.seconds;
        if ((kind === "boss" ? e === "won" : e === "roomCleared") && !cleared) cleared = r.seconds;
      },
    });
  } catch (e) {
    r.problems.push(`The game crashed while starting:\n${say(e)}`);
    return finish();
  }
  const live = game;
  const w = live.world;
  w.stage.fade = w.stage.fadeTarget = 0;

  let busy = 0;
  let frames = 0;
  const draws: number[] = [];
  const tick = (input: InputState, draw: boolean) => {
    const t0 = performance.now();
    live.step(DT, input);
    if (draw) live.draw(DT * 13), live.hud();
    const ms = performance.now() - t0;
    // Drawing waits on the graphics card, which may be busy with other tabs. So judge the game's own thinking time.
    if (!draw) (busy += ms), frames++;
    else draws.push(ms);
    r.seconds += DT;
    r.maxEntities = Math.max(r.maxEntities, live.entities());
    if (r.maxEntities > LIMIT.entities) throw new Error(`Too many things at once: ${r.maxEntities}. Something is spawning without a limit.`);
    if (!Number.isFinite(w.hero.x + w.hero.z + w.hero.y + w.hero.hp)) throw new Error("The hero's position or health became NaN.");
  };

  if (kind === "rules") {
    const idle = (): InputState => ({ moveX: 0, moveY: 0, aimX: 0, aimY: 0, down: [], pressed: [] });
    // One test per sandbox. Sharing one would let a weapon, a ghost or a timer from the last test spoil the next.
    const test = tests[boot.test];
    if (!test) return finish();
    r.left = Math.max(0, tests.length - boot.test - 1);
    const go = () => {
      try {
        for (let k = 0; k < 40; k++) tick(idle(), false);
        w.stop = 0;
        clearStage(w);
        const kit: TestKit = {
          w, hero: w.hero,
          spawn: (k, dx, dz) => spawnPuppet(w, k, dx, dz),
          step(seconds, input) {
            const i = { ...idle(), ...input };
            i.pressed = [...i.pressed];
            for (let k = 0, m = Math.min(60, seconds) / DT; k < m; k++) {
              tick(i, k % 4 === 0);
              i.pressed.length = 0;
            }
          },
          aim(x, z) {
            live.draw(0.001);
            const p = w.stage.project(x, w.hero.y + 0.7, z);
            return { aimX: p.x, aimY: p.y };
          },
          check(ok, message) {
            if (!ok) throw new Error(`check failed: ${message}`);
          },
        };
        test.run(kit);
        r.notes.push(test.name);
      } catch (e) {
        r.problems.push(`Test "${test.name}" failed. ${say(e)}`);
      }
      // Long enough for the player to catch a glimpse of it.
      setTimeout(finish, 120);
    };
    return go();
  }

  // Bot runs. "play" is honest and lasts a minute. "clear" can't die, and has to finish the room.
  // "boss" can't die either, and has to beat the boss with the starting weapon.
  const bot = new Bot();
  const until = LIMIT[kind];
  const must = kind !== "play";
  let chunks = 0;
  let lastChunk = performance.now();
  const chunk = () => {
    // About twelve times normal speed: quick, but slow enough to watch.
    try {
      const now = performance.now();
      const batch = Math.min(70, Math.max(1, (now - lastChunk) / 16)) * (kind === "boss" ? 20 : 13);
      lastChunk = now;
      for (let k = 0; k < Math.min(90, batch); k++) {
        tick(bot.think(DT, live.observe()), k === 0); // One drawn frame per batch is enough to watch
        if (r.seconds >= until || (must && cleared) || (kind === "play" && died && r.seconds > died + 1)) {
          r.frameMs = busy / Math.max(1, frames);
          if (r.frameMs > LIMIT.frameMs) r.problems.push(`Too slow: a frame takes ${r.frameMs.toFixed(1)} ms to work out on average, before any drawing, and the limit is ${LIMIT.frameMs}.`);
          // Even the quicker half of frames being slow to draw means the patch is drawing too much.
          const usual = draws.sort((a, b) => a - b)[draws.length >> 2] ?? 0;
          if (usual > 14) r.problems.push(`Too slow to draw: ${usual.toFixed(1)} ms of script time a frame. Draw fewer boxes, or fewer particles.`);
          if (kind === "play" && died && died < LIMIT.quickDeath) r.problems.push(`A careful player dies ${died.toFixed(1)} seconds into the first room. That isn't winnable. Ease off.`);
          if (kind === "boss" && !cleared) r.problems.push(`A player who can't die couldn't beat the boss (${w.enemies[0]?.constructor.name ?? "gone"}, ${Math.round(w.enemies[0]?.hp ?? 0)} of ${w.enemies[0]?.maxHp ?? 0} health left) in ${LIMIT.boss} seconds with the starting weapon. The boss must stay beatable.`);
          if (kind === "clear" && !cleared) r.problems.push(`Even a player who can't die couldn't clear the first room in ${LIMIT.clear} seconds. ${w.enemies.length} enemies were left. Something makes enemies unkillable, unreachable or endless.`);
          r.notes.push(kind === "play" ? (died ? `Survived ${Math.round(died)} seconds` : "Survived the full minute") : `${kind === "boss" ? "Beat the boss" : "Cleared the room"} in ${Math.round(cleared)} seconds`);
          return finish();
        }
      }
    } catch (e) {
      r.problems.push(`Crashed ${r.seconds.toFixed(1)} seconds into a normal run:\n${say(e)}`);
      return finish();
    }
    // A few updates a second is plenty. The host drops messages that come too fast, and must never drop the report.
    if (++chunks % 6 === 0) send(Math.min(0.99, r.seconds / (kind === "play" ? until : kind === "boss" ? 120 : 60)), null);
    setTimeout(chunk, 14); // Not tied to the display, so it keeps going if the player looks at another tab.
  };
  chunk();
}
