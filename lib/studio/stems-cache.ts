"use client";

/**
 * Stems kept in this browser's IndexedDB, keyed by the SHA-256 of the file,
 * so re-opening a track skips separation. Stored as 16-bit PCM to halve the
 * size; only the three most recent tracks are kept.
 */
import { STEM_NAMES } from "@/lib/studio/separation";
import type { Stems } from "@/lib/studio/separator-protocol";

const DB_NAME = "mixinkey-studio";
const STORE = "stems";
const MAX_ENTRIES = 3;

interface Entry {
  hash: string;
  savedAt: number;
  channels: Record<string, Int16Array>;
}

export async function fileHash(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "hash" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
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

export async function saveStems(hash: string, stems: Stems): Promise<void> {
  const channels: Record<string, Int16Array> = {};
  for (const name of STEM_NAMES) {
    channels[`${name}.left`] = toInt16(stems[name].left);
    channels[`${name}.right`] = toInt16(stems[name].right);
  }
  const entries = await run<Entry[]>("readonly", (s) => s.getAll()).catch(() => [] as Entry[]);
  const stale = entries
    .filter((e) => e.hash !== hash)
    .sort((a, b) => b.savedAt - a.savedAt)
    .slice(MAX_ENTRIES - 1);
  for (const e of stale) await run("readwrite", (s) => s.delete(e.hash));
  await run("readwrite", (s) => s.put({ hash, savedAt: Date.now(), channels } satisfies Entry));
}
