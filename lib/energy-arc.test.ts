import { describe, expect, it } from "vitest";
import {
  ARC_PAD_Y,
  BPM_AXIS_PADDING,
  MIN_BPM_AXIS_SPAN,
  PX_PER_TRACK,
  arcSlotWidth,
  bezierPath,
  bpmFromY,
  bpmTicks,
  computeYAxisRange,
  nodeX,
  scrollToReveal,
  yAt,
  focusTarget,
  stepFocus,
} from "@/lib/energy-arc";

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

describe("bpmTicks", () => {
  it("labels every BPM on a tight axis", () => {
    expect(bpmTicks(122, 127)).toEqual([122, 123, 124, 125, 126, 127]);
  });

  it("uses round steps and labels an axis end only where it has room", () => {
    expect(bpmTicks(118, 136)).toEqual([120, 125, 130, 135]);
    expect(bpmTicks(117, 135)).toEqual([117, 120, 125, 130, 135]);
    expect(bpmTicks(111, 136)).toEqual([111, 115, 120, 125, 130, 135]);
    expect(bpmTicks(86, 179)).toEqual([90, 100, 110, 120, 130, 140, 150, 160, 170, 179]);
  });
});

describe("scroll geometry", () => {
  it("gives each track a 160 px slot once the set outgrows the card", () => {
    expect(arcSlotWidth(8, 652)).toBe(PX_PER_TRACK);
    expect(arcSlotWidth(20, 652) * 20).toBe(3200);
  });

  it("widens the slots (whole px, never past the card) when the whole set fits", () => {
    expect(arcSlotWidth(4, 652)).toBe(163);
    expect(arcSlotWidth(3, 1000) * 3).toBeLessThanOrEqual(1000);
    expect(arcSlotWidth(0, 652)).toBe(PX_PER_TRACK);
  });

  it("centres every node in its slot, so the first and last are never clipped", () => {
    for (const count of [4, 6, 8, 20]) {
      const slot = arcSlotWidth(count, 652);
      const xs = Array.from({ length: count }, (_, i) => nodeX(i, slot));
      expect(xs[0]).toBe(slot / 2);
      expect(slot * count - xs[count - 1]).toBe(slot / 2);
      expect(slot / 2).toBeGreaterThanOrEqual(24 + 6); // half a 48 px cover + its hit padding
      expect(new Set(xs.slice(1).map((x, i) => x - xs[i])).size).toBe(1);
    }
  });

  it("scrolls as little as possible to show a track's whole slot", () => {
    const base = { slot: 160, trackCount: 20, visibleWidth: 600 };
    expect(scrollToReveal({ ...base, index: 2, scrollLeft: 0 })).toBe(0);
    expect(scrollToReveal({ ...base, index: 19, scrollLeft: 0 })).toBe(3200 - 600);
    expect(scrollToReveal({ ...base, index: 5, scrollLeft: 0 })).toBe(960 - 600);
    expect(scrollToReveal({ ...base, index: 3, scrollLeft: 1000 })).toBe(480);
    expect(scrollToReveal({ ...base, index: 8, scrollLeft: 1000 })).toBe(1000);
    expect(scrollToReveal({ ...base, trackCount: 3, index: 2, scrollLeft: 0 })).toBe(0);
  });
});

describe("yAt / bpmFromY", () => {
  it("maps the axis onto the plot between the paddings and back", () => {
    expect(yAt(136, 118, 136, 420)).toBe(ARC_PAD_Y);
    expect(yAt(118, 118, 136, 420)).toBe(420 - ARC_PAD_Y);
    for (const bpm of [118, 122, 127, 136]) expect(bpmFromY(yAt(bpm, 118, 136, 420), 118, 136, 420)).toBe(bpm);
  });

  it("clamps a drag past either end to the axis", () => {
    expect(bpmFromY(-50, 118, 136, 420)).toBe(136);
    expect(bpmFromY(900, 118, 136, 420)).toBe(118);
  });
});

describe("bezierPath", () => {
  it("runs from node to node with flat tangents", () => {
    expect(bezierPath(80, 300, 240, 200)).toBe("M 80 300 C 152 300, 168 200, 240 200");
  });
});

describe("keyboard focus among drawn nodes", () => {
  // Tracks 0 and 3 have no BPM, so no node.
  const drawn = [1, 2, 4];

  it("rests on a drawn node: the wanted one, else the nearest, none when nothing is drawn", () => {
    expect(focusTarget(drawn, 0)).toBe(1);
    expect(focusTarget(drawn, 2)).toBe(2);
    expect(focusTarget(drawn, 3)).toBe(2);
    expect(focusTarget([], 0)).toBeNull();
  });

  it("arrows skip the tracks without a node, and stop at the ends", () => {
    expect(stepFocus(drawn, 2, 1)).toBe(4);
    expect(stepFocus(drawn, 4, 1)).toBe(4);
    expect(stepFocus(drawn, 1, -1)).toBe(1);
    expect(stepFocus(drawn, 4, -1)).toBe(2);
  });
});
