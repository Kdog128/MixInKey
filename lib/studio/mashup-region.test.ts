import { describe, expect, it } from "vitest";
import { barsOnB, tempoMatch, vocalRegion } from "@/lib/studio/mashup";

const gridB = { bpm: 128, offset: 0 };
const placement = { vocalStart: 0, bars: 8, landing: 16, nudgeMs: 0 };

describe("where the placed vocal plays on B", () => {
  it("counts the stretched vocal in B's bars: twice as many at double time, half at half time", () => {
    expect(tempoMatch(64, 128).mode).toBe("double");
    expect(barsOnB(8, "double")).toBe(16);
    expect(barsOnB(8, "half")).toBe(4);
    expect(barsOnB(8, "straight")).toBe(8);
  });

  it("previews the whole vocal the export includes, double time and nudge included, within B", () => {
    expect(vocalRegion(placement, "straight", gridB, 128)).toEqual({ from: 16, to: 24 });
    // 8 bars of a 64 BPM vocal at double time over 128 BPM fill 16 of B's bars, not 8.
    expect(vocalRegion(placement, "double", gridB, 128)).toEqual({ from: 16, to: 32 });
    expect(vocalRegion(placement, "half", gridB, 128)).toEqual({ from: 16, to: 20 });
    // Nudged later by half a bar (937.5 ms at 128 BPM): the tail runs into the next bar.
    expect(vocalRegion({ ...placement, nudgeMs: 937.5 }, "straight", gridB, 128)).toEqual({ from: 16, to: 25 });
    expect(vocalRegion(placement, "double", gridB, 20)).toEqual({ from: 16, to: 20 });
  });
});
