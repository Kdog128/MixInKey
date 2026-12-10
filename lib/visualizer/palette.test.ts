import { describe, expect, it } from "vitest";
import { PHASE_COLORS } from "@/lib/arc-colors";
import { artworkPalette, blendPalette, energyPalette, hexToRgb, intensity, mix, setEnergy } from "@/lib/visualizer/palette";
import { DEFAULT_VISUALIZER, parseVisualizerSettings } from "@/lib/visualizer/settings";

const warmth = (hex: string) => {
  const [r, , b] = hexToRgb(hex);
  return r - b;
};

describe("energy curve → palette and intensity", () => {
  // A slow-burn set: 120 → 130 BPM peak → 122 comedown.
  const bpms = [120, 122, 124, 127, 130, 129, 125, 122];

  it("reads the playing track's energy and phase from the plan", () => {
    expect(setEnergy(bpms, 0)).toEqual({ energy: 0, phase: "building" });
    expect(setEnergy(bpms, 4)).toEqual({ energy: 1, phase: "peak" });
    expect(setEnergy(bpms, 7).phase).toBe("comedown");
    expect(setEnergy(bpms, null)).toEqual({ energy: 0.25, phase: "building" });
    expect(setEnergy([], 0).phase).toBe("building");
  });

  it("is cool blue in the warm-up, hot red at the peak and purple on the comedown (the planner's colours)", () => {
    const warmUp = energyPalette(setEnergy(bpms, 0).energy, "building");
    const peak = energyPalette(setEnergy(bpms, 4).energy, "peak");
    const comedown = energyPalette(setEnergy(bpms, 7).energy, "comedown");
    expect(warmUp.primary).toBe(PHASE_COLORS.building);
    expect(peak.primary).toBe(PHASE_COLORS.peak);
    expect(comedown.primary).toBe(PHASE_COLORS.comedown);
    expect(warmth(peak.secondary)).toBeGreaterThan(warmth(warmUp.secondary));
    for (const p of [warmUp, peak, comedown]) expect(Math.max(...hexToRgb(p.background))).toBeLessThan(60);
  });

  it("intensity rises with energy, peaks at the peak and turns down for reduced motion and safe mode", () => {
    const calm = intensity(0, "building", { safe: false });
    const peak = intensity(1, "peak", { safe: false });
    expect(calm).toBeCloseTo(0.35);
    expect(peak).toBe(1);
    expect(intensity(0.5, "building", { safe: false })).toBeGreaterThan(calm);
    expect(intensity(1, "peak", { reducedMotion: true, safe: false })).toBeCloseTo(0.4);
    expect(intensity(1, "peak")).toBeCloseTo(0.85);
    expect(intensity(5, "peak", { safe: false })).toBe(1);
  });
});

describe("artwork palette", () => {
  /** `n` pixels of each colour, RGBA. */
  const pixels = (...runs: [number, [number, number, number]][]) =>
    Uint8ClampedArray.from(runs.flatMap(([n, rgb]) => Array.from({ length: n }, () => [...rgb, 255]).flat()));

  it("ranks vivid colours by area, puts grey after them and leaves near-black out", () => {
    const palette = artworkPalette(pixels([500, [5, 5, 8]], [300, [230, 40, 60]], [150, [40, 90, 230]], [200, [128, 128, 128]]));
    expect(palette).toEqual(["#e6283c", "#285ae6", "#808080"]);
  });

  it("keeps the colours distinct and skips transparent pixels", () => {
    const palette = artworkPalette(pixels([100, [200, 30, 30]], [100, [205, 32, 30]], [50, [30, 200, 30]]));
    expect(palette).toHaveLength(2);
    const clear = Uint8ClampedArray.from([255, 0, 0, 0, 255, 0, 0, 0]);
    expect(artworkPalette(clear)).toEqual([]);
  });

  it("leans the cover toward the phase, or is the phase palette alone without a cover", () => {
    const phase = energyPalette(1, "peak");
    expect(blendPalette([], phase)).toEqual([phase.primary, phase.secondary, phase.accent]);
    expect(blendPalette(["#00ff00"], phase, 0)).toEqual(["#00ff00"]);
    expect(blendPalette(["#00ff00"], phase, 0.5)[0]).toBe(mix("#00ff00", phase.primary, 0.5));
  });
});

describe("visualizer settings", () => {
  it("defaults to the Camelot ring on the BPM clock with safe mode on", () => {
    expect(DEFAULT_VISUALIZER).toEqual({ preset: "wheel", source: "clock", deviceId: null, safe: true });
    expect(parseVisualizerSettings(null)).toEqual(DEFAULT_VISUALIZER);
  });

  it("keeps known values and falls back on the rest; only an explicit false turns safe mode off", () => {
    expect(parseVisualizerSettings({ preset: "tunnel", source: "mic", deviceId: "abc", safe: false })).toEqual({ preset: "tunnel", source: "mic", deviceId: "abc", safe: false });
    expect(parseVisualizerSettings({ preset: "laser", source: "radio", deviceId: 4, safe: "no" })).toEqual(DEFAULT_VISUALIZER);
  });
});
