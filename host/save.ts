// The player's stack of patches and their progress, kept in this browser.
import type { ItemLine } from "../protocol/messages.ts";

export interface Diff { file: string; before: string; after: string }
export interface Version {
  label: string;
  author: "player" | "boss";
  rule: string;
  title: string;
  note: string;
  cost: string;
  /** Full text of every game file that differs from the original. */
  changes: Record<string, string>;
  diff: Diff[];
  seed: number;
  at: number;
  /** How strong the whole build is with this patch on top. See power.ts. */
  power?: number;
  /** The game this was made for, as a hash of its source. */
  base?: string;
  /** Which big version of the game that was. Within one, patches move to a newer base for free. */
  era?: number;
  /** Set when this patch is a line on a legendary item. */
  line?: ItemLine;
}
interface Stored {
  versions: Version[];
  /** v1, then v2 after the player has finished the game once and started clean. */
  major: number;
  /** Times The Maintainer has been beaten. He comes back angrier. */
  wins: number;
  /** From an older version, where the last fight took patches away. Anything here is given back. */
  archive?: Version[] | null;
  beaten?: boolean;
}
const FORMAT = "patch-notes-save-1";

function open(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open("patch-notes", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("save");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
async function use<T>(mode: IDBTransactionMode, go: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((ok, no) => {
      const r = go(db.transaction("save", mode).objectStore("save"));
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  } finally {
    db.close();
  }
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
/** Rebuilds a version field by field. Its code only ever runs in the sandbox, but the rest is shown on the page. */
function cleanVersion(raw: unknown, label: string): Version | null {
  if (typeof raw !== "object" || raw === null) return null;
  const v = raw as Record<string, unknown>;
  const changes: Record<string, string> = {};
  for (const [k, c] of Object.entries((v.changes ?? {}) as object)) {
    if (!/^game\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.ts$/i.test(k) || typeof c !== "string") return null;
    changes[k] = c;
  }
  const l = v.line as Record<string, unknown> | undefined;
  return {
    label, author: v.author === "boss" ? "boss" : "player", rule: str(v.rule, 200), title: str(v.title, 60), note: str(v.note, 300), cost: str(v.cost, 300), changes,
    diff: (Array.isArray(v.diff) ? v.diff.slice(0, 200) : []).map((d: Record<string, unknown>) => ({ file: str(d?.file, 100), before: str(d?.before, 100_000), after: str(d?.after, 100_000) })),
    ...(Number.isFinite(v.power) ? { power: Number(v.power) } : {}), ...(typeof v.base === "string" ? { base: v.base.slice(0, 20) } : {}),
    ...(Number.isFinite(v.era) ? { era: Number(v.era) } : v.base === "1eb301a655fc" ? { era: 2 } : {}), // The one release of era 2 that didn't write it down.
    seed: Number(v.seed) || 1, at: Number(v.at) || Date.now(),
    ...(l ? { line: { id: str(l.id, 12), uid: Number(l.uid) || 0, text: str(l.text, 200) } } : {}),
  };
}

export class Save {
  versions: Version[] = [];
  major = 1;
  wins = 0;
  /** False when the browser won't store anything, as in some private windows. */
  kept = true;
  /** Test mode: never reads or writes the real save. */
  pretend = false;

  private take(raw: unknown): boolean {
    const s = (Array.isArray(raw) ? { versions: raw } : raw) as Partial<Stored> | null;
    if (!s || !Array.isArray(s.versions)) return false;
    const major = Math.min(99, Math.max(1, Math.floor(Number(s.major) || 1)));
    const list = (v: unknown[]) => v.slice(0, 200).map((x, i) => cleanVersion(x, `v${major}.${i + 1}`));
    const versions = list(Array.isArray(s.archive) ? s.archive : s.versions);
    if (versions.includes(null)) return false;
    this.versions = versions as Version[];
    this.major = major;
    this.wins = Math.min(99, Math.max(0, Math.floor(Number(s.wins) || (s.beaten ? 1 : 0))));
    return true;
  }
  async load() {
    try {
      this.take(await use("readonly", (s) => s.get("versions")));
      const shelf: unknown = await use("readonly", (s) => s.get("shelf"));
      if (typeof shelf === "string") this.shelf = shelf;
    } catch {
      this.kept = false;
    }
  }
  async store() {
    if (this.pretend) return;
    try {
      const { versions, major, wins } = this;
      await use("readwrite", (s) => s.put({ versions, major, wins } satisfies Stored, "versions"));
    } catch {
      this.kept = false;
    }
  }

  get last(): Version | undefined {
    return this.versions.at(-1);
  }
  get original() {
    return `v${this.major}.0`;
  }
  get label() {
    return this.last?.label ?? this.original;
  }
  get nextLabel() {
    return `v${this.major}.${this.versions.length + 1}`;
  }
  get changes() {
    return this.last?.changes ?? {};
  }
  get marks() {
    return this.versions.map(({ author, seed }) => ({ author, seed }));
  }
  get lines(): ItemLine[] {
    return this.versions.flatMap((v) => (v.line ? [v.line] : []));
  }

  async push(v: Omit<Version, "label" | "seed" | "at">) {
    this.versions.push({ ...v, label: this.nextLabel, seed: Math.floor(Math.random() * 1e9), at: Date.now() });
    await this.store();
  }
  /** Takes off the newest `n` patches. Every version holds full files, so what's underneath is untouched. */
  async pop(n = 1) {
    const gone = this.versions.splice(Math.max(0, this.versions.length - n), n);
    await this.store();
    return gone;
  }
  /** The player's newest patch, plus anything The Maintainer has put on top of it. */
  get mine(): Version[] {
    const k = this.versions.findLastIndex((v) => v.author === "player");
    return k < 0 ? [] : this.versions.slice(k);
  }
  /** Keeps a copy of the save as it was, before an upgrade changes it. */
  async backup(text = this.file()) {
    if (this.pretend) return;
    try {
      await use("readwrite", (s) => s.put(text, `backup-${new Date().toISOString().slice(0, 19)}`));
    } catch {
      /* Nothing to be done. The upgrade never touches the original until it has worked. */
    }
  }
  /** The save that was put away by starting over, if there is one. */
  shelf = "";
  /** Is there anything here worth keeping? */
  get used() {
    return this.versions.length > 0 || this.wins > 0;
  }
  /** Writes this save and the shelf together, so a failure can't lose either. */
  private async storeBoth(shelf: string) {
    const { versions, major, wins } = this;
    if (!this.pretend) {
      const db = await open();
      try {
        await new Promise<void>((ok, no) => {
          const t = db.transaction("save", "readwrite");
          t.objectStore("save").put({ versions, major, wins } satisfies Stored, "versions");
          t.objectStore("save").put(shelf, "shelf");
          t.oncomplete = () => ok();
          t.onerror = t.onabort = () => no(t.error);
        });
      } finally {
        db.close();
      }
    }
    this.shelf = shelf;
  }
  /** Puts this save on the shelf and begins a new one. Throws, changing nothing, if it can't be put away safely. */
  async startOver() {
    if (!this.used) return;
    if (this.shelf) await this.backup(this.shelf); // The one already on the shelf is about to be replaced.
    const now = this.file();
    this.versions = [];
    this.major = 1;
    this.wins = 0;
    await this.orUndo(now, now);
  }
  /** Swaps this save with the one on the shelf. Returns why not, if it can't. */
  async swap(): Promise<string> {
    const now = this.file();
    const keep = this.used ? now : "";
    const why = this.read(this.shelf);
    if (!why) await this.orUndo(keep, now);
    return why;
  }
  private async orUndo(shelf: string, before: string) {
    try {
      await this.storeBoth(shelf);
    } catch (e) {
      this.read(before);
      throw e;
    }
  }
  /** How hard the dungeon starts out: how strong the build is, plus how often he's been beaten. */
  get threat() {
    return Math.min(12, (this.last?.power ?? this.versions.length * 0.6) + this.wins);
  }

  file(): string {
    const { major, wins, versions } = this;
    return JSON.stringify({ format: FORMAT, versions, major, wins });
  }
  /** Replaces this save with one from a file. Returns why not, if it can't. */
  read(text: string): string {
    if (text.length > 30_000_000) return "That file is too big to be a save.";
    let raw: { format?: unknown };
    try {
      raw = JSON.parse(text);
    } catch {
      return "That file isn't a Patch Notes save.";
    }
    if (raw?.format !== FORMAT) return "That file isn't a Patch Notes save.";
    return this.take(raw) ? "" : "That save is damaged, so I've left yours alone.";
  }
}
