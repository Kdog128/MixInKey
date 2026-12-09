import { describe, expect, it } from "vitest";
import { BPM_AXIS_PADDING, MIN_BPM_AXIS_SPAN, computeYAxisRange } from "@/lib/energy-arc";

describe("computeYAxisRange", () => {
  it("gives the bug log's 122–127 set about 118–136, not 112–146", () => {
    expect(computeYAxisRange(122, 127)).toEqual({ yMin: 118, yMax: 136 });
  });

  it("pads both ends of a wide set by BPM_AXIS_PADDING", () => {
    expect(computeYAxisRange(110, 140)).toEqual({ yMin: 110 - BPM_AXIS_PADDING, yMax: 140 + BPM_AXIS_PADDING });
  });

  it("keeps at least MIN_BPM_AXIS_SPAN, adding the room above the set", () => {
    for (const [lo, hi] of [[124, 124], [121, 128], [122, 127], [126, 126.4]]) {
      const { yMin, yMax } = computeYAxisRange(lo, hi);
      expect(yMax - yMin).toBeGreaterThanOrEqual(MIN_BPM_AXIS_SPAN);
      expect(yMin).toBe(Math.floor(lo - BPM_AXIS_PADDING));
      expect(yMax).toBeGreaterThanOrEqual(hi + BPM_AXIS_PADDING);
    }
    expect(computeYAxisRange(124, 124)).toEqual({ yMin: 120, yMax: 138 });
  });

  it("returns whole BPM that contain fractional tempos", () => {
    expect(computeYAxisRange(121.6, 140.2)).toEqual({ yMin: 117, yMax: 145 });
  });

  it("never goes below 1 BPM and accepts the ends in either order", () => {
    expect(computeYAxisRange(2, 3)).toEqual({ yMin: 1, yMax: 19 });
    expect(computeYAxisRange(127, 122)).toEqual(computeYAxisRange(122, 127));
  });

  it("keeps every track inside the padded axis for the planner's 4 / 8 / 20 track sets", () => {
    for (const [lo, hi] of [[122, 127], [121, 128], [115, 132]]) {
      const { yMin, yMax } = computeYAxisRange(lo, hi);
      expect(lo - yMin).toBeGreaterThanOrEqual(BPM_AXIS_PADDING);
      expect(yMax - hi).toBeGreaterThanOrEqual(BPM_AXIS_PADDING);
      expect(yMax - yMin).toBeLessThan(hi - lo + 2 * BPM_AXIS_PADDING + MIN_BPM_AXIS_SPAN);
    }
  });
});
