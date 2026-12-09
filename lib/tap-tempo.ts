/**
 * Tap tempo: tap timestamps → BPM, with outlier rejection, a reset after a
 * pause, and half/double-time hints against a listed BPM. Pure.
 *
 * - A tap more than `TAP_RESET_MS` after the previous one starts over, and
 *   only the last `MAX_TAPS` taps count, so a drifting hand recovers fast.
 * - Intervals more than `OUTLIER_RATIO` off the median (a missed or doubled
 *   tap) are dropped before averaging; the median of the kept intervals is
 *   robust and the mean of them is precise.
 * - Stable once at least `STABLE_TAPS` taps agree within `STABLE_SPREAD`
 *   (coefficient of variation of the kept intervals).
 * - `compareTempo` reads the tapped BPM against the listed one, also at half
 *   and double time, the usual way listings and hands disagree (62 vs 124).
 *
 * Used by `components/tap-tempo.tsx` (next to BPM displays). Key exports:
 * `addTap`, `tapTempo`, `compareTempo`, `TapTempo`, `TempoRelation`,
 * `TAP_RESET_MS`, `MAX_TAPS`.
 */

/** A pause this long (ms) starts a new run of taps. */
export const TAP_RESET_MS = 2000;
/** Only the most recent taps count. */
export const MAX_TAPS = 16;
/** An interval this far off the median (as a ratio) is a missed or doubled tap. */
const OUTLIER_RATIO = 0.25;
const STABLE_TAPS = 6;
const STABLE_SPREAD = 0.04;
/** Tapped and listed BPM agree within this ratio. */
const MATCH_RATIO = 0.03;

export interface TapTempo {
  /** Null until two taps. */
  bpm: number | null;
  taps: number;
  /** Intervals left out as outliers. */
  rejected: number;
  /** Enough taps that agree. */
  stable: boolean;
}

export type TempoRelation = "match" | "half" | "double" | "off";

/** `taps` plus a tap at `at` (ms): a fresh run after a pause, at most `MAX_TAPS` kept. */
export function addTap(taps: readonly number[], at: number): number[] {
  const last = taps[taps.length - 1];
  if (last == null || at - last > TAP_RESET_MS || at <= last) return [at];
  return [...taps, at].slice(-MAX_TAPS);
}

const median = (xs: readonly number[]) => {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export function tapTempo(taps: readonly number[]): TapTempo {
  const intervals = taps.slice(1).map((t, i) => t - taps[i]);
  if (intervals.length === 0) return { bpm: null, taps: taps.length, rejected: 0, stable: false };
  const mid = median(intervals);
  const kept = intervals.filter((d) => Math.abs(d - mid) <= mid * OUTLIER_RATIO);
  const mean = kept.reduce((a, b) => a + b, 0) / kept.length;
  const spread = Math.sqrt(kept.reduce((a, d) => a + (d - mean) ** 2, 0) / kept.length) / mean;
  return {
    bpm: Math.round((60000 / mean) * 10) / 10,
    taps: taps.length,
    rejected: intervals.length - kept.length,
    stable: kept.length + 1 >= STABLE_TAPS && spread <= STABLE_SPREAD,
  };
}

const near = (a: number, b: number) => Math.abs(a - b) <= b * MATCH_RATIO;

/**
 * How a tapped BPM reads against the listed one: the same, half of it (you
 * tapped every other beat, or the listing is double-time), double, or off.
 * `suggestion` is the tapped tempo at the listed one's octave when that
 * differs, e.g. tapped 62 against a listed 124 → "half", 124.
 */
export function compareTempo(tapped: number, listed: number | null): { relation: TempoRelation | null; suggestion: number | null } {
  if (!listed || listed <= 0) return { relation: null, suggestion: null };
  if (near(tapped, listed)) return { relation: "match", suggestion: null };
  if (near(tapped * 2, listed)) return { relation: "half", suggestion: Math.round(tapped * 20) / 10 };
  if (near(tapped / 2, listed)) return { relation: "double", suggestion: Math.round(tapped * 5) / 10 };
  return { relation: "off", suggestion: null };
}
