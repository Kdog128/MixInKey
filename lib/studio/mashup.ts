/**
 * Mashup maths: how fast and how far to pitch the vocal (track A) so it sits
 * on the instrumental (track B), and where it lands in samples. Rendering is
 * in `render.ts`; this file is pure.
 */
import { getKeyCompatibility, type CamelotKey, type KeyCompatibility } from "@/lib/camelot";
import { shiftKey } from "@/lib/key-shift";
import { barSeconds, barToSeconds, type BeatGrid } from "@/lib/studio/grid";

export interface TempoMatch {
  /** Playback rate for the vocal (instrumental BPM ÷ vocal BPM, as counted). */
  rate: number;
  /** How the vocal's BPM is counted against the instrumental. */
  mode: "straight" | "double" | "half";
}

/** The rate closest to 1 among counting the vocal straight, at double time and at half time. */
export function tempoMatch(vocalBpm: number, instrumentalBpm: number): TempoMatch {
  const options: TempoMatch[] = [
    { rate: instrumentalBpm / vocalBpm, mode: "straight" },
    { rate: instrumentalBpm / (vocalBpm * 2), mode: "double" },
    { rate: instrumentalBpm / (vocalBpm / 2), mode: "half" },
  ];
  return options.reduce((best, o) => (Math.abs(Math.log(o.rate)) < Math.abs(Math.log(best.rate)) ? o : best));
}

export interface VocalKeyShift {
  semitones: number;
  key: CamelotKey;
  compat: KeyCompatibility;
}

/**
 * Smallest pitch shift (−6…+6) that puts the vocal in the instrumental's key
 * or its relative, preferring the same key, then shifting down.
 */
export function vocalKeyShift(vocal: CamelotKey, instrumental: CamelotKey): VocalKeyShift {
  const candidates: VocalKeyShift[] = [];
  for (let s = -6; s <= 6; s++) {
    const key = shiftKey(vocal, s);
    const compat = getKeyCompatibility(instrumental, key);
    if (compat.type === "perfect" || compat.type === "relative") candidates.push({ semitones: s, key, compat });
  }
  candidates.sort(
    (a, b) =>
      Math.abs(a.semitones) - Math.abs(b.semitones) ||
      Number(b.compat.type === "perfect") - Number(a.compat.type === "perfect") ||
      a.semitones - b.semitones
  );
  return candidates[0];
}

export interface Placement {
  /** Vocal section in A: first bar and length in bars. */
  vocalStart: number;
  bars: number;
  /** Bar of B where the vocal's first bar lands. */
  landing: number;
  /** Extra nudge in milliseconds (positive = later). */
  nudgeMs: number;
}

/** Sample ranges for a placement: what to take from A and where it goes in B. */
export function placementSamples(
  placement: Placement,
  gridA: BeatGrid,
  gridB: BeatGrid,
  sampleRate: number
): { from: number; to: number; at: number; length: number } {
  const from = Math.round(barToSeconds(gridA, placement.vocalStart) * sampleRate);
  const to = Math.round(barToSeconds(gridA, placement.vocalStart + placement.bars) * sampleRate);
  const at = Math.round((barToSeconds(gridB, placement.landing) + placement.nudgeMs / 1000) * sampleRate);
  const length = Math.round(placement.bars * barSeconds(gridB.bpm) * sampleRate);
  return { from, to, at, length };
}

/**
 * How many of B's bars `vocalBars` of A's vocal fill once tempo-matched:
 * counted at double time each A bar spans two of B's, at half time half of one.
 */
export const barsOnB = (vocalBars: number, mode: TempoMatch["mode"]): number => vocalBars * (mode === "double" ? 2 : mode === "half" ? 0.5 : 1);

/**
 * The bars of B the placed vocal plays over (the default preview region and
 * the clip's width on the lane): from its landing bar to the end of the
 * stretched vocal, a positive nudge included, within B's `totalBars`.
 */
export function vocalRegion(placement: Placement, mode: TempoMatch["mode"], gridB: BeatGrid, totalBars: number): { from: number; to: number } {
  const nudgeBars = Math.max(0, placement.nudgeMs / 1000 / barSeconds(gridB.bpm));
  const end = placement.landing + barsOnB(placement.bars, mode) + nudgeBars;
  return { from: placement.landing, to: Math.min(totalBars, Math.ceil(end - 1e-9)) };
}
