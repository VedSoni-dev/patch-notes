// Prepaid passes: a link with its own pot of the owner's credit, in total rather than per day.
// Hosted, many copies of the server run at once, so a pot is a folder of small blobs whose names hold amounts:
// one for each top-up, one for each AI call. Nothing is ever edited, so nothing can be lost to a race.
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";
import { list, put } from "@vercel/blob";

export interface Pot { put: number; spent: number; left: number }
/** The pass paying for the current request. Empty means the owner's daily budget. */
export const paying = new AsyncLocalStorage<string>();

const FORMAT = /^pass-[a-z0-9]{24}$/;
/** Only a fingerprint of the code is stored, so reading the store doesn't give anyone a working link. */
export const passId = (code: string) => (FORMAT.test(code) && process.env.BLOB_READ_WRITE_TOKEN ? createHash("sha256").update(code).digest("hex").slice(0, 32) : "");

/** Null when there's no such pass. */
export async function pot(id: string): Promise<Pot | null> {
  let added = 0;
  let spent = 0;
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: `pass/${id}/`, limit: 1000, ...(cursor ? { cursor } : {}) });
    for (const b of page.blobs) {
      const n = Number(b.pathname.match(/-(\d+)\.json$/)?.[1] ?? 0) / 1e6;
      if (b.pathname.includes("/add/")) added += n;
      else spent += n;
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return added > 0 ? { put: added, spent, left: Math.max(0, added - spent) } : null;
}
const write = (id: string, kind: "add" | "spent", dollars: number, row: object) =>
  put(`pass/${id}/${kind}/${randomUUID()}-${Math.round(dollars * 1e6)}.json`, JSON.stringify(row), { access: "private", contentType: "application/json", addRandomSuffix: false });
export const topUp = (id: string, dollars: number) => write(id, "add", dollars, { at: new Date().toISOString(), dollars });
export const charge = (id: string, dollars: number, row: object) => write(id, "spent", dollars, row);
