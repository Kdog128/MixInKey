/**
 * Candidate and analysis sources, cheapest first. Keyless: ReccoBeats
 * (Spotify ids, ISRCs, audio features), Deezer (playlists, related artists,
 * previews, BPM), MusicBrainz (artist genre tags). With keys: Last.fm tags
 * and similar artists, Spotify playlists, GetSongBPM, SoundNet (paid). The
 * keyed ones reuse the app's own clients in `lib/`.
 */
import { getCamelotKey, parseMusicalKeyString } from "@/lib/camelot";
import { fetchGetSongBpmData } from "@/lib/getsongbpm";
import { fetchLastFmArtistGenres, fetchLastFmSimilarArtists } from "@/lib/lastfm";
import { straightenQuotes } from "@/lib/recs/normalize";
import { getSpotifyPlaylistTracks, searchSpotifyPlaylists } from "@/lib/recs/spotify";
import { fetchSoundNetAnalysis } from "@/lib/soundnet";
import { getJson, MUSICBRAINZ_USER_AGENT, pace } from "./http";
import type { Vote } from "./quality";

const RB = "https://api.reccobeats.com/v1";
const DZ = "https://api.deezer.com";

export const has = {
  lastfm: () => Boolean(process.env.LASTFM_API_KEY?.trim()),
  spotify: () => Boolean(process.env.SPOTIFY_CLIENT_ID?.trim() && process.env.SPOTIFY_CLIENT_SECRET?.trim()),
  getsongbpm: () => Boolean(process.env.GETSONGBPM_API_KEY?.trim()),
  soundnet: () => Boolean(process.env.RAPIDAPI_KEY?.trim()),
};

/** A provider request that failed (network, 4xx/5xx after retries), as opposed to an empty answer. */
export class ProviderError extends Error {}

/** `getJson`, throwing on failure, for lookups whose empty answer gets recorded as final (artist done, query scanned). */
async function must<T>(source: Parameters<typeof getJson>[0], url: string, init?: RequestInit): Promise<T> {
  const data = await getJson<T>(source, url, init);
  if (data == null) throw new ProviderError(`${source} request failed: ${url.replace(/api_key=[^&]+/, "api_key=…")}`);
  return data;
}

const spotifyIdOf = (href?: string) => href?.match(/track\/([0-9A-Za-z]{22})/)?.[1] ?? null;
/** Same name, case-insensitively; punctuation counts ("$inna" is not "Inna"). */
const sameName = (a: string, b: string) => straightenQuotes(a).trim().toLowerCase() === straightenQuotes(b).trim().toLowerCase();

// ── ReccoBeats ──────────────────────────────────────────────────────────────

export interface CatalogTrack {
  spotifyId: string;
  title: string;
  artists: string[];
  isrc: string | null;
  durationMs: number | null;
  popularity: number;
}

interface RbTrack {
  trackTitle?: string;
  artists?: Array<{ name?: string }>;
  isrc?: string | null;
  durationMs?: number;
  popularity?: number;
  href?: string;
}

function toCatalogTrack(t: RbTrack): CatalogTrack[] {
  const spotifyId = spotifyIdOf(t.href);
  const artists = (t.artists ?? []).flatMap((a) => (a.name?.trim() ? [a.name.trim()] : []));
  if (!spotifyId || !t.trackTitle?.trim() || artists.length === 0) return [];
  return [{ spotifyId, title: t.trackTitle.trim(), artists, isrc: t.isrc?.trim() || null, durationMs: t.durationMs ?? null, popularity: t.popularity ?? 0 }];
}

/** ReccoBeats artist with this exact (folded) name; the biggest catalogue when several share it. */
export async function findArtist(name: string): Promise<{ id: string; name: string } | null> {
  const data = await must<{ content?: Array<{ id: string; name: string }> }>(
    "reccobeats",
    `${RB}/artist/search?${new URLSearchParams({ searchText: name, size: "10" })}`
  );
  const matches = (data.content ?? []).filter((a) => sameName(a.name, name)).slice(0, 3);
  if (matches.length < 2) return matches[0] ?? null;
  const sizes = await Promise.all(
    matches.map(async (a) => (await must<{ totalElements?: number }>("reccobeats", `${RB}/artist/${a.id}/track?size=1`)).totalElements ?? 0)
  );
  return matches[sizes.indexOf(Math.max(...sizes))];
}

/** An artist's Spotify catalogue as ReccoBeats has it (credits, remixes and compilations included). */
export async function artistCatalog(artistId: string, maxPages: number): Promise<CatalogTrack[]> {
  const tracks: CatalogTrack[] = [];
  for (let page = 0; page < maxPages; page++) {
    // A failed page throws rather than returning a partial catalogue that would be recorded as complete.
    const data = await must<{ content?: RbTrack[]; totalPages?: number }>(
      "reccobeats",
      `${RB}/artist/${artistId}/track?size=50&page=${page}`
    );
    tracks.push(...(data.content ?? []).flatMap(toCatalogTrack));
    if (page + 1 >= (data.totalPages ?? 0)) break;
  }
  return tracks;
}

/** Tracks whose title matches, for resolving a known song to its Spotify id. */
export async function searchTracksByTitle(title: string, pages = 2): Promise<CatalogTrack[]> {
  const tracks: CatalogTrack[] = [];
  for (let page = 0; page < pages; page++) {
    const data = await getJson<{ content?: RbTrack[]; totalPages?: number }>(
      "reccobeats",
      `${RB}/track/search?${new URLSearchParams({ searchText: title, size: "50", page: String(page) })}`
    );
    tracks.push(...(data?.content ?? []).flatMap(toCatalogTrack));
    if (!data || page + 1 >= (data.totalPages ?? 0)) break;
  }
  return tracks;
}

/** Track metadata by Spotify id. */
export async function tracksById(spotifyIds: string[]): Promise<CatalogTrack[]> {
  const out: CatalogTrack[] = [];
  for (let i = 0; i < spotifyIds.length; i += 40) {
    const data = await getJson<{ content?: RbTrack[] }>("reccobeats", `${RB}/track?ids=${spotifyIds.slice(i, i + 40).join(",")}`);
    out.push(...(data?.content ?? []).flatMap(toCatalogTrack));
  }
  return out;
}

export interface Features {
  bpm: number | null;
  camelot: string | null;
  energy: number | null;
  danceability: number | null;
  instrumentalness: number | null;
}

interface RbFeature {
  href?: string;
  tempo?: number;
  key?: number;
  mode?: number;
  energy?: number;
  danceability?: number;
  instrumentalness?: number;
}

const unit = (value: number | undefined) => (value != null && Number.isFinite(value) ? Math.round(value * 1000) / 1000 : null);

/** Spotify-derived audio features (tempo, key, energy…) by Spotify id, 40 per request. */
export async function audioFeatures(spotifyIds: string[]): Promise<Map<string, Features>> {
  const out = new Map<string, Features>();
  for (let i = 0; i < spotifyIds.length; i += 40) {
    const batch = spotifyIds.slice(i, i + 40);
    // A failed batch throws: an empty map would read as "no features" and reject the tracks for good.
    const data = await must<{ content?: RbFeature[] }>("reccobeats", `${RB}/audio-features?ids=${batch.join(",")}`);
    for (const f of data.content ?? []) {
      const id = spotifyIdOf(f.href);
      if (!id) continue;
      const key = f.key != null && f.mode != null && f.key >= 0 ? getCamelotKey(f.key, f.mode) : null;
      out.set(id, {
        bpm: f.tempo && f.tempo > 0 ? Math.round(f.tempo * 10) / 10 : null,
        camelot: key?.label ?? null,
        energy: unit(f.energy),
        danceability: unit(f.danceability),
        instrumentalness: unit(f.instrumentalness),
      });
    }
  }
  return out;
}

// ── Deezer ──────────────────────────────────────────────────────────────────

export interface DeezerTrack {
  id: string;
  title: string;
  artist: string;
  bpm: number | null;
  preview: string | null;
  releaseDate: string | null;
  cover: string | null;
  isrc: string | null;
}

interface DzTrack {
  id?: number;
  title?: string;
  artist?: { id?: number; name?: string };
  contributors?: Array<{ name?: string }>;
  bpm?: number;
  preview?: string;
  release_date?: string;
  isrc?: string;
  album?: { cover_xl?: string; release_date?: string };
}

/** Deezer's copy of a recording: 30 s preview, BPM (often 0), release date, cover. Null when Deezer doesn't have it; throws when Deezer can't be reached. */
export async function deezerByIsrc(isrc: string): Promise<DeezerTrack | null> {
  const t = await must<DzTrack>("deezer", `${DZ}/track/isrc:${encodeURIComponent(isrc)}`);
  if (!t.id) return null;
  return {
    id: String(t.id),
    title: t.title ?? "",
    artist: (t.contributors?.map((c) => c.name).filter(Boolean) as string[] | undefined)?.join(", ") || t.artist?.name || "",
    bpm: t.bpm && t.bpm > 0 ? t.bpm : null,
    preview: t.preview || null,
    releaseDate: t.release_date || t.album?.release_date || null,
    cover: t.album?.cover_xl || null,
    isrc: t.isrc ?? isrc,
  };
}

/** Deezer tracks matching a title and artist (for songs ReccoBeats doesn't have yet). */
export async function deezerSearch(title: string, artist: string): Promise<DeezerTrack[]> {
  const data = await getJson<{ data?: DzTrack[] }>("deezer", `${DZ}/search?${new URLSearchParams({ q: `${artist} ${title}`, limit: "10" })}`);
  return (data?.data ?? []).flatMap((t) =>
    t.id && t.title && t.artist?.name
      ? [{ id: String(t.id), title: t.title, artist: t.artist.name, bpm: null, preview: t.preview || null, releaseDate: null, cover: t.album?.cover_xl || null, isrc: null }]
      : []
  );
}

export interface PlaylistHit {
  id: string;
  title: string;
  size: number;
}

/** Public user playlists matching a genre term. */
export async function deezerPlaylists(query: string, limit = 10): Promise<PlaylistHit[]> {
  const data = await must<{ data?: Array<{ id: number; title: string; nb_tracks: number }> }>(
    "deezer",
    `${DZ}/search/playlist?${new URLSearchParams({ q: query, limit: String(limit) })}`
  );
  return (data.data ?? []).map((p) => ({ id: String(p.id), title: p.title, size: p.nb_tracks }));
}

/** Lead artists of a playlist's tracks with how often each appears. */
export async function deezerPlaylistArtists(playlistId: string, limit = 200): Promise<Map<string, number>> {
  const data = await must<{ data?: DzTrack[] }>("deezer", `${DZ}/playlist/${playlistId}/tracks?limit=${limit}`);
  const counts = new Map<string, number>();
  for (const t of data.data ?? []) {
    const name = t.artist?.name?.trim();
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return counts;
}

async function deezerArtistId(name: string): Promise<number | null> {
  const data = await getJson<{ data?: Array<{ id: number; name: string }> }>(
    "deezer",
    `${DZ}/search/artist?${new URLSearchParams({ q: name, limit: "5" })}`
  );
  return data?.data?.find((a) => sameName(a.name, name))?.id ?? null;
}

/** Deezer's related artists (the keyless stand-in for Last.fm artist.getSimilar). */
export async function deezerRelated(name: string, limit = 20): Promise<Array<{ name: string; match: number }>> {
  const id = await deezerArtistId(name);
  if (!id) return [];
  const data = await getJson<{ data?: Array<{ name: string }> }>("deezer", `${DZ}/artist/${id}/related?limit=${limit}`);
  const related = data?.data ?? [];
  return related.map((a, i) => ({ name: a.name, match: Math.round((1 - i / Math.max(related.length, 1)) * 100) / 100 }));
}

/** An artist's most played tracks on Deezer. */
export async function deezerTopTracks(name: string, limit = 10): Promise<Array<{ name: string; artist: string }>> {
  const id = await deezerArtistId(name);
  if (!id) return [];
  const data = await getJson<{ data?: DzTrack[] }>("deezer", `${DZ}/artist/${id}/top?limit=${limit}`);
  return (data?.data ?? []).flatMap((t) => (t.title && t.artist?.name ? [{ name: t.title, artist: t.artist.name }] : []));
}

// ── MusicBrainz ─────────────────────────────────────────────────────────────

const GENRE_WORDS =
  /house|techno|garage|disco|funk|soul|r&b|rnb|rhythm and blues|hip.?hop|rap|trap|pop|dance|edm|electro|afro|amapiano|gqom|kwaito|trance|dubstep|bass|breaks|breakbeat|drum and bass|grime|jungle|ambient|downtempo|latin|reggaeton|dancehall|2.?step|bassline|jersey|ballroom|club/i;

/** Catch-all shop categories some MusicBrainz importers add ("hip hop rnb and dance hall", "pop and chart"). */
const IMPORTER_TAGS = /\band (?:dance ?hall|chart)\b|^(?:dance|electronic) and /i;

/** Community genre tags for an artist (MusicBrainz search, 1 request per second); null when the request failed. */
export async function musicBrainzTags(name: string): Promise<string[] | null> {
  const data = await getJson<{ artists?: Array<{ name: string; score?: number; tags?: Array<{ name: string; count: number }> }> }>(
    "musicbrainz",
    `https://musicbrainz.org/ws/2/artist?${new URLSearchParams({ query: `artist:"${name}"`, limit: "3", fmt: "json" })}`,
    { headers: { "User-Agent": MUSICBRAINZ_USER_AGENT, Accept: "application/json" } }
  );
  if (!data) return null;
  const artist = data?.artists?.find((a) => sameName(a.name, name) && (a.score ?? 0) >= 90);
  return (artist?.tags ?? [])
    .filter((t) => t.count >= 0 && GENRE_WORDS.test(t.name) && !IMPORTER_TAGS.test(t.name))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)
    .map((t) => t.name.toLowerCase());
}

// ── Keyed sources (skipped when their env vars are missing) ─────────────────

/** Genre tags: Last.fm when keyed, else MusicBrainz; null when MusicBrainz couldn't be reached (don't record it). */
export async function artistGenres(name: string): Promise<string[] | null> {
  if (has.lastfm()) {
    await pace("lastfm");
    const tags = await fetchLastFmArtistGenres(name).catch(() => []);
    if (tags.length) return tags.map((t) => t.toLowerCase()).slice(0, 6);
  }
  return musicBrainzTags(name);
}

/** Similar artists: Last.fm when keyed, else Deezer related artists. */
export async function similarArtists(name: string, limit = 15): Promise<Array<{ name: string; match: number }>> {
  if (has.lastfm()) {
    await pace("lastfm");
    const similar = await fetchLastFmSimilarArtists(name, limit).catch(() => []);
    if (similar.length) return similar.map((s) => ({ name: s.name, match: s.match ?? 0.5 }));
  }
  return deezerRelated(name, limit);
}

/** Last.fm `tag.getTopArtists`: the tag's most-listened artists. */
export async function lastFmTagArtists(tag: string, limit = 50): Promise<string[]> {
  const key = process.env.LASTFM_API_KEY?.trim();
  if (!key) return [];
  const data = await must<{ topartists?: { artist?: Array<{ name?: string }> } }>(
    "lastfm",
    `https://ws.audioscrobbler.com/2.0/?${new URLSearchParams({ method: "tag.gettopartists", tag, limit: String(limit), api_key: key, format: "json" })}`
  );
  return (data.topartists?.artist ?? []).flatMap((a) => (a.name ? [a.name] : []));
}

/** Last.fm `tag.getTopTracks`: lead artists of the tag's most-listened tracks. */
export async function lastFmTagTrackArtists(tag: string, limit = 100): Promise<string[]> {
  const key = process.env.LASTFM_API_KEY?.trim();
  if (!key) return [];
  const data = await must<{ tracks?: { track?: Array<{ artist?: { name?: string } }> } }>(
    "lastfm",
    `https://ws.audioscrobbler.com/2.0/?${new URLSearchParams({ method: "tag.gettoptracks", tag, limit: String(limit), api_key: key, format: "json" })}`
  );
  return (data.tracks?.track ?? []).flatMap((t) => (t.artist?.name ? [t.artist.name] : []));
}

/** Lead artists of public Spotify playlists for a genre term; empty when Spotify won't show contents. */
export async function spotifyPlaylistArtists(query: string): Promise<string[]> {
  if (!has.spotify()) return [];
  await pace("spotify");
  const playlists = (await searchSpotifyPlaylists(query, 5).catch(() => null)) ?? [];
  const artists: string[] = [];
  for (const playlist of playlists.slice(0, 3)) {
    await pace("spotify");
    const tracks = await getSpotifyPlaylistTracks(playlist.id).catch(() => null);
    if (!Array.isArray(tracks)) continue;
    artists.push(...tracks.map((t) => t.artist.split(",")[0].trim()).filter(Boolean));
  }
  return artists;
}

/** GetSongBPM reading (free with a key). */
export async function getSongBpmVote(title: string, artist: string): Promise<Vote | null> {
  if (!has.getsongbpm()) return null;
  await pace("getsongbpm");
  const { analysis } = await fetchGetSongBpmData({ title, artist }, { lookup: "combined" }).catch(() => ({ analysis: null }));
  return analysis?.bpm || analysis?.camelot ? { source: "getsongbpm", bpm: analysis.bpm, camelot: analysis.camelot?.label ?? null } : null;
}

/** SoundNet reading (paid: the caller checks the daily cap first). */
export async function soundNetVote(spotifyId: string): Promise<Vote | null> {
  if (!has.soundnet()) return null;
  await pace("soundnet");
  const analysis = await fetchSoundNetAnalysis(spotifyId).catch(() => null);
  return analysis?.bpm || analysis?.camelot ? { source: "soundnet", bpm: analysis.bpm, camelot: analysis.camelot?.label ?? null } : null;
}

/**
 * MusicBrainz → AcousticBrainz: full-track Essentia analysis for recordings
 * submitted before AcousticBrainz froze in 2022. ISRC → MBIDs (1 request per
 * second), then one AcousticBrainz request for just the key and BPM features.
 */
export async function acousticBrainzVote(isrc: string): Promise<Vote | null> {
  const mb = await getJson<{ recordings?: Array<{ id: string }> }>(
    "musicbrainz",
    `https://musicbrainz.org/ws/2/isrc/${encodeURIComponent(isrc)}?fmt=json`,
    { headers: { "User-Agent": MUSICBRAINZ_USER_AGENT, Accept: "application/json" } }
  );
  const ids = (mb?.recordings ?? []).slice(0, 5).map((r) => r.id);
  if (ids.length === 0) return null;
  type Low = { rhythm?: { bpm?: number }; tonal?: { key_key?: string; key_scale?: string } };
  const ab = await getJson<Record<string, Record<string, Low>>>(
    "acousticbrainz",
    `https://acousticbrainz.org/api/v1/low-level?${new URLSearchParams({ recording_ids: ids.join(";"), features: "rhythm.bpm;tonal.key_key;tonal.key_scale" })}`
  );
  for (const id of ids) {
    const low = ab?.[id]?.["0"];
    const key = low?.tonal?.key_key && low.tonal.key_scale ? parseMusicalKeyString(`${low.tonal.key_key} ${low.tonal.key_scale}`) : null;
    if (low?.rhythm?.bpm || key) return { source: "musicbrainz", bpm: low?.rhythm?.bpm ?? null, camelot: key?.label ?? null };
  }
  return null;
}
