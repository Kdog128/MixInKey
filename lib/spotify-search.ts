/**
 * Track search behind `GET /api/spotify/search`: Spotify's catalog search with
 * our app token, falling back to iTunes when Spotify answers 429 (or is
 * cooling down after one — `providerFetch`, `lib/http/backoff.ts`).
 *
 * Answers come from an in-memory LRU per server instance — Spotify results
 * for 10 minutes, iTunes fallbacks for 1 minute so Spotify is asked again
 * soon — and identical searches in flight share one call. Together with the
 * search box's debounce and its own cache (`lib/search-cache.ts`) this keeps
 * typeahead from tripping Spotify's rate limit. Server only.
 *
 * Key exports: `searchTracks`, `SearchAnswer`, `SpotifySearchError`,
 * `searchCacheKey`, `resetSearchCache`.
 */
import { getSpotifyToken } from "@/lib/spotify-auth";
import { mapSpotifyTrack, type SpotifyApiTrack, type SpotifyTrackResult } from "@/lib/spotify-track";
import { providerFetch } from "@/lib/http/backoff";
import { TtlCache } from "@/lib/lru-cache";

const LIMIT = 8;
const SPOTIFY_TTL_MS = 10 * 60_000;
const FALLBACK_TTL_MS = 60_000;
const MAX_ENTRIES = 500;

export interface SearchAnswer {
  tracks: SpotifyTrackResult[];
  source: "spotify" | "itunes";
}

/** Spotify refused the search for a reason other than its rate limit. */
export class SpotifySearchError extends Error {
  constructor(readonly status: number) {
    super(`Spotify search failed (${status})`);
  }
}

interface ITunesSearchResult {
  trackId: number;
  trackName: string;
  artistName: string;
  collectionName: string;
  artworkUrl100?: string;
  trackTimeMillis?: number;
  isrcCode?: string;
}

function mapITunesTrack(track: ITunesSearchResult): SpotifyTrackResult & { spotify_id: null } {
  return {
    id: String(track.trackId),
    name: track.trackName,
    artist: track.artistName,
    artist_id: null,
    album: track.collectionName,
    image: track.artworkUrl100 ? track.artworkUrl100.replace("100x100", "640x640") : null,
    preview_url: null,
    duration_ms: track.trackTimeMillis ?? 0,
    popularity: 0,
    explicit: false,
    release_date: null,
    isrc: track.isrcCode?.trim() || null,
    spotify_id: null,
  };
}

async function searchITunes(query: string): Promise<SpotifyTrackResult[]> {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=${LIMIT}`;
  const res = await providerFetch("itunes", url, { cache: "no-store" });
  if (!res.ok) {
    console.error("[search] iTunes fallback failed:", { status: res.status });
    return [];
  }
  const data = (await res.json()) as { results?: ITunesSearchResult[] };
  return (data.results ?? []).slice(0, LIMIT).map(mapITunesTrack);
}

async function searchSpotify(query: string, market: string): Promise<SearchAnswer> {
  const token = await getSpotifyToken();
  const url = `https://api.spotify.com/v1/search?q=${encodeURIComponent(query)}&type=track&limit=${LIMIT}&market=${encodeURIComponent(market)}`;
  const res = await providerFetch("spotify", url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (res.status === 429) {
    await res.body?.cancel().catch(() => undefined);
    console.warn("[search] Spotify is rate-limiting search; answering from iTunes");
    return { tracks: await searchITunes(query), source: "itunes" };
  }
  if (!res.ok) {
    console.error("[search] Spotify search failed:", { status: res.status, body: (await res.text().catch(() => "")).slice(0, 200) });
    throw new SpotifySearchError(res.status);
  }
  const data = (await res.json()) as { tracks?: { items?: SpotifyApiTrack[] } };
  return { tracks: (data.tracks?.items ?? []).map(mapSpotifyTrack), source: "spotify" };
}

const cache = new TtlCache<string, SearchAnswer>(MAX_ENTRIES, SPOTIFY_TTL_MS);
const inFlight = new Map<string, Promise<SearchAnswer>>();

/** Searches differing only in case or spacing share a cache entry. */
export const searchCacheKey = (query: string, market: string) => `${market}\u0000${query.trim().toLowerCase().replace(/\s+/g, " ")}`;

/** Up to 8 tracks for `query`, cached; throws `SpotifySearchError` or the token error. */
export async function searchTracks(query: string, market = process.env.SPOTIFY_MARKET ?? "US"): Promise<SearchAnswer & { cached: boolean }> {
  const key = searchCacheKey(query, market);
  const hit = cache.get(key);
  if (hit) return { ...hit, cached: true };
  let pending = inFlight.get(key);
  if (!pending) {
    pending = searchSpotify(query.trim(), market)
      .then((answer) => {
        cache.set(key, answer, answer.source === "spotify" ? SPOTIFY_TTL_MS : FALLBACK_TTL_MS);
        return answer;
      })
      .finally(() => inFlight.delete(key));
    inFlight.set(key, pending);
  }
  return { ...(await pending), cached: false };
}

/** Forgets every cached search (tests). */
export function resetSearchCache(): void {
  cache.clear();
  inFlight.clear();
}
