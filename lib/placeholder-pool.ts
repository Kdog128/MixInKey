/**
 * The hybrid placeholder pool (Ideas Backlog): the example tracks a search
 * box cycles through ("Try: Umoya — Amani Sol") mix real tracks from the
 * `tracks_cache` with the hard-coded `EXAMPLE_TRACK_POOL`, which stays the
 * seed and the fallback. Pure; `GET /api/placeholders` reads the cache and
 * calls it, and `usePlaceholderPool()` (`components/use-placeholder-pool.ts`)
 * gives a page the pool for `pickExampleTrack(current, pool)`.
 *
 * Rules: cached rows need a title and an artist short enough to read in a
 * placeholder (≤ 48 and ≤ 32 characters, after dropping version credits like
 * "(Extended Mix)" or " - Radio Edit"); duplicates (folded title + artist,
 * across both sources) are dropped; the result alternates cached and seed
 * tracks, cached first, until `size`, then tops up from whichever has more.
 * With an empty cache it is the seed pool. Deterministic for its input; the
 * picker adds the randomness.
 *
 * Used by the Set Planner's Add Track search. Compatibility's artist
 * placeholders (`components/compatibility-page.tsx`, the Compatibility dashboard agent's page) can
 * take `GET /api/placeholders?kind=artists` the same way.
 * Key exports: `hybridPlaceholderPool`, `hybridArtistPool`, `PLACEHOLDER_POOL_SIZE`.
 */
import { foldText } from "@/lib/dig/text";
import { EXAMPLE_ARTIST_POOL } from "@/lib/example-artist-placeholders";
import { EXAMPLE_TRACK_POOL, type ExampleTrackPlaceholder } from "@/lib/example-track-placeholders";

export const PLACEHOLDER_POOL_SIZE = 48;

const MAX_TITLE = 48;
const MAX_ARTIST = 32;
const VERSION = /\s*[([][^)\]]*(mix|edit|remix|version|dub|remaster(ed)?|vip)[^)\]]*[)\]]|\s+-\s+.*(mix|edit|remix|version|remaster(ed)?).*$/gi;

function clean(row: { title?: string | null; artist?: string | null }): ExampleTrackPlaceholder | null {
  const title = row.title?.replace(VERSION, "").trim() ?? "";
  const artist = row.artist?.split(/,\s*/)[0].trim() ?? "";
  return title && artist && title.length <= MAX_TITLE && artist.length <= MAX_ARTIST ? { title, artist } : null;
}

function interleave<T>(a: readonly T[], b: readonly T[], size: number, key: (item: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  const take = (item: T | undefined) => {
    if (item === undefined || out.length >= size) return;
    const k = key(item);
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push(item);
  };
  for (let i = 0; i < Math.max(a.length, b.length) && out.length < size; i++) {
    take(a[i]);
    take(b[i]);
  }
  return out;
}

export function hybridPlaceholderPool(
  cached: readonly { title?: string | null; artist?: string | null }[],
  seed: readonly ExampleTrackPlaceholder[] = EXAMPLE_TRACK_POOL,
  size = PLACEHOLDER_POOL_SIZE
): ExampleTrackPlaceholder[] {
  const real = cached.flatMap((row) => clean(row) ?? []);
  return interleave(real, seed, size, (t) => `${foldText(t.title)}|${foldText(t.artist)}`);
}

/** The same mix for artist names (Compatibility's "Try: Calvin Harris"). */
export function hybridArtistPool(
  cached: readonly { artist?: string | null }[],
  seed: readonly string[] = EXAMPLE_ARTIST_POOL,
  size = PLACEHOLDER_POOL_SIZE
): string[] {
  const real = cached.flatMap((row) => {
    const artist = row.artist?.split(/,\s*/)[0].trim() ?? "";
    return artist && artist.length <= MAX_ARTIST ? [artist] : [];
  });
  return interleave(real, seed, size, foldText);
}
