/**
 * The pool's four orders (Krate's sort menu plus "Current order"). Pure and
 * stable; tracks with no value for the sort key go last, in their current
 * order. Safe on client and server.
 *
 * - `current`: by `position` (the saved set order).
 * - `bpm`: low to high; ties by position.
 * - `energy`: warm-up to peak (energy 0–1 low to high); ties by BPM.
 * - `camelot`: around the wheel clockwise, starting at the key of the track
 *   that is first in the current order (so the set opens where it opened
 *   before), A before B within a number unless the start key is a B; ties by
 *   BPM.
 *
 * Used by `POST /api/gigs/[id]/order` (`{ sort }`) and the Dig UI. Key
 * exports: `sortPool`, `POOL_SORTS`, `PoolSort`.
 */
import { parseMusicalKeyString, type CamelotKey } from "@/lib/camelot";

export const POOL_SORTS = [
  { id: "current", label: "Current order" },
  { id: "bpm", label: "By BPM, low to high" },
  { id: "energy", label: "By energy, warm-up to peak" },
  { id: "camelot", label: "Around the Camelot wheel" },
] as const;

export type PoolSort = (typeof POOL_SORTS)[number]["id"];

export interface SortableTrack {
  position?: number | null;
  bpm: number | null;
  energy: number | null;
  camelot: string | null;
  musical_key?: string | null;
}

const keyOf = (track: SortableTrack): CamelotKey | null =>
  (track.camelot ? parseMusicalKeyString(track.camelot) : null) ??
  (track.musical_key ? parseMusicalKeyString(track.musical_key) : null);

/** Ascending on `value`, nulls last, then on the tie-breakers, then input order. */
function by<T>(tracks: readonly T[], ...keys: ((track: T) => number | null)[]): T[] {
  return tracks
    .map((track, index) => ({ track, index, values: keys.map((key) => key(track)) }))
    .sort((a, b) => {
      for (let i = 0; i < keys.length; i++) {
        const [x, y] = [a.values[i], b.values[i]];
        if (x == null || y == null) {
          if (x == null && y == null) continue;
          return x == null ? 1 : -1;
        }
        if (x !== y) return x - y;
      }
      return a.index - b.index;
    })
    .map(({ track }) => track);
}

const position = (track: SortableTrack) => track.position ?? null;

export function sortPool<T extends SortableTrack>(tracks: readonly T[], sort: PoolSort): T[] {
  const current = by(tracks, position);
  switch (sort) {
    case "current":
      return current;
    case "bpm":
      return by(current, (t) => t.bpm);
    case "energy":
      return by(current, (t) => t.energy, (t) => t.bpm);
    case "camelot": {
      const start = current.map(keyOf).find((key) => key != null);
      if (!start) return current;
      const step = (track: T) => {
        const key = keyOf(track);
        if (!key) return null;
        return ((key.number - start.number + 12) % 12) * 2 + (key.letter === start.letter ? 0 : 1);
      };
      return by(current, step, (t) => t.bpm);
    }
  }
}
