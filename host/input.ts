// Keyboard and mouse to named actions.
import type { Action, InputState } from "../protocol/messages.ts";

const KEYS: Record<string, Action> = { Space: "roll", KeyQ: "potion", KeyE: "use", KeyJ: "attack", KeyK: "shoot" };
const MOVE: Record<string, [number, number]> = {
  KeyW: [0, 1], KeyS: [0, -1], KeyA: [-1, 0], KeyD: [1, 0],
  ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
};

export class Input {
  enabled = false;
  private held = new Set<string>();
  private down = new Set<Action>();
  private pressed = new Set<Action>();
  private aimX = 0;
  private aimY = 0;
  onPause: () => void = () => {};
  onKey: (code: string) => void = () => {};

  constructor(area: HTMLElement) {
    addEventListener("keydown", (e) => {
      // Typing a rule is not playing.
      if (e.repeat || (e.target instanceof HTMLElement && e.target.matches("input, textarea"))) return;
      if (e.code === "Escape") return this.onPause();
      this.onKey(e.code);
      if (!this.enabled) return;
      if (MOVE[e.code]) this.held.add(e.code);
      const a = KEYS[e.code];
      if (a) this.press(a);
      if (a || MOVE[e.code]) e.preventDefault();
    });
    addEventListener("keyup", (e) => {
      this.held.delete(e.code);
      const a = KEYS[e.code];
      if (a) this.down.delete(a);
    });
    addEventListener("pointermove", (e) => {
      this.aimX = (e.clientX / innerWidth) * 2 - 1;
      this.aimY = 1 - (e.clientY / innerHeight) * 2;
    });
    area.addEventListener("pointerdown", (e) => {
      if (!this.enabled) return;
      this.press(e.button === 2 ? "shoot" : "attack");
    });
    addEventListener("pointerup", (e) => this.down.delete(e.button === 2 ? "shoot" : "attack"));
    addEventListener("contextmenu", (e) => e.preventDefault());
    addEventListener("blur", () => this.release());
  }
  private press(a: Action) {
    this.down.add(a);
    this.pressed.add(a);
  }
  release() {
    this.held.clear();
    this.down.clear();
    this.pressed.clear();
  }
  read(): InputState {
    let x = 0;
    let y = 0;
    for (const k of this.held) (x += MOVE[k]![0]), (y += MOVE[k]![1]);
    x = Math.sign(x);
    y = Math.sign(y);
    const l = Math.hypot(x, y) || 1;
    const out: InputState = { moveX: x / l, moveY: y / l, aimX: this.aimX, aimY: this.aimY, down: [...this.down], pressed: [...this.pressed] };
    this.pressed.clear();
    return out;
  }
}
