/**
 * Last.fm API — https://www.last.fm/api
 *
 * Genres (artist tags), similar tracks, similar artists and artist top tracks.
 * Every lookup straightens quotes, strips mix/feat suffixes from titles, uses
 * the lead credited artist, and asks Last.fm to `autocorrect` misspellings.
 * All functions return empty results (never throw) when the key is missing or
 * Last.fm errors.
 */
import { detectMixSegment } from "@/lib/recs/mix-segment";
import { cleanTitle, primaryArtist, straightenQuotes } from "@/lib/recs/normalize";

const API_BASE = "https://ws.audioscrobbler.com/2.0/";
const REQUEST_TIMEOUT_MS = 8000;

/** Tags Last.fm users often add that aren't useful as genres. */
const IGNORED_TAGS = new Set([
  "seen live",
  "favourites",
  "favorite",
  "favorites",
  "awesome",
  "love",
  "amazing",
  "beautiful",
  "cool",
  "good",
  "great",
  "nice",
  "perfect",
  "best",
  "fun",
  "happy",
  "sad",
  "chill",
  "relax",
  "summer",
  "winter",
  "spring",
  "autumn",
  "party",
  "dance",
  "workout",
  "sleep",
  "study",
]);

type OneOrMany<T> = T | T[] | undefined;

interface LastFmTag {
  name?: string;
}

interface LastFmTrackItem {
  name?: string;
  match?: string | number;
  artist?: { name?: string } | string;
}

interface LastFmArtistItem {
  name?: string;
  match?: string | number;
}

interface LastFmResponse {
  artist?: { tags?: { tag?: OneOrMany<LastFmTag> } };
  similartracks?: { track?: OneOrMany<LastFmTrackItem> };
  similarartists?: { artist?: OneOrMany<LastFmArtistItem> };
  toptracks?: { track?: OneOrMany<LastFmTrackItem> };
  error?: number;
  message?: string;
}

export interface LastFmSimilarTrack {
  name: string;
  artist: string;
  /** Last.fm similarity, 0–1, when reported. */
  match?: number;
}

export interface LastFmSimilarArtist {
  name: string;
  match?: number;
}

function getApiKey(): string | null {
  const key = process.env.LASTFM_API_KEY?.trim();
  return key || null;
}

function lookupArtist(artist: string): string {
  return primaryArtist(straightenQuotes(artist));
}

function toList<T>(raw: OneOrMany<T>): T[] {
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}

function parseMatch(value: string | number | undefined): number | undefined {
  const match = typeof value === "string" ? Number.parseFloat(value) : value;
  return match != null && Number.isFinite(match) ? match : undefined;
}

function toTracks(raw: OneOrMany<LastFmTrackItem>): LastFmSimilarTrack[] {
  return toList(raw).flatMap((item) => {
    const name = item.name?.trim();
    const artist = (typeof item.artist === "string" ? item.artist : item.artist?.name)?.trim();
    if (!name || !artist) return [];
    const match = parseMatch(item.match);
    return [match == null ? { name, artist } : { name, artist, match }];
  });
}

/** GET a Last.fm method with `autocorrect=1`; null on missing key or any error. */
async function lastFmGet(
  method: string,
  params: Record<string, string>
): Promise<LastFmResponse | null> {
  const apiKey = getApiKey();
  if (!apiKey) {
    console.warn("[lastfm] LASTFM_API_KEY is not set");
    return null;
  }

  const query = new URLSearchParams({
    method,
    ...params,
    autocorrect: "1",
    api_key: apiKey,
    format: "json",
  });

  try {
    const res = await fetch(`${API_BASE}?${query}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.warn(`[lastfm] ${method} failed:`, { status: res.status, ...params });
      return null;
    }
    const data = (await res.json()) as LastFmResponse;
    if (data.error) {
      console.warn(`[lastfm] ${method} API error:`, { ...params, message: data.message });
      return null;
    }
    return data;
  } catch (err) {
    console.error(`[lastfm] ${method} error:`, err);
    return null;
  }
}

function extractTags(data: LastFmResponse): string[] {
  const genres: string[] = [];
  const seen = new Set<string>();

  for (const tag of toList(data.artist?.tags?.tag)) {
    const name = tag.name?.trim();
    if (!name) continue;

    const key = name.toLowerCase();
    if (IGNORED_TAGS.has(key) || seen.has(key)) continue;

    seen.add(key);
    genres.push(name);
  }

  return genres;
}

export async function fetchLastFmArtistGenres(artist: string): Promise<string[]> {
  const artistName = lookupArtist(artist);
  if (!artistName) return [];

  const data = await lastFmGet("artist.getinfo", { artist: artistName });
  const genres = data ? extractTags(data) : [];
  if (genres.length > 0) {
    console.log("[lastfm] Genres:", { artist: artistName, genres });
  }
  return genres;
}

/** Genres from each credited artist, merged in credit order (for mixes and collabs). */
export async function fetchLastFmCreditGenres(artists: string[]): Promise<string[]> {
  const perArtist = await Promise.all(artists.map(fetchLastFmArtistGenres));
  const seen = new Set<string>();
  return perArtist.flat().filter((genre) => {
    const key = genre.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Genres for a track: the lead artist's tags, or every credited artist's for
 * DJ-mix segments, mashups, and collabs whose lead artist has no tags.
 */
export async function fetchLastFmTrackGenres(title: string, artist: string): Promise<string[]> {
  const { lowConfidence, artists } = detectMixSegment({ name: title, artist });
  if (!lowConfidence) {
    const lead = await fetchLastFmArtistGenres(artist);
    if (lead.length > 0 || artists.length < 2) return lead;
  }
  return fetchLastFmCreditGenres(lowConfidence ? artists : artists.slice(1));
}

export async function fetchLastFmSimilarTracks(
  trackName: string,
  artistName: string,
  limit = 20
): Promise<LastFmSimilarTrack[]> {
  const track = cleanTitle(trackName);
  const artist = lookupArtist(artistName);
  if (!track || !artist) return [];

  const data = await lastFmGet("track.getsimilar", { track, artist, limit: String(limit) });
  return toTracks(data?.similartracks?.track);
}

export async function fetchLastFmSimilarArtists(
  artistName: string,
  limit = 10
): Promise<LastFmSimilarArtist[]> {
  const artist = lookupArtist(artistName);
  if (!artist) return [];

  const data = await lastFmGet("artist.getsimilar", { artist, limit: String(limit) });
  return toList(data?.similarartists?.artist).flatMap((item) => {
    const name = item.name?.trim();
    if (!name) return [];
    const match = parseMatch(item.match);
    return [match == null ? { name } : { name, match }];
  });
}

export async function fetchLastFmArtistTopTracks(
  artistName: string,
  limit = 5
): Promise<LastFmSimilarTrack[]> {
  const artist = lookupArtist(artistName);
  if (!artist) return [];

  const data = await lastFmGet("artist.gettoptracks", { artist, limit: String(limit) });
  return toTracks(data?.toptracks?.track).map(({ match: _match, ...track }) => track);
}
