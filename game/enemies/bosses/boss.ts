// What floor bosses share: size, health that keeps up with your weapon, an entrance, and a temper.
import type { World } from "../../core/world.ts";
import { dps, STARTER } from "../../player/weapons.ts";
import type { Hit } from "../enemy.ts";
import { Scripted, type Script } from "../scripted.ts";

/** Better weapons still win faster, but not so fast that nobody gets to finish a sentence. */
export const gear = (w: World) => Math.max(1, dps(w.hero.weapon) / dps(STARTER)) ** 0.75;

export abstract class Boss extends Scripted {
  override boss = true;
  abstract readonly title: string;
  protected abstract readonly hello: string;
  protected abstract readonly moves: Record<string, () => Script>;
  private lastMove = "";
  private fresh = true;
  private angry = 0;

  protected toughen(base: number) {
    this.mass = 300;
    this.worth = 30;
    this.hp = this.maxHp = Math.round(base * (1 + (this.w.depth - 3) * 0.1) * (1 + this.w.threat * 0.18) * gear(this.w) * (1 + (this.w.heroes.length - 1) * 0.6));
  }
  /** 0, 1 or 2, as health runs out. */
  protected get heat() {
    const f = this.hp / this.maxHp;
    return f > 0.66 ? 0 : f > 0.33 ? 1 : 2;
  }
  override makeElite() {}
  protected breather() {
    return (1.15 - this.heat * 0.3 + Math.random() * 0.3) * (1 - Math.min(0.6, this.w.threat * 0.06));
  }
  protected choose(): [string, Script] {
    if (this.fresh) {
      this.fresh = false;
      return ["arrive", this.arrive()];
    }
    // Each time it loses a third of its health it does its biggest move straight away.
    const names = Object.keys(this.moves);
    let name = names[0]!;
    if (this.heat > this.angry) this.angry = this.heat, (name = names.at(-1)!);
    else do name = names[Math.floor(Math.random() * names.length)]!;
    while (name === this.lastMove && names.length > 1);
    this.lastMove = name;
    return [name, this.moves[name]!()];
  }
  private *arrive(): Script {
    this.w.say(this.hello, 3.4);
    this.w.stage.shake(0.5);
    this.w.sound("bossup", this.x, 0.8);
    this.w.arcs.ring(this.x, this.z, 5, 0xff6b52, 0.7, 1.6);
    yield 1.6;
  }
  protected override die(hit: Hit) {
    const { w } = this;
    super.die({ ...hit, knock: 12 });
    w.bullets.clear();
    w.hitstop(0.35);
    w.stage.shake(1);
    w.stage.zoom(1);
    w.sound("bossdown", this.x);
    for (let k = 0; k < 3; k++) w.arcs.ring(this.x, this.z, 4 + k * 2.5, k % 2 ? 0xff6b52 : 0xffc52e, 0.6 + k * 0.25, 2);
    w.parts.burst(this.x, 1.5, this.z, { color: [0xff6b52, 0xffc52e, 0xeee4d2], count: 110, speed: 7, up: 10, size: 0.22, life: 2.2, glow: 0.8, spread: 2 });
  }
}
