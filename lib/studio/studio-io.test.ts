import { afterEach, describe, expect, it, vi } from "vitest";
import { loadGate } from "@/lib/studio/load-gate";
import { modelBytes } from "@/lib/studio/model-download";
import { saveStems } from "@/lib/studio/stems-cache";
import type { Stems } from "@/lib/studio/separator-protocol";

const log: string[] = [];
vi.mock("signalsmith-stretch", () => ({
  default: async () => ({
    connect: () => undefined,
    addBuffers: async () => undefined,
    // The worklet acknowledges a scheduled change a little later, as a MessagePort round trip does.
    schedule: () => new Promise<void>((resolve) => setTimeout(() => (log.push("scheduled"), resolve()), 5)),
  }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  log.length = 0;
});

describe("modelBytes", () => {
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const sha = async () =>
    [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");

  it("uses the verified download when Cache Storage is full or missing", async () => {
    vi.stubGlobal("fetch", async () => new Response(bytes, { headers: { "Content-Length": "4" } }));
    const full = { match: async () => undefined, put: async () => Promise.reject(new DOMException("full", "QuotaExceededError")) };
    vi.stubGlobal("caches", { open: async () => full });
    expect(new Uint8Array(await modelBytes("https://models.test/htdemucs.onnx", await sha()))).toEqual(bytes);

    vi.stubGlobal("caches", { open: async () => Promise.reject(new Error("no Cache Storage")) });
    expect(new Uint8Array(await modelBytes("https://models.test/htdemucs.onnx", await sha()))).toEqual(bytes);
  });

  it("still refuses a download that doesn't match its checksum", async () => {
    vi.stubGlobal("fetch", async () => new Response(bytes));
    vi.stubGlobal("caches", { open: async () => ({ match: async () => undefined, put: async () => undefined }) });
    await expect(modelBytes("https://models.test/htdemucs.onnx", "0".repeat(64))).rejects.toThrow(/checksum/);
  });
});

describe("saveStems", () => {
  const silent = { left: new Float32Array(4), right: new Float32Array(4) };
  const stems: Stems = { drums: silent, bass: silent, other: silent, vocals: silent };

  /** An IndexedDB stand-in that serves keys from the savedAt index and fails any read of stored stems. */
  function fakeDb(saved: Record<string, number>) {
    const ops: string[] = [];
    let transactions = 0;
    const db = {
      transaction: () => {
        transactions++;
        const tx: { oncomplete?: () => void; onerror?: () => void; onabort?: () => void; error: null; objectStore: () => unknown } = {
          error: null,
          objectStore: () => store,
        };
        const store = {
          index: () => ({
            openKeyCursor: (_: unknown, direction: string) => {
              ops.push(`cursor ${direction}`);
              const keys = Object.keys(saved).sort((a, b) => saved[b] - saved[a]);
              const request: { result: unknown; onsuccess?: () => void } = { result: null };
              let i = 0;
              const step = () =>
                setTimeout(() => {
                  request.result = i < keys.length ? { primaryKey: keys[i], continue: () => (i++, step()) } : null;
                  request.onsuccess?.();
                  if (!request.result) setTimeout(() => tx.oncomplete?.(), 0);
                }, 0);
              step();
              return request;
            },
          }),
          put: (entry: { hash: string }) => ops.push(`put ${entry.hash}`),
          delete: (key: string) => ops.push(`delete ${key}`),
          get: () => {
            throw new Error("read stored stems");
          },
          getAll: () => {
            throw new Error("read every stored track's stems");
          },
        };
        return tx;
      },
    };
    return { db: Promise.resolve(db as unknown as IDBDatabase), ops, transactions: () => transactions };
  }

  it("evicts down to three tracks from keys alone, in the same transaction as the write", async () => {
    const { db, ops, transactions } = fakeDb({ old: 1, older: 0, newer: 3, newest: 4 });
    await saveStems("fresh", stems, db);
    expect(ops).toEqual(["cursor prev", "delete old", "delete older", "put fresh"]);
    expect(transactions()).toBe(1);
  });

  it("re-saving a cached track doesn't count it against the others", async () => {
    const { db, ops } = fakeDb({ fresh: 1, a: 2, b: 3 });
    await saveStems("fresh", stems, db);
    expect(ops).toEqual(["cursor prev", "put fresh"]);
  });
});

describe("loadStems", () => {
  /** An `indexedDB` whose one open request is held by another tab's older version until `release` is called. */
  function heldUpgrade() {
    let opens = 0;
    const request: { onblocked?: () => void; onsuccess?: () => void; result?: unknown } = {};
    const store = { get: () => { const r: { result?: unknown; onsuccess?: () => void } = {}; setTimeout(() => r.onsuccess?.(), 0); return r; } };
    vi.stubGlobal("indexedDB", {
      open: () => {
        opens++;
        setTimeout(() => request.onblocked?.(), 0);
        return request;
      },
    });
    const release = () => {
      request.result = { transaction: () => ({ objectStore: () => store }) };
      request.onsuccess?.();
    };
    return { opens: () => opens, release };
  }
  const settled = (p: Promise<unknown>) => Promise.race([p, new Promise((resolve) => setTimeout(() => resolve("stuck"), 200))]);

  it("answers 'not cached' instead of waiting while another tab holds the cache's upgrade, for every caller", async () => {
    vi.resetModules();
    const { loadStems } = await import("@/lib/studio/stems-cache");
    const held = heldUpgrade();
    expect(await settled(loadStems("abc"))).toBeNull();
    expect(await settled(loadStems("def"))).toBeNull(); // not a second request queued behind the first
    expect(held.opens()).toBe(1);
    // Once the other tab closes, the upgrade completes and the same page uses the cache.
    held.release();
    expect(await settled(loadStems("abc"))).toBeNull();
    expect(held.opens()).toBe(1);
  });
});

describe("stretch", () => {
  it("starts the offline render only once the worklet has the schedule", async () => {
    vi.stubGlobal(
      "OfflineAudioContext",
      class {
        destination = {};
        async startRendering() {
          log.push("render");
          return { getChannelData: () => new Float32Array(4) };
        }
      }
    );
    const { stretch } = await import("@/lib/studio/stretch");
    await stretch({ left: new Float32Array(8), right: new Float32Array(8) }, 44100, { rate: 1.05 });
    expect(log).toEqual(["scheduled", "render"]);
  });
});

describe("loadGate", () => {
  it("lets only the latest load write, and none after a clear", () => {
    const gate = loadGate();
    const first = gate.start();
    const second = gate.start();
    expect([first(), second()]).toEqual([false, true]);
    gate.cancel();
    expect(second()).toBe(false);
    expect(gate.start()()).toBe(true);
  });
});
