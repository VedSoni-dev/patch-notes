// Turns test runs into one number: how overpowered is this build? The dungeon pushes back by that much.
import type { TestReport } from "../protocol/messages.ts";

/** What the unpatched game scores in the same tests, averaged over several runs. Update these when the game's balance changes. */
export const BASE = { clear: 35, boss: 88, healed: 22 };

export function measure(reports: TestReport[]): number {
  const of = (k: TestReport["kind"]) => reports.find((r) => r.kind === k);
  const clear = of("clear");
  const boss = of("boss");
  const play = of("play");
  if (!clear || !boss || !play) return 0;
  // Killing twice as fast is worth 2.4. Healing a whole extra health bar every minute is worth 2.
  const speed = Math.log2(BASE.boss / Math.max(8, boss.seconds)) * 1.5 + Math.log2(BASE.clear / Math.max(8, clear.seconds)) * 0.9;
  const perMinute = (r: TestReport) => (r.healed / Math.max(10, r.seconds)) * 60;
  const sustain = Math.max(0, (perMinute(play) + perMinute(boss)) / 2 - BASE.healed) / 100;
  return Math.round(Math.min(8, Math.max(0, speed + Math.min(3, sustain * 2))) * 10) / 10;
}
