/**
 * Spotify Web API access for the recommendation engine.
 *
 * Every call shares one guard so recommendation traffic can never starve the
 * app's own search box of Spotify quota:
 * - at most 5 requests in flight;
 * - a rolling budget (`SPOTIFY_RECS_BUDGET` per 30 s, default 60) — over it,
 *   calls are skipped rather than queued;
 * - 429s retry with backoff, and any 429 pauses all calls until `Retry-After`.
 *
 * Track searches (including misses) are memoized per server instance. See
 * `qa/SPOTIFY_ACCESS.md` for which endpoints an app on Spotify's Personal tier
 * may still call.
 */
import { createLimiter, createWindowBudget, fetchWithBackoff } from "@/lib/recs/limiter";
import { detectMixSegment } from "@/lib/recs/mix-segment";
import { cleanTitle, foldText, isNonRelease, primaryArtist, splitArtists, versionRank } from "@/lib/recs/normalize";
import { getSpotifyToken } from "@/lib/spotify-auth";
import { mapSpotifyTrack, type SpotifyApiTrack, type SpotifyTrackResult } from "@/lib/spotify-track";

export const SPOTIFY_SEARCH_CONCURRENCY = 5;
const BUDGET_WINDOW_MS = 30_000;
const SEARCH_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const SEARCH_CACHE_MAX = 1000;
const REQUEST_TIMEOUT_MS = 8000;
const API_BASE = "https://api.spotify.com/v1";

const limit = createLimiter(SPOTIFY_SEARCH_CONCURRENCY);
let budget = createWindowBudget(budgetSize(), BUDGET_WINDOW_MS);
const cache = new Map<string, { track: SpotifyTrackResult | null; expires: number }>();
let cooldownUntil = 0;

function budgetSize(): number {
  const size = Number.parseInt(process.env.SPOTIFY_RECS_BUDGET ?? "", 10);
  return Number.isFinite(size) && size > 0 ? size : 60;
}

export function spotifyCoolingDown(now = Date.now()): boolean {
  return now < cooldownUntil;
}

/** Back off all recommendation calls to Spotify for `ms`. */
export function noteSpotifyRateLimit(ms: number, now = Date.now()): void {
  cooldownUntil = Math.max(cooldownUntil, now + ms);
}

/** Clears memoized searches, the budget and any cooldown (tests). */
export function resetSpotifySearchState(): void {
  cache.clear();
  cooldownUntil = 0;
  budget = createWindowBudget(budgetSize(), BUDGET_WINDOW_MS);
}

/** `skipped`: not sent (cooling down or over budget). `error`: network failure or timeout. */
export type SpotifyResult<T> = { ok: true; data: T } | { ok: false; status: number | "skipped" | "error" };

/**
 * GET a Web API path through the shared guard, with the app token or a
 * signed-in user's token.
 */
export async function spotifyGet<T>(
  path: string,
  params: Record<string, string> = {},
  { userToken }: { userToken?: string } = {}
): Promise<SpotifyResult<T>> {
  if (spotifyCoolingDown()) return { ok: false, status: "skipped" };
  return limit(async () => {
    if (spotifyCoolingDown() || !budget.take()) return { ok: false, status: "skipped" } as const;
    try {
      const token = userToken ?? (await getSpotifyToken());
      const query = new URLSearchParams(params).toString();
      const res = await fetchWithBackoff(
        `${API_BASE}${path}${query ? `?${query}` : ""}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        },
        { onRateLimited: (ms) => noteSpotifyRateLimit(ms) }
      );
      if (!res.ok) {
        console.warn("[recs/spotify] Request failed:", { path, status: res.status });
        return { ok: false, status: res.status } as const;
      }
      return { ok: true, data: (await res.json()) as T } as const;
    } catch (err) {
      console.warn("[recs/spotify] Request error:", { path, err });
      return { ok: false, status: "error" } as const;
    }
  });
}

function remember(key: string, track: SpotifyTrackResult | null): SpotifyTrackResult | null {
  if (cache.size >= SEARCH_CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(key, { track, expires: Date.now() + SEARCH_CACHE_TTL_MS });
  return track;
}

/**
 * Best item credited to `artist`: a real release (no DJ-mix cuts or stream
 * uploads). With `title`, the recording it names comes first (a remix asked
 * for is that remix); after that, the original or extended mix over edits
 * and remixes.
 */
export function pickSearchMatch(items: SpotifyApiTrack[], artist: string, title?: string): SpotifyTrackResult | null {
  const wanted = foldText(primaryArtist(artist));
  // The recording asked for comes first: a search for "Song (X Remix)" must not settle on "Song".
  const recording = title ? foldText(cleanTitle(title)) : null;
  const elsewhere = (track: SpotifyTrackResult) => (recording && foldText(cleanTitle(track.name)) !== recording ? 1 : 0);
  const releases = items
    .filter((item) => item?.id)
    .map(mapSpotifyTrack)
    .filter((track) => splitArtists(track.artist).some((name) => foldText(name) === wanted))
    .filter((track) => !detectMixSegment(track).lowConfidence && !isNonRelease(track.name, track.album));
  return releases.map((track, i) => ({ track, rank: elsewhere(track) * 10_000 + versionRank(track.name) * 100 + i })).sort((a, b) => a.rank - b.rank)[0]
    ?.track ?? null;
}

const market = () => process.env.SPOTIFY_MARKET ?? "US";

/** Spotify's track for a title/artist pair, or null when absent, skipped or failed. */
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

  const res = await spotifyGet<{ tracks?: { items?: SpotifyApiTrack[] } }>("/search", {
    q: `track:${name} artist:${lead}`,
    type: "track",
    limit: "5",
    market: market(),
  });
  return res.ok ? remember(key, pickSearchMatch(res.data.tracks?.items ?? [], lead, name)) : null;
}

export interface SpotifyPlaylistSummary {
  id: string;
  name: string;
  owner: string;
  /** Owned by the signed-in user or collaborative (only set for `/me/playlists`). */
  readable: boolean;
}

interface ApiPlaylist {
  id?: string;
  name?: string;
  collaborative?: boolean;
  owner?: { id?: string; display_name?: string };
}

function toSummary(playlist: ApiPlaylist | null, me?: string): SpotifyPlaylistSummary[] {
  if (!playlist?.id) return [];
  return [
    {
      id: playlist.id,
      name: playlist.name ?? "",
      owner: playlist.owner?.display_name ?? playlist.owner?.id ?? "",
      readable: Boolean(playlist.collaborative) || (me != null && playlist.owner?.id === me),
    },
  ];
}

/** Public playlists matching a query (Spotify-owned editorial ones excluded); null if skipped or failed. */
export async function searchSpotifyPlaylists(
  query: string,
  count = 10
): Promise<SpotifyPlaylistSummary[] | null> {
  const res = await spotifyGet<{ playlists?: { items?: Array<ApiPlaylist | null> } }>("/search", {
    q: query,
    type: "playlist",
    limit: String(Math.min(count, 10)),
    market: market(),
  });
  if (!res.ok) return null;
  return (res.data.playlists?.items ?? [])
    .flatMap((item) => toSummary(item))
    .filter((playlist) => playlist.owner.toLowerCase() !== "spotify");
}

interface ApiPlaylistItem {
  item?: SpotifyApiTrack | null;
  /** Deprecated name for `item`; still returned by some tiers. */
  track?: SpotifyApiTrack | null;
}

/**
 * Tracks of a playlist, in order. `forbidden` when Spotify refuses to show the
 * contents (Personal-tier apps may only read the signed-in user's own and
 * collaborative playlists), null when skipped or failed.
 */
export async function getSpotifyPlaylistTracks(
  playlistId: string,
  { userToken }: { userToken?: string } = {}
): Promise<SpotifyTrackResult[] | "forbidden" | null> {
  const res = await spotifyGet<{ items?: ApiPlaylistItem[] }>(
    `/playlists/${encodeURIComponent(playlistId)}/items`,
    { limit: "100", market: market() },
    { userToken }
  );
  if (!res.ok) return res.status === 401 || res.status === 403 || res.status === 404 ? "forbidden" : null;
  return (res.data.items ?? []).flatMap(({ item, track }) => {
    const found = item ?? track;
    return found?.id && found.artists ? [mapSpotifyTrack(found)] : [];
  });
}

/**
 * The signed-in user's playlists (owned, collaborative and followed). null when
 * the token lacks `playlist-read-private`, or the call was skipped or failed.
 */
export async function getUserPlaylists(userToken: string): Promise<SpotifyPlaylistSummary[] | null> {
  const [me, res] = await Promise.all([
    spotifyGet<{ id?: string }>("/me", {}, { userToken }),
    spotifyGet<{ items?: Array<ApiPlaylist | null> }>("/me/playlists", { limit: "50" }, { userToken }),
  ]);
  if (!res.ok) return null;
  const myId = me.ok ? me.data.id : undefined;
  return (res.data.items ?? []).flatMap((item) => toSummary(item, myId));
}
