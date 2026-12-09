import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEY = "mixinkey:compatibility-sections";

/** Fresh module (its in-memory copy starts empty) over a stubbed localStorage. */
async function loadStore(initial?: string) {
  const data = new Map<string, string>(initial === undefined ? [] : [[KEY, initial]]);
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  });
  vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.resetModules();
  const { sectionLayoutStore } = await import("@/lib/section-layout");
  return { store: sectionLayoutStore, data };
}

describe("sectionLayoutStore", () => {
  beforeEach(() => vi.unstubAllGlobals());
  afterEach(() => vi.unstubAllGlobals());

  it("starts empty when nothing is stored", async () => {
    const { store } = await loadStore();
    expect(store.get()).toEqual({});
  });

  it("reads stored choices and ignores non-boolean values", async () => {
    const { store } = await loadStore(JSON.stringify({ wheel: false, next: true, junk: "yes" }));
    expect(store.get()).toEqual({ wheel: false, next: true });
  });

  it("falls back to empty on corrupt storage", async () => {
    const { store } = await loadStore("{not json");
    expect(store.get()).toEqual({});
  });

  it("persists changes and notifies subscribers", async () => {
    const { store, data } = await loadStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    store.set({ comparison: false });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(JSON.parse(data.get(KEY)!)).toEqual({ comparison: false });
    unsubscribe();
    store.set({ comparison: true });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("removes the key when reset to no choices", async () => {
    const { store, data } = await loadStore(JSON.stringify({ apis: true }));
    store.set({});
    expect(data.has(KEY)).toBe(false);
    expect(store.get()).toEqual({});
  });
});
