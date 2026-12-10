/**
 * The visualizer's signal processing, pure, so it runs on synthetic buffers
 * in tests exactly as it runs on a Web Audio `AnalyserNode` in the browser.
 *
 * - `magnitudes`: a Hann-windowed radix-2 FFT of a time-domain frame → the
 *   magnitude per bin (tests and offline use; the browser's analyser does its
 *   own FFT and hands over dB levels, which `analyserLevels` maps to 0–1).
 * - `analyserModel`: the same levels computed from a time-domain frame the
 *   way the spec says the analyser does (for tests on synthetic audio).
 * - `bandLevels`: a spectrum split into bass / low-mid / high (`BANDS`), each
 *   the mean level of its bins.
 * - `rms`: loudness of a time-domain frame.
 * - `spectralFlux`: how much the spectrum rose since the last frame (positive
 *   differences only), over the low bins by default, where the kick lives.
 * - `OnsetDetector`: flux above an adaptive threshold — the highest of a
 *   floor, median + k × the median absolute deviation of the last second, and
 *   a share of the last second's peak (so a kick's own tail and the hats
 *   between kicks don't count) — with a refractory gap: the onsets
 *   `lib/visualizer/beat.ts` locks the BPM clock to.
 *
 * Used by `lib/visualizer/engine.ts` and the tests. Key exports: `magnitudes`,
 * `analyserModel`, `ANALYSER_SMOOTHING`, `analyserLevels`, `bandLevels`, `Bands`, `BANDS`, `rms`, `spectralFlux`,
 * `OnsetDetector`, `Onset`.
 */

export interface Bands {
  bass: number;
  lowMid: number;
  high: number;
}

/** Band edges in Hz: kick and sub; body, vocals and chords; hats, claps and air. */
export const BANDS: Readonly<Record<keyof Bands, readonly [number, number]>> = {
  bass: [20, 150],
  lowMid: [150, 2000],
  high: [2000, 16000],
};

/** In-place iterative radix-2 FFT; `re.length` must be a power of two. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const step = (-2 * Math.PI) / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k++) {
        const [wr, wi] = [Math.cos(step * k), Math.sin(step * k)];
        const a = start + k;
        const b = a + size / 2;
        const tr = re[b] * wr - im[b] * wi;
        const ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

/** Magnitude per bin (n/2 bins, bin k at k × sampleRate / n Hz) of a Hann-windowed frame, scaled so a full-scale sine reads about 1. */
export function magnitudes(frame: ArrayLike<number>): Float32Array {
  const n = frame.length;
  if (n === 0 || (n & (n - 1)) !== 0) throw new Error("magnitudes: frame length must be a power of two");
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = frame[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  fft(re, im);
  const out = new Float32Array(n / 2);
  // A Hann window halves a sine's amplitude; one-sided spectrum doubles it back: 4 / n.
  for (let k = 0; k < n / 2; k++) out[k] = (Math.hypot(re[k], im[k]) * 4) / n;
  return out;
}

/**
 * What a Web Audio `AnalyserNode` hands over for a frame, modelled (the spec's
 * algorithm): magnitudes smoothed over time (`smoothing`, its
 * `smoothingTimeConstant`) into `smoothed` (updated in place), then mapped
 * from [`minDb`, `maxDb`] to 0–1. The engine reads the same thing from the
 * real analyser through `analyserLevels`; tests feed synthetic audio here.
 */
export function analyserModel(
  frame: ArrayLike<number>,
  smoothed: Float32Array,
  { smoothing = ANALYSER_SMOOTHING, minDb = -100, maxDb = -30 } = {}
): Float32Array {
  const mags = magnitudes(frame);
  const out = new Float32Array(mags.length);
  for (let k = 0; k < mags.length; k++) {
    // The spec's analyser scales the DFT by 1/N and windows with Blackman; our scale is 4/N with Hann: −12 dB lines them up.
    smoothed[k] = smoothing * smoothed[k] + (1 - smoothing) * (mags[k] / 4);
    const db = 20 * Math.log10(smoothed[k] + 1e-12);
    out[k] = Math.max(0, Math.min(1, (db - minDb) / (maxDb - minDb)));
  }
  return out;
}

/** The analyser's time smoothing the engine uses: enough to steady the noise floor, little enough to keep the kick's edge. */
export const ANALYSER_SMOOTHING = 0.5;

/** An analyser's byte levels (0–255 across its dB range) as 0–1, into `out`. */
export function analyserLevels(bytes: ArrayLike<number>, out: Float32Array): Float32Array {
  for (let i = 0; i < out.length; i++) out[i] = (bytes[i] ?? 0) / 255;
  return out;
}

/** Mean level per band; `binHz` is the width of one bin (sampleRate / fftSize). */
export function bandLevels(levels: ArrayLike<number>, binHz: number): Bands {
  const mean = ([lo, hi]: readonly [number, number]) => {
    const from = Math.max(1, Math.floor(lo / binHz));
    const to = Math.min(levels.length - 1, Math.ceil(hi / binHz));
    if (to < from) return 0;
    let sum = 0;
    for (let k = from; k <= to; k++) sum += levels[k];
    return sum / (to - from + 1);
  };
  return { bass: mean(BANDS.bass), lowMid: mean(BANDS.lowMid), high: mean(BANDS.high) };
}

export function rms(frame: ArrayLike<number>): number {
  if (frame.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
  return Math.sqrt(sum / frame.length);
}

/** Sum of the rises in level from `prev` to `cur` over bins [1, `toBin`), per bin. */
export function spectralFlux(prev: ArrayLike<number>, cur: ArrayLike<number>, toBin = cur.length): number {
  const to = Math.min(toBin, cur.length, prev.length);
  if (to <= 1) return 0;
  let flux = 0;
  for (let k = 1; k < to; k++) {
    const d = cur[k] - prev[k];
    if (d > 0) flux += d;
  }
  return flux / (to - 1);
}

export interface Onset {
  onset: boolean;
  /** How far above the threshold (flux / threshold), 0 when not an onset. */
  strength: number;
  threshold: number;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Onsets in a stream of flux values: a value is an onset when it beats
 * `floor`, median + `k` × MAD of the last `windowMs` and `peakShare` of the
 * window's peak, and the last onset was at least `refractoryMs` ago. Quiet or
 * steady input (room noise, a pad) has no onsets.
 */
export class OnsetDetector {
  private history: { at: number; flux: number }[] = [];
  private last = -Infinity;

  constructor(private readonly options: { windowMs?: number; k?: number; floor?: number; peakShare?: number; refractoryMs?: number } = {}) {}

  push(flux: number, at: number): Onset {
    const { windowMs = 1000, k = 4, floor = 0.07, peakShare = 0.35, refractoryMs = 200 } = this.options;
    this.history = this.history.filter((h) => at - h.at <= windowMs);
    const values = this.history.map((h) => h.flux);
    this.history.push({ at, flux });
    if (values.length < 8) return { onset: false, strength: 0, threshold: Infinity };
    const mid = median(values);
    const mad = median(values.map((v) => Math.abs(v - mid)));
    const threshold = Math.max(floor, mid + k * Math.max(mad, mid * 0.1), peakShare * Math.max(...values));
    if (flux <= threshold || at - this.last < refractoryMs) return { onset: false, strength: 0, threshold };
    this.last = at;
    return { onset: true, strength: flux / threshold, threshold };
  }

  reset(): void {
    this.history = [];
    this.last = -Infinity;
  }
}
