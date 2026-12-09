import { describe, expect, it } from "vitest";
import {
  SEGMENT_SAMPLES,
  addWeight,
  SEGMENT_STRIDE,
  normalizeOverlap,
  overlapAdd,
  segmentOffsets,
  segmentWeight,
} from "@/lib/studio/separation";

describe("segmentOffsets", () => {
  it("starts a segment every stride until the end", () => {
    expect(segmentOffsets(100, 30)).toEqual([0, 30, 60, 90]);
    expect(segmentOffsets(90, 30)).toEqual([0, 30, 60]);
    expect(segmentOffsets(1, 30)).toEqual([0]);
    expect(segmentOffsets(0, 30)).toEqual([]);
  });

  it("covers every sample of a 3-minute track with 25% overlap", () => {
    const total = 180 * 44_100;
    const offsets = segmentOffsets(total);
    expect(SEGMENT_STRIDE).toBe(257_985);
    expect(offsets).toHaveLength(Math.ceil(total / SEGMENT_STRIDE));
    for (let i = 1; i < offsets.length; i++) {
      expect(offsets[i] - offsets[i - 1]).toBe(SEGMENT_STRIDE);
      expect(offsets[i - 1] + SEGMENT_SAMPLES).toBeGreaterThan(offsets[i]);
    }
  });
});

describe("segmentWeight", () => {
  it("is triangular, peaks at 1 and never reaches zero", () => {
    const w = segmentWeight(8);
    expect(Array.from(w)).toEqual([0.25, 0.5, 0.75, 1, 1, 0.75, 0.5, 0.25]);
    const odd = segmentWeight(5);
    expect(Math.min(...odd)).toBeGreaterThan(0);
    expect(Math.max(...odd)).toBe(1);
  });
});

describe("overlapAdd", () => {
  it("reconstructs the input exactly when every segment passes it through", () => {
    const total = 1000;
    const segment = 200;
    const stride = 150;
    const input = Float32Array.from({ length: total }, (_, i) => Math.sin(i / 7));
    const out = new Float32Array(total);
    const weights = new Float32Array(total);
    const weight = segmentWeight(segment);
    for (const offset of segmentOffsets(total, stride)) {
      const chunk = new Float32Array(segment);
      chunk.set(input.subarray(offset, offset + segment));
      overlapAdd(out, chunk, offset, weight);
      addWeight(weights, offset, weight);
    }
    normalizeOverlap(out, weights);
    for (let i = 0; i < total; i++) expect(out[i]).toBeCloseTo(input[i], 6);
  });

  it("ignores padding past the end of the track", () => {
    const out = new Float32Array(3);
    const weights = new Float32Array(3);
    const ones = Float32Array.from([1, 1, 1, 1, 1]);
    overlapAdd(out, ones, 1, ones);
    addWeight(weights, 1, ones);
    expect(Array.from(out)).toEqual([0, 1, 1]);
    expect(Array.from(weights)).toEqual([0, 1, 1]);
  });
});
