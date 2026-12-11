/**
 * "In your library": What's Next lifts picks the DJ already owns. The library
 * scan never leaves the browser (`lib/library/`), so the What's Next card asks
 * the engine for `LIBRARY_POOL` verified picks instead of 3, matches them to
 * the scan (`matchLibrary`, the Prep library check's matcher) and shows the
 * best 3 after adding `OWNED_LIFT` to owned ones, which it marks `in_library`.
 * Pure; used by `components/compatibility-card.tsx`.
 */
import { isOwned, matchLibrary } from "@/lib/library/match";
import type { LibraryFile } from "@/lib/library/scan";

export const OWNED_LIFT = 0.1;
/** Verified picks asked for when a library scan is in the browser. */
export const LIBRARY_POOL = 6;

interface Pick {
  spotify_id: string;
  name: string;
  artist: string;
  bpm?: number | null;
  score?: number;
}

/** The best `count` picks once owned ones are lifted, best first; owned ones get `in_library`. */
export function liftOwned<T extends Pick>(picks: readonly T[], files: readonly LibraryFile[], count: number): Array<T & { in_library?: true }> {
  const matches = matchLibrary(
    picks.map((p) => ({ key: p.spotify_id, title: p.name, artist: p.artist, bpm: p.bpm })),
    files
  );
  return picks
    .map((pick, order) => {
      const owned = isOwned(matches.get(pick.spotify_id));
      return { pick: owned ? { ...pick, in_library: true as const } : pick, rank: (pick.score ?? 0) + (owned ? OWNED_LIFT : 0), order };
    })
    .sort((a, b) => b.rank - a.rank || a.order - b.order)
    .slice(0, count)
    .map(({ pick }) => pick);
}
