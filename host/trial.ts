// Runs a new version through its tests in throwaway sandboxes, where the player can watch.
import { TEST_KINDS, type BootOptions, type PatchMark, type TestKind, type TestReport } from "../protocol/messages.ts";
import { calm } from "./calm.ts";
import { Sandbox, type DeathCause } from "./sandbox.ts";

export const options = (el: HTMLElement, mode: BootOptions["mode"], pick: number, patches: PatchMark[]): BootOptions => ({
  width: Math.max(80, el.clientWidth), height: Math.max(80, el.clientHeight), dpr: 1, mode, pick, test: 0, seed: 20261, patches, lines: [], resume: null, threat: 0, gentle: calm.on,
  flags: { stress: 0, god: false, bot: false, room: 1, calm: false },
});

const WHY: Record<DeathCause, string> = {
  frozen: "The game froze and stopped answering. Look for an endless loop, or something that keeps triggering itself.",
  "never started": "The game never started.",
  "kept crashing": "The game crashed while loading",
  "too many things": "The game made far too many things",
  "message flood": "The game sent far too many messages, probably sounds. Limit how often they play.",
};

function one(kind: TestKind, test: number, mount: HTMLElement, code: string, patches: PatchMark[], on: (done: number) => void, signal: AbortSignal): Promise<TestReport> {
  return new Promise((ok, no) => {
    const bad = (problem: string) => ({ kind, problems: [problem], notes: [], seconds: 0, maxEntities: 0, frameMs: 0, left: 0, taken: 0, healed: 0 });
    const end = (r: TestReport) => {
      clearTimeout(slow);
      signal.removeEventListener("abort", stop);
      box.kill();
      ok(r);
    };
    const stop = () => {
      clearTimeout(slow);
      box.kill();
      no(signal.reason);
    };
    const slow = window.setTimeout(() => end(bad("The test run took far too long. The game is very slow.")), 90_000);
    const box = new Sandbox(mount, code, { ...options(mount, "test", TEST_KINDS.indexOf(kind), patches), test }, {
      message(m) {
        if (m.type !== "test") return;
        if (m.report) end(m.report);
        else on(m.done);
      },
      dead: (cause, detail) => end(bad(`${WHY[cause]} ${detail}`.trim())),
    });
    signal.addEventListener("abort", stop);
  });
}

/** Stops at the first kind of test with a problem, so repairs start sooner. */
export async function trial(mount: HTMLElement, code: string, patches: PatchMark[], on: (kind: TestKind, done: number) => void, signal: AbortSignal): Promise<TestReport[]> {
  const out: TestReport[] = [];
  for (const kind of TEST_KINDS) {
    on(kind, 0);
    const r = await one(kind, 0, mount, code, patches, (d) => on(kind, d), signal);
    for (let n = 1, total = r.left + 1; n < total && n < 8; n++) {
      on(kind, n / total);
      const next = await one(kind, n, mount, code, patches, () => {}, signal);
      r.problems.push(...next.problems);
      r.notes.push(...next.notes);
    }
    out.push(r);
    if (r.problems.length) break;
  }
  return out;
}
