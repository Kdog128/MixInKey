import { describe, expect, it } from "vitest";
import {
  ARC_LINE_MODES,
  COOL_TO_WARM,
  PHASE_COLORS,
  TONE_COLORS,
  arcPhases,
  coolToWarm,
  energyLevels,
  lineColors,
  nodeRing,
} from "@/lib/arc-colors";
import { mixBadge, type MixBadgeTone } from "@/lib/mix-badges";

const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

describe("cool → warm", () => {
  it("runs blue → violet → fuchsia → orange and clamps outside 0–1", () => {
    expect(coolToWarm(0)).toBe(COOL_TO_WARM[0]);
    expect(coolToWarm(1 / 3)).toBe(COOL_TO_WARM[1]);
    expect(coolToWarm(2 / 3)).toBe(COOL_TO_WARM[2]);
    expect(coolToWarm(1)).toBe(COOL_TO_WARM[3]);
    expect(coolToWarm(-2)).toBe(COOL_TO_WARM[0]);
    expect(coolToWarm(7)).toBe(COOL_TO_WARM[3]);
    expect(coolToWarm(Number.NaN)).toBe(COOL_TO_WARM[0]);
  });

  it("gets warmer (more red, less blue) as energy builds", () => {
    const steps = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => rgb(coolToWarm(t)));
    for (let i = 1; i < steps.length; i++) expect(steps[i][0]).toBeGreaterThan(steps[i - 1][0]);
    expect(steps[5][2]).toBeLessThan(steps[0][2]);
  });

  it("measures each track against the set: slowest 0, fastest 1, one tempo 0.5, no BPM null", () => {
    expect(energyLevels([120, 124, 128])).toEqual([0, 0.5, 1]);
    expect(energyLevels([124, 124])).toEqual([0.5, 0.5]);
    expect(energyLevels([120, null, 130])).toEqual([0, null, 1]);
    expect(energyLevels([null, null])).toEqual([null, null]);
  });
});

describe("colour language: building, peak, comedown", () => {
  it("colours building blue, the peak red and the comedown purple", () => {
    expect(PHASE_COLORS).toEqual({ building: "#3b82f6", peak: "#ef4444", comedown: "#a855f7" });
  });

  it("finds the peak from the first to the last track near the top tempo", () => {
    // The planner's 20-track night: deep house up to a UK garage peak, then down.
    const night = [118, 119, 120, 121, 122, 123, 124, 124, 125, 126, 127, 128, 129, 130, 131, 132, 130, 130, 122, 115];
    const phases = arcPhases(night);
    expect(phases.slice(0, 11).every((p) => p === "building")).toBe(true);
    expect(phases.slice(11, 18).every((p) => p === "peak")).toBe(true);
    expect(phases.slice(18)).toEqual(["comedown", "comedown"]);
  });

  it("keeps a dip between two peaks inside the peak", () => {
    expect(arcPhases([120, 128, 122, 128, 118])).toEqual(["building", "peak", "peak", "peak", "comedown"]);
  });

  it("ends on the peak when the set never comes down, and has no peak when the tempo barely moves", () => {
    expect(arcPhases([121, 122, 123, 124, 124, 126, 127, 128])).toEqual([
      "building", "building", "building", "building", "building", "building", "peak", "peak",
    ]);
    expect(arcPhases([124, 125, 124])).toEqual(["building", "building", "building"]);
    expect(arcPhases([null, null])).toEqual(["building", "building"]);
  });

  it("places tracks without a BPM by their position", () => {
    expect(arcPhases([120, null, 130, null, 120])).toEqual(["building", "building", "peak", "comedown", "comedown"]);
  });
});

describe("lineColors", () => {
  it("gives one colour per track in either mode", () => {
    const bpms = [120, 126, 132, 124];
    expect(lineColors(bpms, "energy")).toEqual([coolToWarm(0), coolToWarm(0.5), coolToWarm(1), coolToWarm(1 / 3)]);
    expect(lineColors(bpms, "phases")).toEqual([PHASE_COLORS.building, PHASE_COLORS.building, PHASE_COLORS.peak, PHASE_COLORS.comedown]);
    expect(ARC_LINE_MODES.map((m) => m.id)).toEqual(["energy", "phases"]);
  });
});

describe("node rings", () => {
  const ring = (from: [number, string], to: [number, string]) => {
    const badge = mixBadge({ bpm: from[0], camelot: from[1] }, { bpm: to[0], camelot: to[1] });
    return badge ? TONE_COLORS[badge.tone] : null;
  };

  it("takes the colour of the outgoing mix badge's tone", () => {
    expect(ring([124, "8A"], [125, "9A"])).toBe(TONE_COLORS.good); // Smooth Mix
    expect(ring([124, "8A"], [128, "9B"])).toBe(TONE_COLORS.ok); // Energy Push
    expect(ring([128, "8A"], [120, "8A"])).toBe(TONE_COLORS.caution); // Energy Drop
    expect(ring([124, "8A"], [124, "3A"])).toBe(TONE_COLORS.hard); // clash
    expect(ring([124, "8A"], [124, "zz"])).toBeNull();
  });

  it("uses four distinct ring colours", () => {
    const tones = Object.keys(TONE_COLORS) as MixBadgeTone[];
    expect(new Set(tones.map((t) => TONE_COLORS[t])).size).toBe(4);
  });
});

describe("nodeRing", () => {
  // A colour CSS accepts: #rgb/#rgba/#rrggbb/#rrggbbaa, or rgba(...). "rgba(...)66" is none of them.
  const valid = (c: string) => /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c) || /^rgba?\([^)]*\)$/.test(c);

  it("gives every node a valid ring and glow, the last node (no transition) included", () => {
    for (const tone of ["good", "ok", "caution", "hard", null] as const) {
      const { ring, glow } = nodeRing(tone);
      expect(valid(ring), `${tone} ring ${ring}`).toBe(true);
      expect(valid(glow), `${tone} glow ${glow}`).toBe(true);
    }
  });
});
