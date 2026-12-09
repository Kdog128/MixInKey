import { describe, expect, it } from "vitest";
import { dimAlpha, FLASH_DELTA, FlashGuard, FlashLimiter, frameRegions, relativeLuminance, SAFE_FLASHES_PER_SECOND } from "@/lib/visualizer/safety";

/** A seeded PRNG: the same adversary every run. */
function rand(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * An independent flash counter (not the limiter's code): walks the shown
 * luminance, marks every change of at least `FLASH_DELTA` against the last
 * extreme in the other direction, and returns the most flashes — pairs of
 * opposing changes — that complete inside any 1 s window.
 */
function maxFlashesPerSecond(series: { at: number; lum: number }[]): number {
  const transitions: number[] = [];
  let dir: "up" | "down" | null = null;
  let lo = series[0]?.lum ?? 0;
  let hi = lo;
  for (const { at, lum } of series) {
    if (dir !== "up" && lum - lo >= FLASH_DELTA - 1e-12) {
      dir = "up";
      hi = lum;
      transitions.push(at);
    } else if (dir !== "down" && hi - lum >= FLASH_DELTA - 1e-12) {
      dir = "down";
      lo = lum;
      transitions.push(at);
    } else if (dir === "up") hi = Math.max(hi, lum);
    else if (dir === "down") lo = Math.min(lo, lum);
    else {
      lo = Math.min(lo, lum);
      hi = Math.max(hi, lum);
    }
  }
  let best = 0;
  for (let i = 0; i < transitions.length; i++) {
    const inWindow = transitions.filter((t) => t >= transitions[i] && t - transitions[i] < 1000).length;
    // A flash is a pair: n transitions make at most ceil(n / 2) flashes (counting a half-finished one, to be strict).
    best = Math.max(best, Math.ceil(inWindow / 2));
  }
  return best;
}

/** Runs `wanted(at)` through one guard region at a jittered frame rate; returns what was shown. */
function run(wanted: (at: number, i: number) => number, { seconds = 30, seed = 1, minFps = 30, maxFps = 144 } = {}) {
  const guard = new FlashGuard();
  const r = rand(seed);
  const shown: { at: number; lum: number }[] = [];
  let i = 0;
  for (let at = 0; at < seconds * 1000; at += 1000 / (minFps + r() * (maxFps - minFps)), i++) {
    const w = wanted(at, i);
    shown.push({ at, lum: w * guard.gain([w], at) });
  }
  return { shown, stats: guard.stats };
}

describe("photosensitivity limiter: never more than 3 flashes a second", () => {
  const adversaries: [string, (at: number, i: number, r: () => number) => number][] = [
    ["black/white every frame", (_at, i) => (i % 2 ? 1 : 0)],
    ["random black/white", (_at, _i, r) => (r() < 0.5 ? 0 : 1)],
    ["random levels", (_at, _i, r) => r()],
    ["small flickers just over the threshold", (_at, i) => 0.4 + (i % 2 ? 0.11 : 0)],
    ...[2.9, 3.1, 4, 5, 8, 12, 15, 20, 30].map((hz): [string, (at: number) => number] => [`${hz} Hz square wave`, (at) => (Math.floor((at / 1000) * hz * 2) % 2 ? 1 : 0.02)]),
    ["beat pulses with 16th-note strobes on top", (at) => (Math.floor(at / 117) % 2 ? 0.9 : 0.05)],
  ];

  for (const [name, wanted] of adversaries) {
    it(`${name}: ≤ ${SAFE_FLASHES_PER_SECOND}/s on screen`, () => {
      for (const seed of [1, 2, 3]) {
        const r = rand(seed * 101);
        const { shown, stats } = run((at, i) => wanted(at, i, r), { seed });
        expect(maxFlashesPerSecond(shown)).toBeLessThanOrEqual(SAFE_FLASHES_PER_SECOND);
        expect(stats.maxFlashesPerSecond).toBeLessThanOrEqual(SAFE_FLASHES_PER_SECOND);
      }
    });
  }

  it("leaves a 128 BPM beat pulse alone (about 2 flashes a second)", () => {
    const period = 60000 / 128;
    const { shown, stats } = run((at) => 0.08 + 0.6 * Math.exp(-((at % period) / period) * 6), { seconds: 20 });
    expect(stats.limited).toBe(0);
    expect(maxFlashesPerSecond(shown)).toBeLessThanOrEqual(3);
  });

  it("doesn't count slow fades and keeps steady brightness as is", () => {
    const { stats } = run((at) => 0.5 + 0.45 * Math.sin((2 * Math.PI * at) / 4000));
    expect(stats.limited).toBe(0);
    expect(run(() => 0.7).stats.limited).toBe(0);
  });

  it("holds a region just under a flash when over budget, and lets it go when a rise leaves the window", () => {
    const limiter = new FlashLimiter();
    let at = 0;
    const step = (lum: number) => {
      const shown = limiter.peek(lum, at);
      limiter.commit(shown, at);
      at += 50;
      return shown;
    };
    step(0);
    for (let k = 0; k < 3; k++) {
      expect(step(1)).toBe(1);
      expect(step(0)).toBe(0);
    }
    // A fourth flash inside the second: held at 0 + 95% of the delta.
    expect(step(1)).toBeCloseTo(FLASH_DELTA * 0.95);
    // Changes at 50…300 ms; from 1300 ms the window has room again.
    at = 1300;
    expect(step(1)).toBe(1);
  });

  it("a flash in one region dims the whole frame", () => {
    const guard = new FlashGuard();
    let gains: number[] = [];
    for (let i = 0; i < 60; i++) {
      const corner = i % 2 ? 1 : 0;
      gains = [...gains, guard.gain([corner, 0.3, 0.3, 0.3], i * (1000 / 60))];
    }
    expect(Math.min(...gains)).toBeLessThan(1);
    expect(guard.stats.maxFlashesPerSecond).toBeLessThanOrEqual(3);
  });
});

describe("luminance plumbing", () => {
  it("relative luminance follows WCAG", () => {
    expect(relativeLuminance(255, 255, 255)).toBeCloseTo(1);
    expect(relativeLuminance(0, 0, 0)).toBe(0);
    expect(relativeLuminance(255, 0, 0)).toBeCloseTo(0.2126);
    expect(relativeLuminance(128, 128, 128)).toBeCloseTo(0.2158, 3);
  });

  it("averages a frame per region", () => {
    // 8 × 3 image, left half white, right half black: 4 columns × 3 rows.
    const w = 8;
    const h = 3;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w / 2; x++) rgba.set([255, 255, 255, 255], (y * w + x) * 4);
    const regions = frameRegions(rgba, w, h);
    expect(regions).toHaveLength(12);
    for (let row = 0; row < 3; row++) {
      expect(regions.slice(row * 4, row * 4 + 4).map((l) => Math.round(l))).toEqual([1, 1, 0, 0]);
    }
  });

  it("overlay opacity for a gain undoes the 2.2 gamma", () => {
    expect(dimAlpha(1)).toBe(0);
    expect(dimAlpha(0)).toBe(1);
    expect((1 - dimAlpha(0.25)) ** 2.2).toBeCloseTo(0.25);
  });
});
