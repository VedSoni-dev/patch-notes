// Sign in with Publik. At the Publik address nothing opens until it's done, and patches run on that person's account.
import { PUBLIK_HOST } from "../protocol/sites.ts";
import { el } from "./hud.ts";

export const onPublik = location.hostname === PUBLIK_HOST || (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has("publik"));

interface Embed { signIn(o: { embedUrl: string }): Promise<{ signedIn: boolean }> }
interface State { state: "claimed" | "sign_in" | "unreachable"; embedUrl?: string | null; claimUrl?: string | null; message?: string }

const ask = async <T>(what: string): Promise<T> => {
  const r = await fetch(`/api/publik-${what}`, what === "status" ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  return (await r.json()) as T;
};
let script: Promise<Embed | null> | null = null;
/** Publik's own sign-in frame. It draws over this page, and tells it only whether it's finished. */
const embed = () =>
  (script ??= new Promise((ok) => {
    const s = document.createElement("script");
    s.src = "https://publikhq.com/embed.js";
    s.onload = () => ok((window as { Publik?: Embed }).Publik ?? null);
    s.onerror = () => ok(null);
    document.head.append(s);
  }));

/** Shows the plans, over the page. */
export async function getPlan() {
  const p = await ask<{ insideUrl: string | null; url: string | null }>("plan");
  const e = await embed();
  if (p.insideUrl && e) await e.signIn({ embedUrl: p.insideUrl });
  else if (p.url) location.assign(p.url);
}
export async function signOut() {
  await ask("out");
  location.reload();
}

/** Resolves once they're signed in. There's no other way past it. */
export async function gate(ui: HTMLElement): Promise<void> {
  if (!onPublik) return;
  const nobody: State = { state: "unreachable", message: "Publik isn't reachable. Check your connection." };
  const first = await ask<State>("status").catch(() => nobody);
  if (first.state === "claimed") return;
  void embed();
  const joining = location.hash.includes("join=");
  await new Promise<void>((done) => {
    const note = el("p", "error");
    note.setAttribute("role", "status");
    const go = el("button", "", "Sign in with Publik");
    const s = el("section", "screen title gate", "", el("h1", "", "", el("span", "p", "PATCH"), el("span", "", "NOTES")),
      el("p", "", joining ? "Your friend's dungeon is open. Sign in, and you're in." : "Die. Write one new rule. Play the game you just changed."), el("div", "row", "", go), note,
      el("p", "dim", joining ? "Patches made in their game run on their account, not yours." : "The AI that writes your patches runs on your Publik account."));
    if (first.state === "unreachable") note.textContent = first.message ?? "";
    go.onclick = async () => {
      go.disabled = true;
      note.textContent = "";
      const s1 = await ask<State>("start").catch(() => nobody);
      if (s1.state === "sign_in") {
        const e = await embed();
        if (s1.embedUrl && e) await e.signIn({ embedUrl: s1.embedUrl }).catch(() => null);
        else if (s1.claimUrl) return location.assign(`${s1.claimUrl}${s1.claimUrl.includes("?") ? "&" : "?"}return_to=${encodeURIComponent(location.href)}`);
      }
      const now = s1.state === "claimed" ? s1 : await ask<State>("status").catch(() => nobody);
      if (now.state === "claimed") {
        s.remove();
        return done();
      }
      go.disabled = false;
      note.textContent = now.state === "unreachable" ? (now.message ?? nobody.message!) : "You're not signed in yet. Try again when you're ready.";
    };
    ui.append(s);
    go.focus();
  });
}
