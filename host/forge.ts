// Makes a version and doesn't let go until it passes its tests or runs out of repairs.
import type { PatchMark, TestKind } from "../protocol/messages.ts";
import { patch, Problem, type Built, type Fix, type Order, type Progress } from "./server.ts";
import { measure } from "./power.ts";
import { trial } from "./trial.ts";

export interface Forging {
  /** Where the test runs are shown. */
  stage: HTMLElement;
  marks: PatchMark[];
  repairs?: number;
  progress(p: Progress): void;
  testing(kind: TestKind, done: number): void;
}

export async function forge(order: Order, f: Forging, signal: AbortSignal, start?: Built): Promise<{ built: Built; notes: string[]; power: number }> {
  let built = start ?? (await patch(order, f.repairs ?? 2, (p) => f.progress(p), signal));
  for (;;) {
    const reports = await trial(f.stage, built.testCode, f.marks, (k, d) => f.testing(k, d), signal);
    const problems = reports.flatMap((r) => r.problems);
    if (!problems.length) return { built, notes: reports.flatMap((r) => (r.kind === "rules" ? [] : r.notes)), power: measure(reports) };
    console.warn("[patch] tests found", problems);
    if (built.repairsLeft < 1) throw new Problem("", problems);
    const fix: Fix = { note: built.note, tests: built.tests, problems, diff: built.diff };
    const { replay: _done, ...again } = order;
    built = await patch({ ...again, title: built.title, cost: built.cost, changes: built.changes, first: { changes: order.changes, title: order.title, cost: order.cost } }, built.repairsLeft, (p) => f.progress(p), signal, fix);
  }
}

/** A stage nobody sees, for testing things in the background while the player plays. */
export function backstage(): HTMLElement {
  const d = document.createElement("div");
  d.className = "stage backstage";
  document.body.append(d);
  return d;
}
