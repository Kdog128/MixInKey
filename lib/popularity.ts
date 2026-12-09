/**
 * The popularity slider's filter (underground 0 ←→ 100 mainstream) for lists
 * of tracks that carry Spotify popularity: search results and
 * Recommendations. Dig research uses the same 0–100 value through the brief
 * (`lib/dig/brief.ts`), where it shapes the prompts instead of filtering.
 *
 * A target keeps tracks within `POPULARITY_WINDOW` of it, in their original
 * order. Tracks with no popularity (null, or 0: iTunes fallback results and
 * cache rows that never saw Spotify) are kept — the filter can't place them —
 * and when no track has a popularity at all the filter is reported as
 * unavailable rather than hiding nothing silently.
 *
 * Used by `components/track-search.tsx` and `app/recommendations/page.tsx`
 * with `components/popularity-slider.tsx`. Key exports: `filterByPopularity`,
 * `POPULARITY_WINDOW`, `PopularityFilterResult`.
 */

/** How far from the slider's value a track may sit and still show. */
export const POPULARITY_WINDOW = 30;

export interface PopularityFilterResult<T> {
  tracks: T[];
  /** Tracks hidden by the filter. */
  hidden: number;
  /** False when no track has a popularity, so the filter can't apply. */
  available: boolean;
}

const known = (popularity: number | null | undefined): popularity is number =>
  typeof popularity === "number" && Number.isFinite(popularity) && popularity > 0;

export function filterByPopularity<T extends { popularity?: number | null }>(
  tracks: readonly T[],
  target: number | null,
  window = POPULARITY_WINDOW
): PopularityFilterResult<T> {
  const available = tracks.some((track) => known(track.popularity));
  if (target == null || !available) return { tracks: tracks.slice(), hidden: 0, available };
  const kept = tracks.filter((track) => !known(track.popularity) || Math.abs(track.popularity - target) <= window);
  return { tracks: kept, hidden: tracks.length - kept.length, available };
}
