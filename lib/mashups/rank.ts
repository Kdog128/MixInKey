/**
 * Mashup scoring (pure): how well a vocal sits on an instrumental.
 *
 * - Key fit: the Camelot match as is when the keys mix, else the smallest
 *   Phase 11 key shift for the vocal that makes them mix
 *   (`suggestKeyShift`, ±3 semitones, key lock on), less 5 points a
 *   semitone. No fit, no match.
 * - BPM: within ±3 BPM (the vocal is stretched to the instrumental's tempo).
 * - Genre: a shared genre; energy: closeness on ReccoBeats' 0–1 scale.
 *
 * Score = 45 × key + 25 × BPM + 15 × genre + 15 × energy (0–100); an unknown
 * genre or energy scores half.
 *
 * Used by `lib/mashups/find.ts` and the idea card. Key exports: `MAX_BPM_GAP`,
 * `WEIGHTS`, `vocalKeyFit`, `shiftedVocalKey`, `sharedGenres`, `scoreMatch`.
 */
import type { CamelotKey } from "@/lib/camelot";
import { getKeyCompatibility, parseMusicalKeyString } from "@/lib/camelot";
import { MIXABLE_KEY_SCORE, shiftKey, suggestKeyShift } from "@/lib/key-shift";
import type { KeyFit } from "@/lib/mashups/model";

export const MAX_BPM_GAP = 3;
export const WEIGHTS = { key: 45, bpm: 25, genre: 15, energy: 15 } as const;
const SHIFT_COST = 5;
/** Energy gap that scores zero. */
const ENERGY_SPAN = 0.5;

/** The vocal over the instrumental, shifted if that's what makes them mix; null when nothing within ±3 semitones does. */
export function vocalKeyFit(instrumental: CamelotKey, vocal: CamelotKey, vocalBpm: number | null): KeyFit | null {
  const compat = getKeyCompatibility(instrumental, vocal);
  if (compat.score >= MIXABLE_KEY_SCORE) return { type: compat.type, label: compat.label, score: compat.score, shift: null };
  const shift = suggestKeyShift(instrumental, vocal, vocalBpm);
  if (!shift) return null;
  return {
    type: shift.compat.type,
    label: shift.compat.label,
    score: shift.compat.score - SHIFT_COST * Math.abs(shift.semitones),
    shift: { semitones: shift.semitones, key: shift.key.label },
  };
}

/** Where a saved shift takes the vocal (e.g. 3B −1 → 8B), or null when its key is unknown. */
export function shiftedVocalKey(vocalCamelot: string | null, semitones: number): string | null {
  const key = vocalCamelot ? parseMusicalKeyString(vocalCamelot) : null;
  return key ? shiftKey(key, semitones).label : null;
}

const fold = (genre: string) => genre.trim().toLowerCase();

/** Genres in both lists, as `b` first spells them. */
export function sharedGenres(a: string[], b: string[]): string[] {
  const mine = new Set(a.map(fold));
  const seen = new Set<string>();
  return b.filter((g) => mine.has(fold(g)) && !seen.has(fold(g)) && seen.add(fold(g)));
}

export function scoreMatch({
  key,
  bpmGap,
  genres,
  energy,
}: {
  key: KeyFit;
  bpmGap: number;
  /** Shared genres, or null when either track's genres are unknown. */
  genres: string[] | null;
  /** Both energies, or null when either is unknown. */
  energy: [number, number] | null;
}): number {
  const genre = genres == null ? 0.5 : genres.length > 0 ? 1 : 0;
  const closeness = energy == null ? 0.5 : Math.max(0, 1 - Math.abs(energy[0] - energy[1]) / ENERGY_SPAN);
  const tempo = Math.max(0, 1 - Math.abs(bpmGap) / (2 * MAX_BPM_GAP));
  return Math.round((WEIGHTS.key * key.score) / 100 + WEIGHTS.bpm * tempo + WEIGHTS.genre * genre + WEIGHTS.energy * closeness);
}
