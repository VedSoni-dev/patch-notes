// The AI settings panel. Pick who writes your patches, check it works, done.
import { brain, CHOICES, isAgent, type Brain, type Choice } from "./brain.ts";
import { el } from "./hud.ts";
import { getPlan, onPublik, signOut } from "./publik.ts";
import { access } from "./server.ts";

const button = (text: string, go: () => void, cls = "") => {
  const b = el("button", cls, text);
  b.type = "button";
  b.onclick = go;
  return b;
};

export function aiSettings(base: string, done: () => void): HTMLElement {
  let pick: Choice = CHOICES.find((c) => c.kind === brain.now.kind) ?? CHOICES[0]!;
  const list = el("div", "brains");
  list.setAttribute("role", "radiogroup");
  list.setAttribute("aria-label", "Who writes your patches");
  const detail = el("div", "brain-detail");
  const say = el("p", "status");
  say.setAttribute("role", "status");

  const post = async (b: Brain, path: string) => {
    const r = await fetch(`${brain.server(b)}/api/${path}`, { method: "POST", headers: { "content-type": "application/json", ...brain.header(b) }, body: "{}" });
    const d = (await r.json()) as { models?: string[]; error?: string };
    if (!r.ok) throw new Error(d.error ?? "That didn't work.");
    return d;
  };
  const save = (b: Brain) => {
    brain.set(b);
    done();
  };
  const tell = (text: string, bad = false) => {
    say.textContent = text;
    say.className = `status ${bad ? "bad" : ""}`;
  };

  function withKey(c: Choice) {
    const now = brain.now.kind === c.kind ? brain.now : { kind: c.kind, key: "", model: "", url: "" };
    const key = el("input");
    key.type = "password";
    key.autocomplete = "off";
    key.placeholder = c.hint ?? "Key";
    key.value = now.key;
    key.setAttribute("aria-label", `${c.name} key`);
    const url = el("input");
    url.placeholder = "https://your-service.com/v1";
    url.value = now.url;
    url.setAttribute("aria-label", "Address");
    const model = el("input");
    model.placeholder = "Model";
    model.value = now.model;
    model.setAttribute("aria-label", "Model");
    model.setAttribute("list", "brain-models");
    const models = el("datalist");
    models.id = "brain-models";
    const more = el("div", "brain-model", "", el("label", "", "Model"), model, models, button("Use this", () => {
      if (!model.value.trim()) return model.focus();
      save({ kind: c.kind, key: key.value.trim(), url: url.value.trim(), model: model.value.trim() });
    }));
    more.hidden = !now.model;
    const connect = button("Connect", async () => {
      if (c.kind !== "custom" && !key.value.trim()) return key.focus();
      if (c.kind === "custom" && !url.value.trim()) return url.focus();
      connect.disabled = true;
      tell("Checking");
      const b: Brain = { kind: c.kind, key: key.value.trim(), url: url.value.trim(), model: "" };
      try {
        const { models: found = [] } = await post(b, "models");
        models.replaceChildren(...found.map((m) => {
          const o = el("option");
          o.value = m;
          return o;
        }));
        if (!model.value || !found.includes(model.value)) model.value = found[0] ?? "";
        more.hidden = false;
        tell(`Connected. ${model.value} looks like the best fit. Change it if you like.`);
      } catch (e) {
        // Some services don't list models. A name typed by hand still works.
        more.hidden = c.kind !== "custom";
        tell(e instanceof TypeError ? "Couldn't reach the patch server." : (e as Error).message, true);
      }
      connect.disabled = false;
    }, "quiet");
    const link = el("a", "", `Get a ${c.name} key`);
    link.href = c.keys ?? "";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    detail.replaceChildren(el("h4", "", c.name), ...(c.kind === "custom" ? [url] : []), el("div", "row", "", key, connect), more, say,
      el("p", "dim", "Your key is saved in this browser only. It's sent with each patch, passed to the service, and not kept. A patch usually costs well under a dollar."), ...(c.keys ? [link] : []));
  }

  function withAgent(c: Choice) {
    const home = brain.server({ ...brain.now, kind: c.kind }) === "";
    const command = `npx -y ${location.origin}/helper-${base}.tgz`;
    const code = el("code", "", command);
    const copy = button("Copy", () => void navigator.clipboard.writeText(command).then(() => (copy.textContent = "Copied")), "quiet small");
    const check = button(home ? "Use it" : "I've started it", async () => {
      check.disabled = true;
      tell("Looking for it");
      const b: Brain = { kind: c.kind, key: "", model: "", url: "" };
      try {
        const s = (await (await fetch(`${brain.server(b)}/api/status`)).json()) as { helper?: boolean; base?: string };
        if (!s.helper) throw new Error("Something else is running at that address.");
        if (s.base !== base) throw new Error("That helper is for a different version of the game. Stop it, then run the command above again.");
        save(b);
      } catch (e) {
        tell(e instanceof TypeError ? "I can't find it yet. Is it still starting? If your browser asks to reach devices on your network, allow it." : (e as Error).message, true);
      }
      check.disabled = false;
    });
    detail.replaceChildren(el("h4", "", c.name), el("p", "", home ? `Uses the ${c.name} installed on this computer.` : `${c.name} lives on your computer, so a small helper has to run there too. Open a terminal, paste this, and leave it open while you play. It needs Node 22 or newer.`),
      ...(home ? [] : [el("div", "command", "", code, copy)]), check, say, el("p", "dim", `It's sent through your own ${c.name} account and counts towards its limits. It takes longer than a key, often a few minutes a patch.`));
  }

  function withCode() {
    const field = el("input");
    field.placeholder = "Access code";
    field.autocomplete = "off";
    field.setAttribute("aria-label", "Access code");
    detail.replaceChildren(el("h4", "", "Access code"), el("p", "", "Someone gave you a code? Then patches are on them."), el("div", "row", "", field, button("Unlock", async () => {
      access.set(field.value.trim());
      const s = (await (await fetch("/api/status", { headers: { "x-patch-code": access.code } })).json()) as { unlocked: boolean };
      if (!s.unlocked) return tell("That code didn't work.", true);
      save({ kind: "house", key: "", model: "", url: "" });
    }, "quiet")), say);
  }

  function withAccount() {
    detail.replaceChildren(el("h4", "", "Your Publik account"), el("p", "", "You're signed in, so there's no key to paste. Patches you and your friends write in your game run on your account."),
      el("div", "row", "", button("Use it", () => save({ kind: "house", key: "", model: "", url: "" })), button("See plans", () => void getPlan(), "quiet")), say, button("Sign out of Publik", () => void signOut(), "link"));
  }
  // Signed in with Publik already, so its key and access codes would only confuse things.
  const choices = CHOICES.filter((c) => !onPublik || c.kind !== "publik");
  const cards = choices.map((c) => {
    const b = button("", () => choose(c), "brain");
    b.append(el("strong", "", c.name), el("span", "", c.blurb));
    b.setAttribute("role", "radio");
    return b;
  });
  const code = button("", () => (tell(""), cards.forEach((k) => k.setAttribute("aria-checked", "false")), code.setAttribute("aria-checked", "true"), onPublik ? withAccount() : withCode()), "brain");
  code.append(...(onPublik ? [el("strong", "", "Your Publik account"), el("span", "", "You're signed in. Nothing to set up.")] : [el("strong", "", "Access code"), el("span", "", "A friend gave you one.")]));
  code.setAttribute("role", "radio");
  function choose(c: Choice) {
    pick = c;
    tell("");
    cards.forEach((b, i) => b.setAttribute("aria-checked", String(choices[i] === c)));
    code.setAttribute("aria-checked", "false");
    if (isAgent(c.kind)) withAgent(c);
    else withKey(c);
  }
  list.append(...(onPublik ? [code, ...cards] : [...cards, code]));
  if (brain.now.kind === "house" && (onPublik || access.code)) code.click();
  else choose(pick);
  return el("section", "screen patching ai", "",
    el("div", "left", "", el("div", "", "", el("h2", "", "Pick your AI"), el("p", "", "Every rule you write is turned into real code by an AI. Use whichever one you've got.")), button("Done", done)),
    el("div", "slab right", "", list, detail));
}
