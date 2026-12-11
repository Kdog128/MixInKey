import { afterEach, describe, expect, it, vi } from "vitest";
import { readVisuals, writeVisuals } from "@/components/visualizer/use-perform-visuals";

afterEach(() => vi.unstubAllGlobals());

describe("the stored visuals choice", () => {
  it("shows a write that succeeds after a failed one, even when it stores the same text as before", () => {
    const stored = new Map<string, string>();
    let full = false;
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (full) throw new DOMException("Full", "QuotaExceededError");
        stored.set(key, value);
      },
    });
    writeVisuals({ showTrack: true });
    expect(readVisuals().showTrack).toBe(true);

    // Storage full: the change holds in memory.
    full = true;
    writeVisuals({ showTrack: false });
    expect(readVisuals().showTrack).toBe(false);

    // Storage back: writing the stored text again shows it, not the failed write's choice.
    full = false;
    writeVisuals({ showTrack: true });
    expect(readVisuals().showTrack).toBe(true);
  });
});
