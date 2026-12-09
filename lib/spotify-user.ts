/**
 * What MixInKey does with a connected Spotify account (server only): recently
 * played tracks for search, top artists for the taste profile, recent + top
 * tracks as personal seeds for the recommendation adapter, and a set or pool
 * exported to a new public playlist (created with `POST /me/playlists`,
 * filled 100 tracks at a time with `POST /playlists/{id}/items`, the
 * February 2026 endpoints). Tokens come from `lib/spotify-session.ts`.
 *
 * Every Spotify refusal becomes a `SpotifyUserError` with a code the UI can
 * explain: `not_connected`, `expired` (401: the session is cleared),
 * `not_allowlisted` (403 on the Personal tier: only the owner and 5
 * allow-listed accounts), `scope` (403 for a missing permission: reconnect),
 * `rate_limited` (429, with Retry-After; a quota error isn't retried) or
 * `failed`.
 *
 * Key exports: `getRecentlyPlayed`, `getTopArtists`, `personalSeeds`,
 * `personalContext`, `exportPlaylist`, `playlistPlan`, `chunk`,
 * `userErrorFrom`, `spotifyErrorResponse`, `SpotifyUserError`,
 * `PersonalSeed`, `PlaylistExport`.
 */
import { NextResponse } from "next/server";
import { fetchLastFmArtistGenres } from "@/lib/lastfm";
import { clearSpotifySession, getUserAccessToken, readSpotifySession } from "@/lib/spotify-session";
import { mapSpotifyTrack, type SpotifyApiTrack, type SpotifyTrackResult } from "@/lib/spotify-track";
import { getCachedTrackRowsByIds } from "@/lib/tracks-cache";

const API = "https://api.spotify.com/v1";
/** Spotify's cap on uris per add-items request. */
export const PLAYLIST_BATCH = 100;

export type SpotifyErrorCode = "not_connected" | "expired" | "not_allowlisted" | "scope" | "rate_limited" | "failed";

const STATUS: Record<SpotifyErrorCode, number> = { not_connected: 401, expired: 401, not_allowlisted: 403, scope: 403, rate_limited: 429, failed: 502 };

export class SpotifyUserError extends Error {
  readonly status: number;
  constructor(
    readonly code: SpotifyErrorCode,
    message: string,
    readonly retryAfter: number | null = null
  ) {
    super(message);
    this.status = STATUS[code];
  }
}

/** Maps a failed Web API response to an error the DJ can act on. */
export async function userErrorFrom(res: Response): Promise<SpotifyUserError> {
  const body = (await res.json().catch(() => null)) as { error?: { message?: string; reason?: string } } | null;
  const message = body?.error?.message ?? "";
  if (res.status === 401) return new SpotifyUserError("expired", "Your Spotify connection has expired. Connect again in Settings.");
  if (res.status === 403) {
    return /scope/i.test(message)
      ? new SpotifyUserError("scope", "Spotify needs a fresh connection for this (a permission is missing). Disconnect and connect again in Settings.")
      : new SpotifyUserError("not_allowlisted", "Spotify refused this account. While MixInKey's Spotify app is on the Personal tier, only its owner and up to 5 allow-listed accounts can connect.");
  }
  if (res.status === 429) {
    const retryAfter = Number(res.headers.get("retry-after")) || null;
    return body?.error?.reason === "QUOTA_EXCEEDED"
      ? new SpotifyUserError("rate_limited", "MixInKey's Spotify quota is used up for now. Try again later.")
      : new SpotifyUserError("rate_limited", `Spotify is rate-limiting requests. Try again in ${retryAfter ?? 30} seconds.`, retryAfter);
  }
  return new SpotifyUserError("failed", `Spotify didn't answer (${res.status}). Try again in a moment.`);
}

async function userApi<T>(path: string, init: { method?: "GET" | "POST"; body?: unknown } = {}): Promise<T> {
  const token = await getUserAccessToken();
  if (!token) throw new SpotifyUserError("not_connected", "Connect Spotify in Settings first.");
  const res = await fetch(`${API}${path}`, {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  if (res.ok) return (await res.json()) as T;
  const error = await userErrorFrom(res);
  if (error.code === "expired") await clearSpotifySession();
  throw error;
}

/** `{ error, code }` with the error's status; anything that isn't a `SpotifyUserError` is a 502. */
export function spotifyErrorResponse(err: unknown, label: string): NextResponse {
  const error = err instanceof SpotifyUserError ? err : new SpotifyUserError("failed", "Spotify didn't answer. Try again in a moment.");
  if (!(err instanceof SpotifyUserError)) console.warn(`[spotify] ${label} failed:`, err instanceof Error ? err.message : String(err));
  return NextResponse.json({ error: error.message, code: error.code }, { status: error.status, headers: error.retryAfter ? { "retry-after": String(error.retryAfter) } : undefined });
}

/** The DJ's last plays, newest first, one per track. */
export async function getRecentlyPlayed(limit = 8): Promise<SpotifyTrackResult[]> {
  const data = await userApi<{ items?: { track?: SpotifyApiTrack | null }[] }>(`/me/player/recently-played?limit=${Math.min(limit * 2, 50)}`);
  const seen = new Set<string>();
  return (data.items ?? [])
    .flatMap(({ track }) => (track?.id && !seen.has(track.id) && seen.add(track.id) ? [mapSpotifyTrack(track)] : []))
    .slice(0, limit);
}

export type TimeRange = "short_term" | "medium_term" | "long_term";

/**
 * Top artists with their genres. Personal-tier apps may get artists without
 * `genres` (`qa/SPOTIFY_ACCESS.md`); those borrow Last.fm's tags (top 8 only).
 */
export async function getTopArtists(range: TimeRange = "medium_term", limit = 20): Promise<{ name: string; genres: string[] }[]> {
  const data = await userApi<{ items?: { name?: string; genres?: string[] }[] }>(`/me/top/artists?time_range=${range}&limit=${limit}`);
  const artists = (data.items ?? []).flatMap((a) => (a.name ? [{ name: a.name, genres: a.genres ?? [] }] : []));
  return Promise.all(artists.map(async (a, i) => (a.genres.length > 0 || i >= 8 ? a : { ...a, genres: await fetchLastFmArtistGenres(a.name) })));
}

async function getTopTracks(range: TimeRange = "short_term", limit = 10): Promise<SpotifyTrackResult[]> {
  const data = await userApi<{ items?: SpotifyApiTrack[] }>(`/me/top/tracks?time_range=${range}&limit=${limit}`);
  return (data.items ?? []).filter((t) => t?.id).map(mapSpotifyTrack);
}

/** A track from the DJ's own listening, shaped as a recommendation seed; BPM and key come from `tracks_cache` when it has them. */
export interface PersonalSeed {
  spotify_id: string;
  title: string;
  artist: string;
  album: string;
  bpm: number | null;
  camelot: string | null;
  release_date: string | null;
  artwork_url: string | null;
  from: "recent" | "top";
}

/** Recently played first, then short-term top tracks, one per track. */
export async function personalSeeds(): Promise<PersonalSeed[]> {
  const [recent, top] = await Promise.all([getRecentlyPlayed(10), getTopTracks("short_term", 10)]);
  const seen = new Set<string>();
  const tracks = [...recent.map((t) => ({ t, from: "recent" as const })), ...top.map((t) => ({ t, from: "top" as const }))].filter(({ t }) => !seen.has(t.id) && seen.add(t.id));
  const cached = await getCachedTrackRowsByIds(tracks.map(({ t }) => t.id));
  return tracks.map(({ t, from }) => {
    const row = cached.get(t.id);
    return { spotify_id: t.id, title: t.name, artist: t.artist, album: t.album, bpm: row?.bpm ?? null, camelot: row?.camelot_label ?? null, release_date: t.release_date, artwork_url: t.image, from };
  });
}

export interface PersonalContext {
  /** The recs engine reads the DJ's own playlists with it. */
  userToken: string | null;
  seeds: PersonalSeed[];
}

const SEED_TTL_MS = 10 * 60_000;
const seedMemo = new Map<string, { at: number; seeds: PersonalSeed[] }>();

/**
 * The DJ's listening for `lib/recs-client.ts`: their token and seeds, the
 * seeds memoized per Spotify user for 10 minutes (the planner asks often).
 * Empty — never an error — when not connected, outside a request, or when
 * Spotify fails.
 */
export async function personalContext(): Promise<PersonalContext> {
  try {
    const session = await readSpotifySession();
    if (!session) return { userToken: null, seeds: [] };
    const userToken = await getUserAccessToken();
    if (!userToken) return { userToken: null, seeds: [] };
    const memo = seedMemo.get(session.user.id);
    if (memo && Date.now() - memo.at < SEED_TTL_MS) return { userToken, seeds: memo.seeds };
    const seeds = await personalSeeds();
    seedMemo.set(session.user.id, { at: Date.now(), seeds });
    return { userToken, seeds };
  } catch {
    return { userToken: null, seeds: [] };
  }
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
}

const SPOTIFY_ID = /^[0-9A-Za-z]{22}$/;

export interface PlaylistTrack {
  spotify_id: string | null;
  title: string;
  artist: string;
}

/** Track uris in order, and the tracks that can't go on a Spotify playlist (no Spotify id). */
export function playlistPlan(tracks: readonly PlaylistTrack[]) {
  const uris: string[] = [];
  const missing: { title: string; artist: string }[] = [];
  for (const track of tracks) {
    if (track.spotify_id && SPOTIFY_ID.test(track.spotify_id)) uris.push(`spotify:track:${track.spotify_id}`);
    else missing.push({ title: track.title, artist: track.artist });
  }
  return { uris, missing };
}

export interface PlaylistExport {
  id: string;
  url: string;
  name: string;
  added: number;
  missing: { title: string; artist: string }[];
}

/** Creates a public playlist on the DJ's account and adds the tracks in order, 100 per request. */
export async function exportPlaylist({ name, description, tracks }: { name: string; description: string; tracks: readonly PlaylistTrack[] }): Promise<PlaylistExport> {
  const { uris, missing } = playlistPlan(tracks);
  const playlist = await userApi<{ id: string; name?: string; external_urls?: { spotify?: string } }>("/me/playlists", { method: "POST", body: { name, description, public: true } });
  for (const batch of chunk(uris, PLAYLIST_BATCH)) {
    await userApi(`/playlists/${encodeURIComponent(playlist.id)}/items`, { method: "POST", body: { uris: batch } });
  }
  return { id: playlist.id, url: playlist.external_urls?.spotify ?? `https://open.spotify.com/playlist/${playlist.id}`, name: playlist.name ?? name, added: uris.length, missing };
}
