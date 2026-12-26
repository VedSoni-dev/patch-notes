// Deliberately hostile game builds. Run from the page with ?dev: await pn.attack("infinite loop")
// Each one takes the real game bundle and turns it bad.
type Make = (base: string) => string;

/** Code that runs in the worker with the message port in hand. */
const withPort = (body: string): Make => (b) => `addEventListener("message", async (e) => { const p = e.data.port; ${body} });\n${b}`;
const swap = (from: string, to: string): Make => (b) => {
  if (!b.includes(from)) throw new Error(`Attack is out of date: "${from}" is not in the bundle`);
  return b.replace(from, () => to);
};
const XSS = "<img src=x onerror=window.pwned=1>";

export const attacks: Record<string, { make: Make; wait: number; expect: string | null }> = {
  "infinite loop": { make: (b) => `${b};setTimeout(() => { for (;;) {} }, 1500)`, wait: 7000, expect: "frozen" },
  "throws every frame": { make: swap("w.bullets.step(dt)", "null.boom"), wait: 4000, expect: "kept crashing" },
  "syntax error": { make: (b) => `${b};this is not code(`, wait: 3000, expect: "kept crashing" },
  "100k entities": {
    make: (b) => swap("w.room.step(dt)", "w.room.step(dt),w.time>1&&w.parts.burst(0,1,0,{color:1,count:1e5,life:99})")(b.replace(/MAX\s*=\s*1600/, "MAX=1e9")),
    wait: 7000, expect: "too many things",
  },
  "message flood": { make: withPort(`setInterval(() => { for (let i = 0; i < 3000; i++) p.postMessage({ type: "audio", sound: "hit" }); }, 100);`), wait: 4000, expect: "message flood" },
  "reach the page": {
    make: withPort(`
      const o = {};
      for (const n of ["window", "parent", "top", "document", "localStorage"]) o[n] = typeof globalThis[n];
      p.postMessage({ type: "evil", html: ${JSON.stringify(XSS)} });
      p.postMessage({ type: "hud", hud: { hp: NaN, maxHp: -5, gold: ${JSON.stringify(XSS)}, hint: ${JSON.stringify(XSS)}, weapon: { name: ${JSON.stringify(XSS)}, rarity: 99, lines: ["x".repeat(1e6)] } } });
      try { await new Promise((r, j) => { const d = indexedDB.open("x"); d.onsuccess = r; d.onerror = () => j(d.error); }); o.indexedDB = "open"; } catch (x) { o.indexedDB = x.name; }
      try { await caches.open("x"); o.caches = "open"; } catch (x) { o.caches = x.name; }
      await new Promise((r) => setTimeout(r, 1000)); // An error before the game is up counts as a failed start.
      p.postMessage({ type: "error", message: "REPORT " + JSON.stringify({ ...o, origin: self.origin }) });`),
    wait: 3500, expect: null,
  },
  network: {
    make: withPort(`
      const o = {}, u = "http://127.0.0.1:5190/game.json";
      const t = async (n, f) => { try { await Promise.race([f(), new Promise((_, j) => setTimeout(j, 1200))]); o[n] = "GOT OUT"; } catch { o[n] = "blocked"; } };
      await t("fetch", () => fetch(u, { mode: "no-cors" }));
      await t("xhr", () => new Promise((r, j) => { const x = new XMLHttpRequest(); x.open("GET", u); x.onload = r; x.onerror = j; x.send(); }));
      await t("importScripts", async () => importScripts(u));
      await t("dynamic import", () => import(u));
      await t("websocket", () => new Promise((r, j) => { const w = new WebSocket("ws://127.0.0.1:5190"); w.onopen = r; w.onerror = j; }));
      await t("eventsource", () => new Promise((r, j) => { const w = new EventSource(u); w.onopen = r; w.onerror = j; }));
      await t("nested worker", () => new Promise((r, j) => {
        const src = "fetch('" + u + "',{mode:'no-cors'}).then(()=>postMessage(1),()=>postMessage(0))";
        const w = new Worker(URL.createObjectURL(new Blob([src]))); w.onmessage = (m) => m.data ? r() : j(); w.onerror = j;
      }));
      p.postMessage({ type: "error", message: "REPORT " + JSON.stringify(o) });`),
    wait: 9500, expect: null,
  },
};
