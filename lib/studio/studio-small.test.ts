import { afterEach, describe, expect, it, vi } from "vitest";
import { saveStatus } from "@/lib/rmx/status";
import { minutesSeconds } from "@/lib/studio/naming";
import { playsDeck } from "@/lib/studio/use-preview";

afterEach(() => vi.unstubAllGlobals());

describe("minutesSeconds", () => {
  it("rounds to whole seconds before splitting, so nothing reads x:60", () => {
    expect(minutesSeconds(239.6)).toBe("4:00");
    // 32 bars at 129 BPM.
    expect(minutesSeconds(32 * (240 / 129))).toBe("1:00");
    expect(minutesSeconds(65.2)).toBe("1:05");
    expect(minutesSeconds(0)).toBe("0:00");
  });
});

describe("playsDeck", () => {
  it("recognises the deck's full track and its stems, and only that deck's", () => {
    expect(playsDeck("Track A:full", "Track A")).toBe(true);
    expect(playsDeck("Track A:vocals", "Track A")).toBe(true);
    expect(playsDeck("Track B:full", "Track A")).toBe(false);
    expect(playsDeck(null, "Track A")).toBe(false);
  });
});

describe("saveStatus", () => {
  it("doesn't throw when storage is full, so Done / Dismiss / Restore still take effect", () => {
    vi.stubGlobal("localStorage", {
      setItem: () => {
        throw new DOMException("quota", "QuotaExceededError");
      },
    });
    expect(() => saveStatus({ "extend-1": "done" })).not.toThrow();
  });
});
