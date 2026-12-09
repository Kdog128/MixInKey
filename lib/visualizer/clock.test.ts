import { describe, expect, it } from "vitest";
import { beatIndex, beatPulse, clockPhase, DEFAULT_BPM, normalizeBpm, resync, tapClock, trackClock } from "@/lib/visualizer/clock";

describe("BPM clock", () => {
  it("is the track's BPM from its start; no BPM is house's 124", () => {
    expect(trackClock(128, 5000)).toEqual({ bpm: 128, origin: 5000 });
    expect(trackClock(null, 5000).bpm).toBe(DEFAULT_BPM);
  });

  it("folds half and double time into 70–180", () => {
    expect(normalizeBpm(62)).toBe(124);
    expect(normalizeBpm(256)).toBe(128);
    expect(normalizeBpm(0)).toBe(DEFAULT_BPM);
    expect(normalizeBpm(Number.NaN)).toBe(DEFAULT_BPM);
  });

  it("reads phase and beat count from epoch time, before the origin too", () => {
    const clock = { bpm: 120, origin: 1000 };
    expect(clockPhase(clock, 1000)).toBe(0);
    expect(clockPhase(clock, 1250)).toBeCloseTo(0.5);
    expect(beatIndex(clock, 2600)).toBe(3);
    expect(clockPhase(clock, 750)).toBeCloseTo(0.5);
    expect(beatIndex(clock, 750)).toBe(-1);
  });

  it("a tap moves the phase onto it by the smallest shift and keeps the tempo", () => {
    const clock = { bpm: 120, origin: 0 };
    // Tapped 100 ms late on a beat: origin forward 100 ms.
    expect(resync(clock, 2100)).toEqual({ bpm: 120, origin: 100 });
    // Tapped 100 ms early: origin back 100 ms, not forward 400.
    expect(resync(clock, 1900)).toEqual({ bpm: 120, origin: -100 });
    expect(clockPhase(resync(clock, 1234), 1234)).toBeCloseTo(0, 9);
  });

  it("steady taps set the tempo; a couple of taps only the phase", () => {
    const clock = { bpm: 120, origin: 0 };
    const steady = Array.from({ length: 8 }, (_, i) => 10_000 + i * (60000 / 126));
    const tapped = tapClock(clock, steady);
    expect(tapped.bpm).toBeCloseTo(126, 1);
    expect(clockPhase(tapped, steady[7])).toBeCloseTo(0, 6);

    const two = tapClock(clock, [10_000, 10_480]);
    expect(two.bpm).toBe(120);
    expect(clockPhase(two, 10_480)).toBeCloseTo(0, 6);
    expect(tapClock(clock, [])).toBe(clock);
  });

  it("pulse peaks on the beat and decays", () => {
    expect(beatPulse(0)).toBe(1);
    expect(beatPulse(0.5)).toBeLessThan(beatPulse(0.1));
    expect(beatPulse(0.5, 12)).toBeLessThan(beatPulse(0.5, 4));
  });
});
