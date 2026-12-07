// Browser-only IndexedDB store for generated illustrations (binary Blobs).
// Keyed by [draftId, sceneId]; entries older than 7 days are removed on init.
// Never touches other drafts' images, so other open tabs are safe.
// Format 2: every record carries `v: 2` and an owner ("anon" or an account id). Reads are owner-checked;
// unmarked (legacy) records are never returned and are removed on init.
import { ANON } from "./story-store";

const DB_NAME = "kea-illustrations";
const STORE = "images";
export const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type IllustrationMeta = { characters?: unknown[]; refCreatedAt?: number; direction?: string };
export type StoredIllustration = { draftId: string; sceneId: number; createdAt: number; blob: Blob; meta?: IllustrationMeta; v?: number; owner?: string };

let dbPromise: Promise<IDBDatabase> | null = null;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((res, rej) => {
    if (typeof indexedDB === "undefined") return rej(new Error("IndexedDB unavailable"));
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const s = r.result.createObjectStore(STORE, { keyPath: ["draftId", "sceneId"] });
      s.createIndex("createdAt", "createdAt");
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }).then(async (db) => {
    await cleanupOld(db).catch(() => {});
    return db;
  });
  dbPromise.catch(() => (dbPromise = null));
  return dbPromise;
}

async function cleanupOld(db: IDBDatabase, now = Date.now()) {
  const tx = db.transaction(STORE, "readwrite");
  const s = tx.objectStore(STORE);
  const old = s.index("createdAt").getAllKeys(IDBKeyRange.upperBound(now - MAX_AGE_MS));
  old.onsuccess = () => { for (const k of old.result) s.delete(k); };
  // Legacy records have no owner, so nobody can be shown them: remove only those.
  const all = s.openCursor();
  all.onsuccess = () => {
    const cur = all.result;
    if (!cur) return;
    if ((cur.value as StoredIllustration).v !== 2) cur.delete();
    cur.continue();
  };
  await done(tx);
}

function done(tx: IDBTransaction) {
  return new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
}

const draftRange = (draftId: string) => IDBKeyRange.bound([draftId, -Infinity], [draftId, Infinity]);
const readable = (r: StoredIllustration | undefined, owner: string) => !!r && r.v === 2 && (r.owner === owner || r.owner === ANON);

/** `owner` is the workspace owner the picture belongs to (account id, or ANON for signed-out content). */
export async function saveIllustration(draftId: string, sceneId: number, blob: Blob, createdAt = Date.now(), meta?: IllustrationMeta, owner: string = ANON) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).put({ draftId, sceneId, createdAt, blob, v: 2, owner, ...(meta ? { meta } : {}) } satisfies StoredIllustration);
  await done(tx);
}

/** The only read path: returns nothing for another owner's or a legacy picture. */
export async function loadIllustration(draftId: string, sceneId: number, owner: string = ANON): Promise<StoredIllustration | null> {
  const db = await openDb();
  const v = (await req(db.transaction(STORE).objectStore(STORE).get([draftId, sceneId]))) as StoredIllustration | undefined;
  return v && readable(v, owner) ? v : null;
}

/** Removes this draft's pictures. With `owner`, only that owner's, anonymous and legacy records: another owner's are left alone. */
export async function deleteDraftIllustrations(draftId: string, owner?: string) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  const s = tx.objectStore(STORE);
  if (owner === undefined) s.delete(draftRange(draftId));
  else {
    const c = s.openCursor(draftRange(draftId));
    c.onsuccess = () => {
      const cur = c.result;
      if (!cur) return;
      const r = cur.value as StoredIllustration;
      if (r.v !== 2 || r.owner === owner || r.owner === ANON) cur.delete();
      cur.continue();
    };
  }
  await done(tx);
}

/** Anonymous pictures of a claimed draft follow it to the account. */
export async function claimDraftIllustrations(draftId: string, owner: string) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  const c = tx.objectStore(STORE).openCursor(draftRange(draftId));
  c.onsuccess = () => {
    const cur = c.result;
    if (!cur) return;
    const r = cur.value as StoredIllustration;
    if (r.v === 2 && r.owner === ANON) cur.update({ ...r, owner });
    cur.continue();
  };
  await done(tx);
}

/** How many of this draft's pictures this owner can read. */
export async function countDraftIllustrations(draftId: string, owner: string): Promise<number> {
  const db = await openDb();
  const all = (await req(db.transaction(STORE).objectStore(STORE).getAll(draftRange(draftId)))) as StoredIllustration[];
  return all.filter((r) => readable(r, owner)).length;
}

/** Test helper: run age-based cleanup at a given time. */
export async function runCleanup(now = Date.now()) {
  await cleanupOld(await openDb(), now);
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const [head, b64 = ""] = dataUrl.split(",");
  const mime = /data:([^;]+)/.exec(head ?? "")?.[1] ?? "image/png";
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** Downscale a picture to a compact JPEG data URL for use as a generation reference. */
export async function blobToJpegDataUrl(blob: Blob, maxWidth = 1024, quality = 0.85): Promise<string> {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, maxWidth / bmp.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return canvas.toDataURL("image/jpeg", quality);
}
