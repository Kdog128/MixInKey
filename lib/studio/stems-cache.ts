"use client";

/**
 * Stems kept in this browser's IndexedDB, keyed by the SHA-256 of the file,
 * so re-opening a track skips separation. Stored as 16-bit PCM to halve the
 * size; only the three most recent tracks are kept. A save picks what to
 * evict from a `savedAt` index (keys only, never the stored audio) and
 * evicts and writes in one transaction, so tabs saving at once still keep
 * three.
 *
 * Key exports: `fileHash`, `loadStems`, `saveStems`.
 */
import { STEM_NAMES } from "@/lib/studio/separation";
import type { Stems } from "@/lib/studio/separator-protocol";

const DB_NAME = "mixinkey-studio";
const STORE = "stems";
const MAX_ENTRIES = 3;
const SAVED_AT = "savedAt";

interface Entry {
  hash: string;
  savedAt: number;
  channels: Record<string, Int16Array>;
}

export async function fileHash(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** One connection per page, shared by every load and save (and by every caller while it opens). */
let connection: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  connection ??= new Promise((resolve, reject) => {
    // Version 2 adds the savedAt index; stems saved under version 1 are indexed as it's created.
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = (event) => {
      const store = event.oldVersion < 1 ? request.result.createObjectStore(STORE, { keyPath: "hash" }) : request.transaction!.objectStore(STORE);
      if (!store.indexNames.contains(SAVED_AT)) store.createIndex(SAVED_AT, SAVED_AT);
    };
    // A tab still open on an older version holds the upgrade: until it closes, every caller goes
    // without the cache (the same rejected open, never a second request queued behind it).
    request.onblocked = () => reject(new Error("The stems cache is being upgraded in another tab."));
    request.onsuccess = () => {
      const db = request.result;
      // Let a later version's upgrade through instead of holding it the same way.
      db.onversionchange = () => {
        db.close();
        connection = null;
      };
      connection = Promise.resolve(db);
      resolve(db);
    };
    request.onerror = () => {
      connection = null;
      reject(request.error);
    };
  });
  return connection;
}

function run<T>(mode: IDBTransactionMode, body: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const request = body(db.transaction(STORE, mode).objectStore(STORE));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      })
  );
}

const toInt16 = (f: Float32Array) => Int16Array.from(f, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767));
const toFloat = (i: Int16Array) => Float32Array.from(i, (v) => v / 32767);

export async function loadStems(hash: string): Promise<Stems | null> {
  const entry = await run<Entry | undefined>("readonly", (s) => s.get(hash)).catch(() => undefined);
  if (!entry) return null;
  return Object.fromEntries(
    STEM_NAMES.map((name) => [
      name,
      { left: toFloat(entry.channels[`${name}.left`]), right: toFloat(entry.channels[`${name}.right`]) },
    ])
  ) as Stems;
}

export async function saveStems(hash: string, stems: Stems, db: Promise<Pick<IDBDatabase, "transaction">> = open()): Promise<void> {
  const channels: Record<string, Int16Array> = {};
  for (const name of STEM_NAMES) {
    channels[`${name}.left`] = toInt16(stems[name].left);
    channels[`${name}.right`] = toInt16(stems[name].right);
  }
  const tx = (await db).transaction(STORE, "readwrite");
  const store = tx.objectStore(STORE);
  // Newest first, keys only: keep the newest MAX_ENTRIES - 1 other tracks, delete the rest, then write this one.
  let others = 0;
  const cursor = store.index(SAVED_AT).openKeyCursor(null, "prev");
  cursor.onsuccess = () => {
    const c = cursor.result;
    if (!c) {
      store.put({ hash, savedAt: Date.now(), channels } satisfies Entry);
      return;
    }
    if (c.primaryKey !== hash && ++others >= MAX_ENTRIES) store.delete(c.primaryKey);
    c.continue();
  };
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
