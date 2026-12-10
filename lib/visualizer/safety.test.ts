import { describe, expect, it } from "vitest";
import { FLASH_DELTA, FlashGuard, FlashLimiter, redFlashSignal, relativeLuminance, SAFE_FLASHES_PER_SECOND } from "@/lib/visualizer/safety";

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
function transitionTimes(series: { at: number; lum: number; marked?: boolean }[], delta = FLASH_DELTA): number[] {
  // `marked` (default true): a change counts only when either end is marked (WCAG's red flashes need a saturated red at one end).
  // Extremes are kept over all values and over marked ones, so a change is measured from whichever end can count it.
  const transitions: number[] = [];
  let dir: "up" | "down" | null = null;
  const fresh = () => ({ lo: Infinity, markedLo: Infinity, hi: -Infinity, markedHi: -Infinity });
  let e = fresh();
  for (const { at, lum, marked = true } of series) {
    const rises = lum - (marked ? e.lo : e.markedLo) >= delta - 1e-12;
    const falls = (marked ? e.hi : e.markedHi) - lum >= delta - 1e-12;
    if (dir !== "up" && rises) {
      dir = "up";
      e = { ...e, hi: lum, markedHi: marked ? lum : -Infinity };
      transitions.push(at);
    } else if (dir !== "down" && falls) {
      dir = "down";
      e = { ...e, lo: lum, markedLo: marked ? lum : Infinity };
      transitions.push(at);
    } else {
      if (dir !== "up") e = { ...e, lo: Math.min(e.lo, lum), markedLo: marked ? Math.min(e.markedLo, lum) : e.markedLo };
      if (dir !== "down") e = { ...e, hi: Math.max(e.hi, lum), markedHi: marked ? Math.max(e.markedHi, lum) : e.markedHi };
    }
  }
  return transitions;
}

function maxFlashesPerSecond(series: { at: number; lum: number; marked?: boolean }[], delta = FLASH_DELTA): number {
  const transitions = transitionTimes(series, delta);
  let best = 0;
  for (let i = 0; i < transitions.length; i++) {
    const inWindow = transitions.filter((t) => t >= transitions[i] && t - transitions[i] < 1000).length;
    // A flash is a pair: n transitions make at most ceil(n / 2) flashes (counting a half-finished one, to be strict).
    best = Math.max(best, Math.ceil(inWindow / 2));
  }
  return best;
}

/** The sRGB grey (0–255, fractional) whose relative luminance is `lum`. */
const greyFor = (lum: number) => 255 * (lum <= 0.0031308 ? lum * 12.92 : 1.055 * lum ** (1 / 2.4) - 0.055);

/** WCAG's red flash measure of a shown colour, independently: (R − G − B) × 320 in linear light, marked when a saturated red. */
function wcagRed({ at, rgb: [r, g, b] }: { at: number; rgb: readonly [number, number, number] }) {
  const lin = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  return { at, lum: (R - G - B) * 320, marked: R > 0 && R / (R + G + B) >= 0.8 };
}

/** A `width` × `height` probe, one RGBA colour per pixel. */
function probe(width: number, height: number, colour: (x: number, y: number) => readonly [number, number, number]): number[] {
  const rgba: number[] = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rgba.push(...colour(x, y), 255);
  return rgba;
}

/** What a pixel shows under the overlay `alpha` returned for its frame: its sRGB values scaled by 1 − alpha. */
const scaled = ([r, g, b]: readonly [number, number, number], alpha: number) => [r * (1 - alpha), g * (1 - alpha), b * (1 - alpha)] as const;

/** Runs `wanted(at)` as a uniform grey screen through a guard at a jittered frame rate; returns the luminance actually shown. */
function run(wanted: (at: number, i: number) => number, { seconds = 30, seed = 1, minFps = 30, maxFps = 144 } = {}) {
  const guard = new FlashGuard();
  const r = rand(seed);
  const shown: { at: number; lum: number }[] = [];
  let i = 0;
  for (let at = 0; at < seconds * 1000; at += 1000 / (minFps + r() * (maxFps - minFps)), i++) {
    const v = greyFor(wanted(at, i));
    const alpha = guard.dim(probe(4, 3, () => [v, v, v]), 4, 3, at);
    shown.push({ at, lum: relativeLuminance(...scaled([v, v, v], alpha)) });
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
    let alphas: number[] = [];
    for (let i = 0; i < 60; i++) {
      const corner = i % 2 ? 255 : 0;
      alphas = [...alphas, guard.dim(probe(4, 3, (x, y) => (x === 0 && y === 0 ? [corner, corner, corner] : [150, 150, 150])), 4, 3, i * (1000 / 60))];
    }
    expect(Math.max(...alphas)).toBeGreaterThan(0);
    expect(guard.stats.maxFlashesPerSecond).toBeLessThanOrEqual(3);
  });

  /** Runs frames of a 16 × 9 probe through a guard at 60 fps; returns each pixel's shown colours over time. */
  function runFrames(colour: (x: number, y: number, i: number) => readonly [number, number, number], seconds = 10) {
    const guard = new FlashGuard();
    const pixels: { at: number; rgb: readonly [number, number, number] }[][] = Array.from({ length: 16 * 9 }, () => []);
    for (let i = 0; i < seconds * 60; i++) {
      const at = i * (1000 / 60);
      const alpha = guard.dim(probe(16, 9, (x, y) => colour(x, y, i)), 16, 9, at);
      for (let y = 0; y < 9; y++) for (let x = 0; x < 16; x++) pixels[y * 16 + x].push({ at, rgb: scaled(colour(x, y, i), alpha) });
    }
    return { pixels, stats: guard.stats };
  }

  it("inverting stripes, whose region means never change, are limited too", () => {
    // Every other column white, swapping every frame: each region's mean stays at half.
    const { pixels, stats } = runFrames((x, _y, i) => ((x + i) % 2 ? [255, 255, 255] : [0, 0, 0]));
    for (const series of pixels) expect(maxFlashesPerSecond(series.map(({ at, rgb }) => ({ at, lum: relativeLuminance(...rgb) })))).toBeLessThanOrEqual(SAFE_FLASHES_PER_SECOND);
    expect(stats.maxFlashesPerSecond).toBeLessThanOrEqual(SAFE_FLASHES_PER_SECOND);
  });

  it("saturated red against green of the same luminance is limited by WCAG's red threshold", () => {
    // #ff0000 and #009400: relative luminance 0.2126 and 0.2118, so the luminance limit alone never sees them.
    expect(Math.abs(relativeLuminance(255, 0, 0) - relativeLuminance(0, 0x94, 0))).toBeLessThan(FLASH_DELTA);
    const { pixels } = runFrames((_x, _y, i) => (i % 2 ? [255, 0, 0] : [0, 0x94, 0]));
    for (const series of pixels) expect(maxFlashesPerSecond(series.map(wcagRed), 20)).toBeLessThanOrEqual(SAFE_FLASHES_PER_SECOND);
  });

  it("a red flash whose other end isn't a saturated red counts too: dark red against brown", () => {
    // (70, 0, 0) is a saturated red, (124, 64, 0) isn't; (R − G − B) × 320 goes 19.6 ↔ 48.1, a change over 20.
    const { pixels } = runFrames((_x, _y, i) => (i % 2 ? [70, 0, 0] : [124, 64, 0]));
    expect(maxFlashesPerSecond(pixels[0].slice(0, 2).map(wcagRed), 20)).toBe(1);
    for (const series of pixels) expect(maxFlashesPerSecond(series.map(wcagRed), 20)).toBeLessThanOrEqual(SAFE_FLASHES_PER_SECOND);
  });

  it("an unmarked peak doesn't hide the red flashes after it", () => {
    // Dark red, then one frame of a non-saturated (170, 113, 0) above everything after it, then saturated red (124, 0, 0)
    // against brown (124, 89, 0) every frame: the peak is within 20 of the red, so only the red ↔ brown changes are flashes.
    const { pixels } = runFrames((_x, _y, i) => (i < 3 ? [70, 0, 0] : i === 3 ? [170, 113, 0] : i % 2 ? [124, 0, 0] : [124, 89, 0]));
    expect(maxFlashesPerSecond(pixels[0].slice(0, 12).map(wcagRed), 20)).toBeGreaterThan(SAFE_FLASHES_PER_SECOND - 1);
    for (const series of pixels) expect(maxFlashesPerSecond(series.map(wcagRed), 20)).toBeLessThanOrEqual(SAFE_FLASHES_PER_SECOND);
  });

  it("pixel groups taking turns to flash can't get past the area limit between them", () => {
    // In every region, groups of a quarter of the pixels take 250 ms turns flashing black/white every frame:
    // each frame only 25% change, but every pixel flashes about 7 times in its turn.
    const turn = (x: number, y: number) => ((x % 4) + 4 * (y % 3)) % 4;
    const { pixels, stats } = runFrames((x, y, i) => {
      const active = Math.floor((i * 1000) / 60 / 250) % 4 === turn(x, y);
      return active && i % 2 ? [255, 255, 255] : [0, 0, 0];
    });
    // At every moment, at most a quarter of each region's pixels has had more than 3 flashes in the last second.
    const times = pixels.map((series) => transitionTimes(series.map(({ at, rgb }) => ({ at, lum: relativeLuminance(...rgb) }))));
    for (let i = 0; i < 600; i++) {
      const at = i * (1000 / 60);
      for (let ry = 0; ry < 3; ry++)
        for (let rx = 0; rx < 4; rx++) {
          let flashing = 0;
          for (let y = ry * 3; y < ry * 3 + 3; y++)
            for (let x = rx * 4; x < rx * 4 + 4; x++) {
              const inWindow = times[y * 16 + x].filter((t) => t <= at && at - t < 1000).length;
              if (Math.ceil(inWindow / 2) > SAFE_FLASHES_PER_SECOND) flashing++;
            }
          expect(flashing).toBeLessThanOrEqual(3);
        }
    }
    expect(stats.maxFlashesPerSecond).toBeLessThanOrEqual(SAFE_FLASHES_PER_SECOND);
  });

  it("counts what the overlay actually shows: white against #a9a9a9 stays within the limit", () => {
    const { pixels, stats } = runFrames((_x, _y, i) => (i % 2 ? [255, 255, 255] : [169, 169, 169]));
    for (const series of pixels) expect(maxFlashesPerSecond(series.map(({ at, rgb }) => ({ at, lum: relativeLuminance(...rgb) })))).toBeLessThanOrEqual(SAFE_FLASHES_PER_SECOND);
    expect(stats.limited).toBeGreaterThan(0);
  });
});

describe("luminance plumbing", () => {
  it("relative luminance follows WCAG", () => {
    expect(relativeLuminance(255, 255, 255)).toBeCloseTo(1);
    expect(relativeLuminance(0, 0, 0)).toBe(0);
    expect(relativeLuminance(255, 0, 0)).toBeCloseTo(0.2126);
    expect(relativeLuminance(128, 128, 128)).toBeCloseTo(0.2158, 3);
  });

  it("the red flash signal is WCAG's (R − G − B) × 320, scaled so 20 meets the flash delta, with whether it's a saturated red", () => {
    expect(redFlashSignal(255, 0, 0).value).toBeCloseTo((320 / 20) * FLASH_DELTA);
    expect(redFlashSignal(255, 0, 0).saturated).toBe(true);
    expect(redFlashSignal(0, 0x94, 0).value).toBeLessThan(0);
    expect(redFlashSignal(0, 0x94, 0).saturated).toBe(false);
    expect(redFlashSignal(124, 64, 0).saturated).toBe(false);
    expect(redFlashSignal(255, 255, 255)).toEqual({ value: expect.closeTo(-1.6, 6), saturated: false });
    expect(redFlashSignal(0, 0, 0)).toEqual({ value: 0, saturated: false });
  });
});
