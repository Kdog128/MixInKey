import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_THRESHOLDS } from "@/lib/plan/pacing";
import { readThresholds, writeThresholds } from "@/lib/plan/pacing-thresholds";

afterEach(() => vi.unstubAllGlobals());

describe("pacing thresholds store", () => {
  it("Reset to defaults works after an earlier save hit a full storage", () => {
    const store = new Map<string, string>();
    let full = true;
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (full) throw new DOMException("quota", "QuotaExceededError");
        store.set(k, v);
      },
      removeItem: (k: string) => void store.delete(k),
    });
    const edited = { ...DEFAULT_THRESHOLDS, bpmMinutes: DEFAULT_THRESHOLDS.bpmMinutes + 10 };
    writeThresholds(edited);
    // The edit applies for this page even though storage refused it.
    expect(readThresholds()).toEqual(edited);
    // Reset succeeds (removing an absent key) and the defaults are back.
    writeThresholds(null);
    expect(readThresholds()).toEqual(DEFAULT_THRESHOLDS);
    // And a later successful save is what's read.
    full = false;
    writeThresholds(edited);
    expect(readThresholds()).toEqual(edited);
  });
});
