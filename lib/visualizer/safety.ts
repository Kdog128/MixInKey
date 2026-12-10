/**
 * Photosensitivity-safe mode, pure: no flashing faster than 3 times a second,
 * enforced centrally on what is actually on screen, whatever a preset draws.
 *
 * The visualizer engine draws each rendered frame into a tiny downscaled
 * probe (each probe pixel the mean of its patch of the screen) and asks
 * `FlashGuard.dim` how far to dim it; a black overlay of that opacity covers
 * the frame before it is shown. So the limit holds for every preset, beat or
 * audio input — a preset can't opt out.
 *
 * A flash is a pair of opposing changes of at least `FLASH_DELTA` in either
 * of WCAG 2.x's two measures: relative luminance (the general flash
 * threshold, 10% of the maximum), or `(R − G − B) × 320` changing by more
 * than 20 where either end is a saturated red (the red flash threshold),
 * scaled here to meet `FLASH_DELTA` the same way; the limiter marks which
 * values are saturated reds. `FlashLimiter` follows one
 * such signal: a fall once it drops `FLASH_DELTA` below the highest point
 * since the last rise, a rise once it climbs `FLASH_DELTA` above the lowest
 * point since the last fall. A rise is allowed only while the last second
 * holds at most 2 × 3 − 2 = 4 changes, so with the fall that may follow it no
 * 1 s window ever holds more than 6 changes — 3 flashes. Over budget, the
 * signal is held just under a rise (its low + 95% of the delta) until changes
 * leave the window. Falls (getting darker) are never held back: dimming can't
 * stop them, and they can't flash without a rise.
 *
 * Where: each of `REGION_COLUMNS` × `REGION_ROWS` regions (about WCAG's flash
 * area on a 1080p screen at a few metres) has limiters on its mean, so a
 * flash over part of the screen counts even though it barely moves the
 * whole frame. A region's mean can hide a flash whose parts change in
 * opposite directions at once (inverting stripes, a spinning spoked wheel),
 * so every probe pixel has its own limiters too, and a region also counts as
 * flashing when more than `FLASH_AREA_SHARE` of its pixels do, counting
 * every pixel that has gone past the limit in the last second, not just
 * those changing now (so groups of pixels can't take turns).
 *
 * The overlay scales the frame's sRGB values, and the guard works out what
 * that shows exactly (`relativeLuminance` of the scaled pixels, not a gamma
 * estimate): it finds the faintest dimming that keeps every limiter within
 * what it allows, and records the values that dimming actually shows.
 *
 * Used by the visualizer engine; the tests run adversarial input through it.
 * Key exports: `FlashLimiter`, `FlashGuard`, `FlashStats`,
 * `SAFE_FLASHES_PER_SECOND`, `FLASH_DELTA`, `FLASH_AREA_SHARE`,
 * `relativeLuminance`, `redFlashSignal`, `REGION_COLUMNS`, `REGION_ROWS`.
 */

export const SAFE_FLASHES_PER_SECOND = 3;
export const FLASH_DELTA = 0.1;
const WINDOW_MS = 1000;
/** Held this far into the delta when over budget: visibly bright, never a flash. */
const HOLD = 0.95;

export const REGION_COLUMNS = 4;
export const REGION_ROWS = 3;

/** More than this share of a region's probe pixels flashing counts as the region flashing (WCAG: 25% of the flash area). */
export const FLASH_AREA_SHARE = 0.25;
/** WCAG's saturated red: red is at least 80% of R + G + B. */
const SATURATED_RED = 0.8;
/** WCAG's red threshold, a change of 20 in (R − G − B) × 320, scaled to meet `FLASH_DELTA`. */
const RED_SCALE = (320 / 20) * FLASH_DELTA;

/** An sRGB channel (0–255) in linear light (0–1). */
const linear = (c: number) => {
  const s = Math.max(0, Math.min(255, c)) / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** WCAG relative luminance of an sRGB colour (0–255 channels). */
export function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG's saturated red, in linear light: red is at least 80% of R + G + B. */
const saturatedRed = (R: number, G: number, B: number) => R > 0 && R / (R + G + B) >= SATURATED_RED;

/**
 * The red flash signal of an sRGB colour (0–255 channels): (R − G − B) in
 * linear light, scaled so WCAG's threshold of 20 in (R − G − B) × 320 is
 * `FLASH_DELTA`, and whether it's a saturated red. A change in the signal is
 * a red flash when either end is a saturated red.
 */
export function redFlashSignal(r: number, g: number, b: number): { value: number; saturated: boolean } {
  const [R, G, B] = [linear(r), linear(g), linear(b)];
  return { value: (R - G - B) * RED_SCALE, saturated: saturatedRed(R, G, B) };
}

/**
 * One signal's flash limiter: ask its `ceiling`, then `commit` what showed.
 * A value can be `marked` (for red: a saturated red); a change counts when
 * either end is marked, so the lows and highs are kept twice, over every
 * value and over the marked ones only, and an unmarked extreme can't hide a
 * marked flash. For luminance every value is marked.
 */
export class FlashLimiter {
  private direction: "up" | "down" | null = null;
  private low = Number.POSITIVE_INFINITY;
  private markedLow = Number.POSITIVE_INFINITY;
  private high = Number.NEGATIVE_INFINITY;
  private markedHigh = Number.NEGATIVE_INFINITY;
  private changes: number[] = [];

  constructor(private readonly options: { perSecond?: number; delta?: number } = {}) {}

  private get budget() {
    return this.options.perSecond ?? SAFE_FLASHES_PER_SECOND;
  }

  private get delta() {
    return this.options.delta ?? FLASH_DELTA;
  }

  private recent(at: number) {
    return this.changes.filter((t) => at - t < WINDOW_MS);
  }

  /** The lowest value a rise to a `marked` (or unmarked) value counts from. */
  private riseFrom(marked: boolean) {
    return marked ? this.low : this.markedLow;
  }

  /**
   * The most this signal may show at `at` if it wants `wanted`: Infinity when
   * anything goes, else just under a rise that would count.
   */
  ceiling(wanted: number, at: number, marked = true): number {
    const from = this.riseFrom(marked);
    if (this.direction === "up" || wanted < from + this.delta) return Number.POSITIVE_INFINITY;
    if (this.recent(at).length <= 2 * this.budget - 2) return Number.POSITIVE_INFINITY;
    return from + this.delta * HOLD;
  }

  /** The brightest this region may be at `at`, given it wants `wanted`. */
  peek(wanted: number, at: number): number {
    return Math.min(wanted, this.ceiling(wanted, at));
  }

  /** Records what was shown at `at` (at most what `ceiling` allowed). */
  commit(shown: number, at: number, marked = true): void {
    this.changes = this.recent(at);
    if (this.direction !== "up" && shown >= this.riseFrom(marked) + this.delta) {
      this.direction = "up";
      [this.high, this.markedHigh] = [shown, marked ? shown : Number.NEGATIVE_INFINITY];
      this.changes.push(at);
    } else if (this.direction !== "down" && shown <= (marked ? this.high : this.markedHigh) - this.delta) {
      this.direction = "down";
      [this.low, this.markedLow] = [shown, marked ? shown : Number.POSITIVE_INFINITY];
      this.changes.push(at);
    } else {
      if (this.direction !== "up") {
        this.low = Math.min(this.low, shown);
        if (marked) this.markedLow = Math.min(this.markedLow, shown);
      }
      if (this.direction !== "down") {
        this.high = Math.max(this.high, shown);
        if (marked) this.markedHigh = Math.max(this.markedHigh, shown);
      }
    }
  }

  /** More than the allowed flashes in the 1 s up to `at`. */
  over(at: number): boolean {
    return this.flashesIn(at) > this.budget;
  }

  /** Flashes (pairs of changes, a half one counted whole) in the 1 s up to `at`. */
  flashesIn(at: number): number {
    return Math.ceil(this.recent(at).length / 2);
  }
}

export interface FlashStats {
  frames: number;
  /** Frames dimmed to stay under the limit. */
  limited: number;
  /** The most flashes any region had in a 1 s window. */
  maxFlashesPerSecond: number;
}

/**
 * Limiters for a frame's regions and probe pixels, on luminance and red;
 * `dim` says how far to dim each frame (0 = not at all).
 */
export class FlashGuard {
  private regions: { lum: FlashLimiter; red: FlashLimiter }[] = [];
  private pixels: { lum: FlashLimiter; red: FlashLimiter }[] = [];
  readonly stats: FlashStats = { frames: 0, limited: 0, maxFlashesPerSecond: 0 };

  constructor(private readonly options: { perSecond?: number; delta?: number } = {}) {}

  private limiters() {
    return { lum: new FlashLimiter(this.options), red: new FlashLimiter(this.options) };
  }

  /**
   * The black overlay opacity (0–1) for a frame whose probe is `rgba`
   * (`width` × `height` pixels, 0–255 channels), and what it shows recorded.
   * The overlay scales the sRGB values by 1 − opacity.
   */
  dim(rgba: ArrayLike<number>, width: number, height: number, at: number, columns = REGION_COLUMNS, rows = REGION_ROWS): number {
    const count = width * height;
    while (this.pixels.length < count) this.pixels.push(this.limiters());
    while (this.regions.length < columns * rows) this.regions.push(this.limiters());
    const members = Array.from({ length: columns * rows }, () => [] as number[]);
    for (let y = 0; y < height; y++) {
      const row = Math.min(rows - 1, Math.floor((y * rows) / height));
      for (let x = 0; x < width; x++) {
        const region = row * columns + Math.min(columns - 1, Math.floor((x * columns) / width));
        members[region].push(y * width + x);
      }
    }

    /** What every pixel and region shows with the sRGB values scaled by `k`. */
    const shown = (k: number) => {
      const lum = new Array<number>(count);
      const red = new Array<number>(count);
      const saturated = new Array<boolean>(count);
      for (let p = 0; p < count; p++) {
        const [R, G, B] = [linear(rgba[p * 4] * k), linear(rgba[p * 4 + 1] * k), linear(rgba[p * 4 + 2] * k)];
        lum[p] = 0.2126 * R + 0.7152 * G + 0.0722 * B;
        red[p] = (R - G - B) * RED_SCALE;
        saturated[p] = saturatedRed(R, G, B);
      }
      const mean = (values: number[], of: number[]) => (of.length ? of.reduce((sum, p) => sum + values[p], 0) / of.length : 0);
      return {
        lum,
        red,
        saturated,
        regionLum: members.map((of) => mean(lum, of)),
        regionRed: members.map((of) => mean(red, of)),
        // A region's red counts as saturated when any of its pixels is: stricter than its mean colour.
        regionSaturated: members.map((of) => of.some((p) => saturated[p])),
      };
    };

    const full = shown(1);
    const ceiling = {
      lum: full.lum.map((v, p) => this.pixels[p].lum.ceiling(v, at)),
      red: full.red.map((v, p) => this.pixels[p].red.ceiling(v, at, full.saturated[p])),
      regionLum: full.regionLum.map((v, i) => this.regions[i].lum.ceiling(v, at)),
      regionRed: full.regionRed.map((v, i) => this.regions[i].red.ceiling(v, at, full.regionSaturated[i])),
    };
    // Pixels already past the limit in the last second count against their region's area allowance until they drop out of it.
    const over = Array.from({ length: count }, (_, p) => this.pixels[p].lum.over(at) || this.pixels[p].red.over(at));
    const EPSILON = 1e-9;
    const fits = (s: ReturnType<typeof shown>) =>
      members.every((of, i) => {
        if (s.regionLum[i] > ceiling.regionLum[i] + EPSILON || s.regionRed[i] > ceiling.regionRed[i] + EPSILON) return false;
        const flashing = of.filter((p) => over[p] || s.lum[p] > ceiling.lum[p] + EPSILON || s.red[p] > ceiling.red[p] + EPSILON).length;
        return flashing <= Math.floor(FLASH_AREA_SHARE * of.length);
      });

    // The faintest dimming that fits: what's limited only grows with k, so halve the interval until it's tight.
    // If even black doesn't fit (a red appearing straight after green is a red flash at any brightness), black it is.
    let k = 1;
    let result = full;
    if (!fits(full)) {
      let [low, high] = [0, 1];
      for (let i = 0; i < 20; i++) {
        const mid = (low + high) / 2;
        if (fits(shown(mid))) low = mid;
        else high = mid;
      }
      k = low;
      result = shown(k);
    }

    let maxFlashes = 0;
    this.regions.slice(0, members.length).forEach((limiters, i) => {
      limiters.lum.commit(result.regionLum[i], at);
      limiters.red.commit(result.regionRed[i], at, result.regionSaturated[i]);
      maxFlashes = Math.max(maxFlashes, limiters.lum.flashesIn(at), limiters.red.flashesIn(at));
    });
    const pixelFlashes = new Array<number>(count);
    for (let p = 0; p < count; p++) {
      const { lum, red } = this.pixels[p];
      lum.commit(result.lum[p], at);
      red.commit(result.red[p], at, result.saturated[p]);
      pixelFlashes[p] = Math.max(lum.flashesIn(at), red.flashesIn(at));
    }
    // A region's pixel flashes count once more than the allowed share of it makes them.
    for (const of of members) {
      const counts = of.map((p) => pixelFlashes[p]).sort((a, b) => b - a);
      maxFlashes = Math.max(maxFlashes, counts[Math.floor(FLASH_AREA_SHARE * of.length)] ?? 0);
    }
    this.stats.maxFlashesPerSecond = Math.max(this.stats.maxFlashesPerSecond, maxFlashes);
    this.stats.frames++;
    if (k < 0.999) this.stats.limited++;
    return 1 - k;
  }
}
