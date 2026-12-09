import { describe, expect, it } from "vitest";
import { addTap, compareTempo, MAX_TAPS, TAP_RESET_MS, tapTempo } from "@/lib/tap-tempo";

/** Taps at a steady tempo from `start`, with an optional per-tap jitter (ms). */
const steady = (bpm: number, n: number, jitter: (i: number) => number = () => 0, start = 1000) =>
  Array.from({ length: n }, (_, i) => start + i * (60000 / bpm) + jitter(i));

const tapAll = (times: number[]) => times.reduce<number[]>((taps, t) => addTap(taps, t), []);

describe("addTap", () => {
  it("starts a new run after a pause or a clock that went backwards", () => {
    expect(addTap([1000, 1500], 1500 + TAP_RESET_MS + 1)).toEqual([1500 + TAP_RESET_MS + 1]);
    expect(addTap([1000, 1500], 1400)).toEqual([1400]);
    expect(addTap([1000, 1500], 2000)).toEqual([1000, 1500, 2000]);
  });

  it("keeps only the most recent taps", () => {
    const taps = tapAll(steady(124, MAX_TAPS + 10));
    expect(taps).toHaveLength(MAX_TAPS);
    expect(taps[0]).toBeCloseTo(1000 + 10 * (60000 / 124));
  });
});

describe("tapTempo", () => {
  it("needs two taps", () => {
    expect(tapTempo([])).toEqual({ bpm: null, taps: 0, rejected: 0, stable: false });
    expect(tapTempo([1000]).bpm).toBeNull();
    expect(tapTempo([1000, 1500]).bpm).toBe(120);
  });

  it("averages steady taps and becomes stable after six agreeing taps", () => {
    expect(tapTempo(steady(124, 5))).toMatchObject({ bpm: 124, stable: false });
    expect(tapTempo(steady(124, 6))).toMatchObject({ bpm: 124, stable: true, rejected: 0 });
  });

  it("is close with a human's jitter", () => {
    const result = tapTempo(steady(128, 12, (i) => [8, -6, 3, -9, 5, 0][i % 6]));
    expect(result.bpm).toBeGreaterThan(127);
    expect(result.bpm).toBeLessThan(129);
    expect(result.stable).toBe(true);
  });

  it("drops a missed beat and a doubled tap as outliers", () => {
    const beat = 60000 / 122;
    const taps = [0, 1, 2, 3, 5, 6, 7].map((n) => 1000 + n * beat); // beat 4 missed
    taps.splice(3, 0, 1000 + 2.5 * beat); // a stray tap between 2 and 3
    const result = tapTempo(taps);
    expect(result.bpm).toBe(122);
    expect(result.rejected).toBe(3);
  });

  it("isn't stable while the taps disagree", () => {
    expect(tapTempo([0, 500, 1000, 1400, 1950, 2400, 2900]).stable).toBe(false);
  });
});

describe("compareTempo", () => {
  it.each([
    [124, 124, "match", null],
    [123.2, 124, "match", null],
    [62, 124, "half", 124],
    [61.6, 123, "half", 123.2],
    [248, 124, "double", 124],
    [131, 124, "off", null],
  ] as const)("tapped %s against listed %s → %s", (tapped, listed, relation, suggestion) => {
    expect(compareTempo(tapped, listed)).toEqual({ relation, suggestion });
  });

  it("has nothing to compare without a listed BPM", () => {
    expect(compareTempo(124, null)).toEqual({ relation: null, suggestion: null });
    expect(compareTempo(124, 0)).toEqual({ relation: null, suggestion: null });
  });
});
