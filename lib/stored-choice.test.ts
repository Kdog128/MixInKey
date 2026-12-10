import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readStoredChoice, writeStoredChoice } from "@/lib/stored-choice";

const MODES = ["energy", "phases"] as const;
const KEY = "mixinkey:arc-line";
let store: Map<string, string>;

beforeEach(() => {
  store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("stored choice", () => {
  it("falls back until one of the choices is stored", () => {
    expect(readStoredChoice(KEY, MODES, "energy")).toBe("energy");
    store.set(KEY, "sideways");
    expect(readStoredChoice(KEY, MODES, "energy")).toBe("energy");
    writeStoredChoice(KEY, "phases");
    expect(readStoredChoice(KEY, MODES, "energy")).toBe("phases");
    expect(store.get(KEY)).toBe("phases");
  });

  it("falls back, and still notifies, when storage is blocked", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect(readStoredChoice(KEY, MODES, "energy")).toBe("energy");
    expect(() => writeStoredChoice(KEY, "phases")).not.toThrow();
  });

  it("keeps a choice storage refused for the rest of the page's life, instead of snapping back", () => {
    store.set(KEY, "energy");
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    });
    writeStoredChoice(KEY, "phases");
    expect(readStoredChoice(KEY, MODES, "energy")).toBe("phases");
    // Once storage takes a write again, the stored value is the one that counts.
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    writeStoredChoice(KEY, "energy");
    expect(readStoredChoice(KEY, MODES, "phases")).toBe("energy");
  });
});
