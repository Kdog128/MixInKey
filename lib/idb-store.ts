/**
 * A tiny key-value store on IndexedDB: one database per feature with a
 * single object store, so features never share a schema version. Values are
 * anything structured-clone can copy (plain objects, typed arrays, File
 * System Access handles). Every call fails soft: without IndexedDB (private
 * mode, old browsers, server rendering) reads give undefined and writes do
 * nothing, so callers treat it as a cache.
 *
 * Used by the waveform cache (`lib/waveform.ts`) and the library scan index
 * (`lib/library/store.ts`). Key export: `keyValueStore`.
 */

export interface KeyValueStore<T> {
  get(key: string): Promise<T | undefined>;
  set(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

const STORE = "kv";

export function keyValueStore<T>(dbName: string): KeyValueStore<T> {
  let db: Promise<IDBDatabase> | null = null;
  const open = () =>
    (db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(dbName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch((err) => {
      db = null;
      throw err;
    }));

  async function run<R>(mode: IDBTransactionMode, body: (store: IDBObjectStore) => IDBRequest<R>): Promise<R | undefined> {
    if (typeof indexedDB === "undefined") return undefined;
    try {
      const store = (await open()).transaction(STORE, mode).objectStore(STORE);
      return await new Promise<R>((resolve, reject) => {
        const request = body(store);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } catch {
      return undefined;
    }
  }

  return {
    get: (key) => run<T>("readonly", (s) => s.get(key)),
    set: async (key, value) => void (await run("readwrite", (s) => s.put(value, key))),
    delete: async (key) => void (await run("readwrite", (s) => s.delete(key))),
    keys: async () => ((await run("readonly", (s) => s.getAllKeys())) ?? []).map(String),
  };
}
