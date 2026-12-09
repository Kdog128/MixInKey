/**
 * Deezer public playlists — the co-occurrence source that works without
 * Spotify extended access. Deezer's API needs no key; it allows about 50
 * requests per 5 seconds per IP, so calls run 4 at a time within a 40-per-5 s
 * budget, and a quota error pauses them for 5 seconds.
 *
 * https://developers.deezer.com/api/search, /api/playlist/tracks
 */
import { createLimiter, createWindowBudget } from "@/lib/recs/limiter";

const API_BASE = "https://api.deezer.com";
const REQUEST_TIMEOUT_MS = 8000;
const QUOTA_COOLDOWN_MS = 5000;
/** Bigger playlists are usually unordered dumps; tiny ones say little. */
const MIN_TRACKS = 5;
const MAX_TRACKS = 400;

const limit = createLimiter(4);
const budget = createWindowBudget(40, 5000);
let cooldownUntil = 0;

interface DeezerError {
  error?: { code?: number; message?: string };
}

interface DeezerPlaylist {
  id?: number;
  title?: string;
  nb_tracks?: number;
  user?: { name?: string };
}

interface DeezerTrack {
  title?: string;
  title_short?: string;
  artist?: { name?: string };
}

export interface DeezerPlaylistSummary {
  id: string;
  name: string;
  owner: string;
}

export interface DeezerPlaylistTrack {
  title: string;
  artist: string;
}

async function deezerGet<T>(path: string, params: Record<string, string>): Promise<T | null> {
  if (Date.now() < cooldownUntil) return null;
  return limit(async () => {
    if (Date.now() < cooldownUntil || !budget.take()) return null;
    try {
      const res = await fetch(`${API_BASE}${path}?${new URLSearchParams(params)}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) {
        console.warn("[recs/deezer] Request failed:", { path, status: res.status });
        return null;
      }
      const data = (await res.json()) as T & DeezerError;
      if (data.error) {
        // Code 4 = "Quota limit exceeded".
        if (data.error.code === 4) cooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
        console.warn("[recs/deezer] API error:", { path, ...data.error });
        return null;
      }
      return data;
    } catch (err) {
      console.warn("[recs/deezer] Request error:", { path, err });
      return null;
    }
  });
}

/** User-made public playlists matching a query; null if skipped or failed. */
export async function searchDeezerPlaylists(query: string, count = 10): Promise<DeezerPlaylistSummary[] | null> {
  const data = await deezerGet<{ data?: DeezerPlaylist[] }>("/search/playlist", {
    q: query,
    limit: String(count),
  });
  if (!data) return null;
  return (data.data ?? []).flatMap((playlist) => {
    const owner = playlist.user?.name?.trim() ?? "";
    const size = playlist.nb_tracks ?? 0;
    // Deezer's own editorial accounts are named "Deezer …".
    if (!playlist.id || /^deezer\b/i.test(owner) || size < MIN_TRACKS || size > MAX_TRACKS) return [];
    return [{ id: String(playlist.id), name: playlist.title ?? "", owner }];
  });
}

/** A playlist's tracks in order (first `max`); null if skipped or failed. */
export async function getDeezerPlaylistTracks(playlistId: string, max = 200): Promise<DeezerPlaylistTrack[] | null> {
  const data = await deezerGet<{ data?: DeezerTrack[] }>(`/playlist/${encodeURIComponent(playlistId)}/tracks`, {
    limit: String(max),
  });
  if (!data) return null;
  return (data.data ?? []).flatMap((track) => {
    const title = (track.title ?? track.title_short)?.trim();
    const artist = track.artist?.name?.trim();
    return title && artist ? [{ title, artist }] : [];
  });
}
