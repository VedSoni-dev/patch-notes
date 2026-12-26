// The heads-up display. Plain DOM, and only ever textContent, because its values come from the sandbox.
import type { HudState, ItemCard } from "../protocol/messages.ts";

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "", ...kids: Node[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  e.append(...kids);
  return e;
}
const RARITY = ["common", "rare", "legendary"];
const set = (e: HTMLElement, t: string) => {
  if (e.textContent !== t) e.textContent = t;
};

const FLOORS = ["Keep", "Crypt", "Works"];
export const placeName = (depth: number) => (depth >= 10 ? "The Maintainer" : `${FLOORS[Math.min(2, Math.floor((depth - 1) / 3))]} ${depth % 3 === 0 ? "boss" : depth % 3}`);

export class Hud {
  readonly root = el("div", "hud");
  private hpFill = el("i");
  private hpGhost = el("b");
  private hpText = el("span");
  private potion = el("div", "slot potion");
  private potionFill = el("i");
  private bow = el("div", "slot bow");
  private arrows = el("strong");
  private pips = el("div", "pips");
  private gold = el("strong");
  private wave = el("strong");
  private left = el("span");
  private depth = el("strong");
  /** The version being played, set by the page. */
  readonly version = el("span", "version");
  private weapon = el("div", "weapon");
  private prompt = el("div", "slab prompt");
  private buffs = el("div", "buffs");
  private hint = el("div", "hint");
  private boss = el("div", "bossbar");
  private bossName = el("strong");
  private bossFill = el("i");
  private bossGhost = el("b");
  private threat = el("div", "threat");
  private threatNow = -1;
  private speech = el("div", "speech");
  private bossSeen = 1;
  weaponName = "";
  private ghost = 1;
  private last = "";

  constructor() {
    this.potion.append(this.potionFill, el("div", "icon flask"), el("kbd", "", "Q"));
    this.bow.append(el("div", "icon bolt"), this.arrows, el("kbd", "", "Right click"));
    const bar = el("div", "hp", "", this.hpGhost, this.hpFill, this.hpText);
    this.root.append(
      el("div", "top left", "", el("div", "", "", this.depth), this.version, this.threat, this.buffs),
      el("div", "top mid", "", this.wave, this.left, this.hint),
      el("div", "top right", "", el("div", "gold", "", el("i"), this.gold)),
      el("div", "dock", "", this.potion, el("div", "center", "", bar, this.pips), this.bow),
      this.weapon,
      this.prompt,
    );
    this.boss.append(this.bossName, el("div", "bar", "", this.bossGhost, this.bossFill));
    this.boss.hidden = this.speech.hidden = true;
    this.root.append(this.boss, this.speech);
    this.root.hidden = true;
  }

  private item(c: ItemCard, into: HTMLElement, extra?: Node) {
    into.dataset.rarity = RARITY[c.rarity] ?? "common";
    into.replaceChildren(el("strong", "", c.name), ...c.lines.map((l) => el("span", "", l)), ...(extra ? [extra] : []));
  }

  update(h: HudState) {
    this.root.hidden = false;
    const f = Math.max(0, h.hp / h.maxHp);
    this.ghost = f > this.ghost ? f : this.ghost + (f - this.ghost) * 0.08;
    this.hpFill.style.transform = `scaleX(${f})`;
    this.hpGhost.style.transform = `scaleX(${this.ghost})`;
    set(this.hpText, `${Math.ceil(h.hp)} / ${Math.round(h.maxHp)}`);
    this.root.classList.toggle("low", f < 0.3 && f > 0);
    this.potionFill.style.transform = `scaleY(${h.potion})`;
    this.potion.classList.toggle("ready", h.potion >= 1);
    set(this.arrows, String(Math.round(h.arrows)));
    this.bow.classList.toggle("ready", h.arrows > 0);
    if (this.pips.childElementCount !== h.rollMax) this.pips.replaceChildren(...Array.from({ length: h.rollMax }, () => el("div", "", "", el("i"))));
    [...this.pips.children].forEach((p, i) => ((p.firstElementChild as HTMLElement).style.transform = `scaleX(${Math.min(1, Math.max(0, h.roll - i))})`));
    set(this.gold, String(Math.round(h.gold)));
    set(this.depth, placeName(h.depth));
    const t = Math.round(h.threat);
    if (t !== this.threatNow) {
      if (this.threatNow >= 0 && t > this.threatNow) this.threat.classList.add("up"), setTimeout(() => this.threat.classList.remove("up"), 1200);
      this.threatNow = t;
      this.threat.hidden = t < 1;
      this.threat.replaceChildren(new Text("Threat "), ...Array.from({ length: Math.min(t, 12) }, () => el("i")));
    }
    this.weaponName = h.weapon.name;
    this.boss.hidden = !h.boss;
    this.root.classList.toggle("fighting-boss", !!h.boss);
    if (h.boss) {
      const b = Math.max(0, h.boss.hp / h.boss.maxHp);
      this.bossSeen = b > this.bossSeen ? b : this.bossSeen + (b - this.bossSeen) * 0.06;
      this.bossFill.style.transform = `scaleX(${b})`;
      this.bossGhost.style.transform = `scaleX(${this.bossSeen})`;
      set(this.bossName, h.boss.name);
    } else this.bossSeen = 1;
    this.speech.hidden = !h.speech;
    if (h.speech) set(this.speech, h.speech);
    set(this.wave, h.wave ? `Wave ${h.wave} of ${h.waves}` : "Get ready");
    set(this.left, h.hint ? "" : h.left ? `${h.left} left` : "");
    set(this.hint, h.hint);
    const key = JSON.stringify([h.weapon, h.armor, h.prompt, h.buffs]);
    if (key === this.last) return;
    this.last = key;
    this.item(h.weapon, this.weapon);
    this.prompt.hidden = !h.prompt;
    if (h.prompt) {
      const v = el("em", h.prompt.verdict.startsWith("Stronger") ? "good" : h.prompt.verdict.startsWith("Weaker") ? "bad" : "", h.prompt.verdict);
      this.item(h.prompt, this.prompt, el("footer", "", "", v, el("span", "take", "", el("kbd", "", "E"), new Text("Take it"))));
    }
    this.buffs.replaceChildren(...h.buffs.map((b) => el("div", "", `${b.label} ${b.value}`)));
  }
}
