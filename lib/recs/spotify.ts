/**
 * Rate-limited Spotify track search for the recommendation engine.
 *
 * Every recommendation lookup shares one limiter (5 in flight), retries 429s
 * with backoff, and after a 429 stops searching until Spotify's `Retry-After`
 * passes, so recommendation traffic never starves the app's own search box.
 * Results (including misses) are memoized per server instance.
 */
import { createLimiter, fetchWithBackoff } from "@/lib/recs/limiter";
import { detectMixSegment } from "@/lib/recs/mix-segment";
import { cleanTitle, foldText, primaryArtist, splitArtists } from "@/lib/recs/normalize";
import { getSpotifyToken } from "@/lib/spotify-auth";
import { mapSpotifyTrack, type SpotifyApiTrack, type SpotifyTrackResult } from "@/lib/spotify-track";

export const SPOTIFY_SEARCH_CONCURRENCY = 5;
const SEARCH_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const SEARCH_CACHE_MAX = 1000;
const SEARCH_TIMEOUT_MS = 8000;

const limit = createLimiter(SPOTIFY_SEARCH_CONCURRENCY);
const cache = new Map<string, { track: SpotifyTrackResult | null; expires: number }>();
let cooldownUntil = 0;

export function spotifyCoolingDown(now = Date.now()): boolean {
  return now < cooldownUntil;
}

/** Back off all recommendation calls to Spotify for `ms`. */
export function noteSpotifyRateLimit(ms: number, now = Date.now()): void {
  cooldownUntil = Math.max(cooldownUntil, now + ms);
}

/** Clears memoized searches and any cooldown (tests). */
export function resetSpotifySearchState(): void {
  cache.clear();
  cooldownUntil = 0;
}

function remember(key: string, track: SpotifyTrackResult | null): SpotifyTrackResult | null {
  if (cache.size >= SEARCH_CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(key, { track, expires: Date.now() + SEARCH_CACHE_TTL_MS });
  return track;
}

/** Best item credited to `artist`, preferring the original over DJ-mix segments. */
export function pickSearchMatch(items: SpotifyApiTrack[], artist: string): SpotifyTrackResult | null {
  const wanted = foldText(primaryArtist(artist));
  const credited = items
    .filter((item) => item?.id)
    .map(mapSpotifyTrack)
    .filter((track) => splitArtists(track.artist).some((name) => foldText(name) === wanted));
  return (
    credited.find((track) => !detectMixSegment(track).lowConfidence) ?? credited[0] ?? null
  );
}

/** Spotify's track for a title/artist pair, or null when absent or rate-limited. */
export async function searchSpotifyTrack(
  title: string,
  artist: string
): Promise<SpotifyTrackResult | null> {
  const name = cleanTitle(title);
  const lead = primaryArtist(artist);
  if (!name || !lead) return null;

  const key = `${foldText(name)}::${foldText(lead)}`;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.track;
  if (spotifyCoolingDown()) return null;

  return limit(async () => {
    if (spotifyCoolingDown()) return null;
    try {
      return remember(key, await search(name, lead));
    } catch (err) {
      console.warn("[recs/spotify] Search error:", { name, lead, err });
      return null;
    }
  });
}

/** One search request; null result is a definitive miss, errors throw. */
async function search(name: string, lead: string): Promise<SpotifyTrackResult | null> {
  const token = await getSpotifyToken();
  const market = process.env.SPOTIFY_MARKET ?? "US";
  const params = new URLSearchParams({
    q: `track:${name} artist:${lead}`,
    type: "track",
    limit: "5",
    market,
  });
  const res = await fetchWithBackoff(
    `https://api.spotify.com/v1/search?${params}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
    },
    { onRateLimited: (ms) => noteSpotifyRateLimit(ms) }
  );
  if (!res.ok) throw new Error(`Spotify search ${res.status}`);
  const data = (await res.json()) as { tracks?: { items?: SpotifyApiTrack[] } };
  return pickSearchMatch(data.tracks?.items ?? [], lead);
}
