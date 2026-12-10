/**
 * Frame-time governor, pure: the visualizer targets 60 fps and degrades
 * gracefully when frames slip, recovering when there is room again.
 *
 * It watches the time between animation frames (what the viewer sees, GPU
 * work included). After about a second averaging slower than `SLOW_MS` it
 * steps down a `QUALITY_LEVELS` level (fewer pixels — the backing store's
 * scale — and fewer particles); after 4 s at the display's rate (vsync
 * hides any headroom, so it simply tries) it steps back up. A step up that
 * slips again within 3 s doubles the wait before the next try (up to a
 * minute), so a borderline machine settles instead of see-sawing. Every
 * frame up to `MAX_FRAME_MS` counts, however slow (a device at 3 fps must
 * step down); only longer gaps — a stall, a debugger — are skipped, and the
 * engine starts its frame clock again when a hidden tab comes back.
 * `FrameStats` keeps the last 2 s for the fps readout and the numbers in
 * the phase report.
 *
 * Used by the visualizer engine. Key exports: `FrameGovernor`,
 * `QUALITY_LEVELS`, `Quality`, `FrameStats`, `frameStats`, `renderSize`,
 * `MAX_FRAME_MS`.
 */

export interface Quality {
  /** Share of the device pixels rendered (the canvas is stretched to fill). */
  scale: number;
  /** Share of a preset's particles / detail. */
  detail: number;
}

export const QUALITY_LEVELS: readonly Quality[] = [
  { scale: 1, detail: 1 },
  { scale: 0.75, detail: 0.65 },
  { scale: 0.5, detail: 0.4 },
  { scale: 0.35, detail: 0.25 },
];

const SLOW_MS = 19;
/** About 57 fps: keeping up with a 60 Hz display. */
const STEADY_MS = 17.5;
const DOWN_AFTER_MS = 1000;
const UP_AFTER_MS = 4000;
const MAX_UP_AFTER_MS = 60_000;
const RELAPSE_MS = 3000;
/** Pixel budget: 1080p. A 4K or high-DPI screen renders at most this many and stretches. */
const MAX_PIXELS = 1920 * 1080;

export interface FrameStats {
  fps: number;
  /** Mean ms between frames. */
  meanMs: number;
  p95Ms: number;
  level: number;
}

/** Stats for frame intervals (ms). */
export function frameStats(intervals: readonly number[], level = 0): FrameStats {
  if (intervals.length === 0) return { fps: 0, meanMs: 0, p95Ms: 0, level };
  const mean = intervals.reduce((a, b) => a + b, 0) / intervals.length;
  const sorted = [...intervals].sort((a, b) => a - b);
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  return { fps: Math.round((1000 / mean) * 10) / 10, meanMs: Math.round(mean * 100) / 100, p95Ms: Math.round(p95 * 100) / 100, level };
}

/** Backing-store size for a `width` × `height` CSS-pixel canvas at `dpr` and `quality`, within the 1080p budget. */
export function renderSize(width: number, height: number, dpr: number, quality: Quality): { width: number; height: number } {
  const native = Math.max(1, width * dpr) * Math.max(1, height * dpr);
  const fit = Math.min(1, Math.sqrt(MAX_PIXELS / native));
  const s = dpr * fit * quality.scale;
  return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)) };
}

/** Longer gaps between frames aren't rendering: a stall, a debugger pause. */
export const MAX_FRAME_MS = 1000;

export class FrameGovernor {
  level = 0;
  private ema = 1000 / 60;
  private slowFor = 0;
  private steadyFor = 0;
  private upAfter = UP_AFTER_MS;
  private elapsed = 0;
  private lastUp = Number.NEGATIVE_INFINITY;
  private intervals: number[] = [];

  constructor(private readonly maxLevel = QUALITY_LEVELS.length - 1) {}

  get quality(): Quality {
    return QUALITY_LEVELS[this.level];
  }

  /** One frame `ms` after the last; true when the level changed. */
  push(ms: number): boolean {
    // A stall or a debugger pause isn't a slow frame (a hidden tab's gap never reaches here: the engine restarts its clock).
    if (!(ms > 0) || ms > MAX_FRAME_MS) return false;
    this.intervals.push(ms);
    if (this.intervals.length > 120) this.intervals.shift();
    this.elapsed += ms;
    this.ema += (ms - this.ema) * 0.1;
    this.slowFor = this.ema > SLOW_MS ? this.slowFor + ms : 0;
    this.steadyFor = this.ema <= STEADY_MS ? this.steadyFor + ms : 0;
    if (this.slowFor >= DOWN_AFTER_MS && this.level < this.maxLevel) {
      if (this.elapsed - this.lastUp < RELAPSE_MS) this.upAfter = Math.min(MAX_UP_AFTER_MS, this.upAfter * 2);
      return this.step(1);
    }
    if (this.steadyFor >= this.upAfter && this.level > 0) {
      this.lastUp = this.elapsed;
      return this.step(-1);
    }
    return false;
  }

  stats(): FrameStats {
    return frameStats(this.intervals, this.level);
  }

  private step(by: number) {
    this.level += by;
    this.slowFor = this.steadyFor = 0;
    this.ema = 1000 / 60;
    return true;
  }
}
