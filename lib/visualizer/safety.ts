/**
 * Photosensitivity-safe mode, pure: no flashing faster than 3 times a second,
 * enforced centrally on what is actually on screen, whatever a preset draws.
 *
 * The visualizer engine measures each rendered frame's relative luminance in
 * a grid of regions (`frameRegions`, from a tiny downscaled copy) and asks
 * `FlashGuard` how bright the frame may be; it dims the whole frame by the
 * returned gain before it is shown. So the limit holds for every preset,
 * beat or audio input — a preset can't opt out.
 *
 * A flash is a pair of opposing luminance changes of at least `FLASH_DELTA`
 * (WCAG 2.x's general flash threshold: 10% of the maximum relative
 * luminance). `FlashLimiter` follows one region's luminance: a fall once it
 * drops `FLASH_DELTA` below the highest point since the last rise, a rise
 * once it climbs `FLASH_DELTA` above the lowest point since the last fall.
 * A rise is allowed only while the last second holds at most 2 × 3 − 2 = 4
 * changes, so with the fall that may follow it no 1 s window ever holds more
 * than 6 changes — 3 flashes. Over budget, the region is held just under a
 * rise (its low + 95% of the delta) until changes leave the window. Falls
 * (getting darker) are never held back: dimming can't stop them, and they
 * can't flash without a rise.
 *
 * Regions: a flash over a small part of the screen barely moves the whole
 * frame's mean, so each of `REGION_COLUMNS` × `REGION_ROWS` regions (about
 * WCAG's flash area on a 1080p screen at a few metres) has its own limiter,
 * and one gain — the lowest any region needs — dims the frame.
 *
 * Used by the visualizer engine; the tests run adversarial input through it.
 * Key exports: `FlashLimiter`, `FlashGuard`, `FlashStats`,
 * `SAFE_FLASHES_PER_SECOND`, `FLASH_DELTA`, `relativeLuminance`,
 * `frameRegions`, `REGION_COLUMNS`, `REGION_ROWS`, `dimAlpha`.
 */

export const SAFE_FLASHES_PER_SECOND = 3;
export const FLASH_DELTA = 0.1;
const WINDOW_MS = 1000;
/** Held this far into the delta when over budget: visibly bright, never a flash. */
const HOLD = 0.95;

export const REGION_COLUMNS = 4;
export const REGION_ROWS = 3;

/** WCAG relative luminance of an sRGB colour (0–255 channels). */
export function relativeLuminance(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Mean relative luminance per region of an RGBA image (`width` × `height`), row by row. */
export function frameRegions(rgba: ArrayLike<number>, width: number, height: number, columns = REGION_COLUMNS, rows = REGION_ROWS): number[] {
  const sums = new Array<number>(columns * rows).fill(0);
  const counts = new Array<number>(columns * rows).fill(0);
  for (let y = 0; y < height; y++) {
    const row = Math.min(rows - 1, Math.floor((y * rows) / height));
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const region = row * columns + Math.min(columns - 1, Math.floor((x * columns) / width));
      sums[region] += relativeLuminance(rgba[i], rgba[i + 1], rgba[i + 2]);
      counts[region]++;
    }
  }
  return sums.map((s, i) => (counts[i] ? s / counts[i] : 0));
}

/**
 * The black overlay opacity that scales a frame's luminance by `gain`: an
 * overlay scales the sRGB values, and luminance goes as about their 2.2th power.
 */
export function dimAlpha(gain: number): number {
  return gain >= 1 ? 0 : 1 - Math.max(0, gain) ** (1 / 2.2);
}

/** One region's flash limiter: `peek` what may show, then `commit` what did. */
export class FlashLimiter {
  private direction: "up" | "down" | null = null;
  private low = Number.POSITIVE_INFINITY;
  private high = Number.NEGATIVE_INFINITY;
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

  /** The brightest this region may be at `at`, given it wants `wanted`. */
  peek(wanted: number, at: number): number {
    if (this.direction === "up" || wanted < this.low + this.delta) return wanted;
    if (this.recent(at).length <= 2 * this.budget - 2) return wanted;
    return this.low + this.delta * HOLD;
  }

  /** Records what the region showed at `at` (at most what `peek` allowed). */
  commit(shown: number, at: number): void {
    this.changes = this.recent(at);
    if (this.direction !== "up" && shown >= this.low + this.delta) {
      this.direction = "up";
      this.high = shown;
      this.changes.push(at);
    } else if (this.direction !== "down" && shown <= this.high - this.delta) {
      this.direction = "down";
      this.low = shown;
      this.changes.push(at);
    } else {
      if (this.direction !== "up") this.low = Math.min(this.low, shown);
      if (this.direction !== "down") this.high = Math.max(this.high, shown);
    }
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

/** Limiters for every region of the frame; `gain` says how much to dim this frame (1 = not at all). */
export class FlashGuard {
  private limiters: FlashLimiter[] = [];
  readonly stats: FlashStats = { frames: 0, limited: 0, maxFlashesPerSecond: 0 };

  constructor(private readonly options: { perSecond?: number; delta?: number } = {}) {}

  gain(regions: readonly number[], at: number): number {
    while (this.limiters.length < regions.length) this.limiters.push(new FlashLimiter(this.options));
    let gain = 1;
    regions.forEach((wanted, i) => {
      if (wanted > 0) gain = Math.min(gain, this.limiters[i].peek(wanted, at) / wanted);
    });
    regions.forEach((wanted, i) => {
      this.limiters[i].commit(wanted * gain, at);
      this.stats.maxFlashesPerSecond = Math.max(this.stats.maxFlashesPerSecond, this.limiters[i].flashesIn(at));
    });
    this.stats.frames++;
    if (gain < 0.999) this.stats.limited++;
    return gain;
  }
}
