// Calm mode: no shaking or flashing, fewer bits flying about, softer colours and sound. Remembered in this browser.
// Starts on for anyone whose computer is set to reduce motion.
const KEY = "patch-calm";
let on = matchMedia("(prefers-reduced-motion: reduce)").matches;
try {
  const s = localStorage.getItem(KEY);
  if (s) on = s === "1";
} catch {
  /* Private window. */
}
const heard: ((on: boolean) => void)[] = [];
const paint = () => document.documentElement.classList.toggle("calm", on);
paint();

export const calm = {
  get on() {
    return on;
  },
  set(v: boolean) {
    on = v;
    try {
      localStorage.setItem(KEY, v ? "1" : "0");
    } catch {
      /* It just won't be remembered. */
    }
    paint();
    for (const f of heard) f(v);
  },
  /** Runs now, and again whenever it changes. */
  watch(f: (on: boolean) => void) {
    heard.push(f);
    f(on);
  },
  /** A switch for menus. */
  button() {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "link";
    const name = () => {
      b.textContent = `Calm mode: ${on ? "on" : "off"}`;
      b.setAttribute("aria-pressed", String(on));
    };
    b.title = "No shaking or flashing, softer colours and sound";
    b.onclick = () => (calm.set(!on), name());
    name();
    return b;
  },
};
