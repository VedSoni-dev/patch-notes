// People who play through Publik. The game has no accounts of its own, so a person is a random ID in a cookie the page
// can't read. Their Publik key is kept here, encrypted, and never goes to the browser.
import type { IncomingMessage, ServerResponse } from "node:http";
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, randomUUID } from "node:crypto";
import { del, get, put } from "@vercel/blob";
import { PUBLIK_HOST } from "../protocol/sites.ts";
import type { Provider } from "./providers.ts";
import { ensureUser, keyFor, memoryStore, planFor, trackActive, useStore, type PublikUser } from "./publik.server.ts";

/** Is this request for the Publik version of the site? There, the owner's own credit is never used. */
export const onPublik = (req: IncomingMessage) => process.env.PATCH_PUBLIK === "1" || String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "").split(":")[0] === PUBLIK_HOST;

const lock = () => Buffer.from(hkdfSync("sha256", process.env.PUBLIK_INSTALL_SECRET ?? "", "patch-notes", "people", 32));
const where = (id: string) => `people/${createHash("sha256").update(id).digest("hex")}`;
if (process.env.BLOB_READ_WRITE_TOKEN && process.env.PUBLIK_INSTALL_SECRET)
  useStore({
    async get(id) {
      const r = await get(where(id), { access: "private", useCache: false }).catch((e: { name?: string }) => {
        if (/NotFound/i.test(e?.name ?? "")) return null;
        throw e;
      });
      if (!r?.stream) return null;
      const b = Buffer.from(await new Response(r.stream as ReadableStream).arrayBuffer());
      const d = createDecipheriv("aes-256-gcm", lock(), b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8")) as PublikUser;
    },
    async set(id, u) {
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", lock(), iv);
      const text = Buffer.concat([c.update(JSON.stringify(u), "utf8"), c.final()]);
      await put(where(id), Buffer.concat([iv, c.getAuthTag(), text]), { access: "private", contentType: "application/octet-stream", addRandomSuffix: false, allowOverwrite: true });
    },
    delete: async (id) => void (await del(where(id))),
  });
else useStore(memoryStore());

const COOKIE = "patch-player";
const personIn = (req: IncomingMessage) => String(req.headers.cookie ?? "").match(new RegExp(`(?:^|; )${COOKIE}=([0-9a-f-]{36})(?:;|$)`))?.[1] ?? "";
const remember = (res: ServerResponse, id: string, days: number) =>
  res.setHeader("set-cookie", `${COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${days * 86_400}${process.env.VERCEL ? "; Secure" : ""}`);

/** Their AI, or null when they haven't signed in. */
export async function theirs(req: IncomingMessage): Promise<Provider | null> {
  const id = personIn(req);
  if (!id || (await ensureUser(id)).state !== "claimed") return null;
  await trackActive(id);
  const key = await keyFor(id);
  return key ? { kind: "publik", key, model: "", url: "" } : null;
}

/** What the sign-in screen needs to know. Nothing here is a secret. */
export async function people(what: string, req: IncomingMessage, res: ServerResponse): Promise<object> {
  let id = personIn(req);
  if (what === "out") {
    remember(res, "", 0);
    return { state: "sign_in", embedUrl: null, claimUrl: null };
  }
  if (what === "plan") return id ? await planFor(id) : { insideUrl: null, url: null };
  // Looking around costs nothing. Publik only hears about someone once they press the button.
  if (!id && what === "status") return { state: "sign_in", embedUrl: null, claimUrl: null };
  if (!id) remember(res, (id = randomUUID()), 365);
  const s = await ensureUser(id);
  if (s.state === "claimed") await trackActive(id);
  return s.state === "claimed" ? { state: s.state } : s;
}
