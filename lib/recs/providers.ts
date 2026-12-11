/**
 * Data access for the recommendation engine, behind one interface so the
 * engine runs unchanged against live APIs, mock fixtures (`MOCK_APIS=1`), or
 * test fakes.
 *
 * `getProviders()` picks live or mock. The live implementation wraps the
 * app's existing modules: Last.fm, rate-limited Spotify search, playlist
 * scans (Spotify or Deezer public playlists, the DJ's own Spotify playlists),
 * stored DJ-set tracklists and Beatport findings (filled by background web
 * research), the `tracks_cache` table, and the ReccoBeats → SoundNet BPM/key
 * chain.
 */
import type { CamelotKey } from "@/lib/camelot";
import {
  fetchLastFmArtistGenres,
  fetchLastFmArtistTopTracks,
  fetchLastFmSimilarArtists,
  fetchLastFmSimilarTracks,
  type LastFmSimilarArtist,
  type LastFmSimilarTrack,
} from "@/lib/lastfm";
import { fetchReccoBeatsBySpotifyIds, type ReccoBeatsTrackData } from "@/lib/reccobeats";
import { foldText } from "@/lib/recs/normalize";
import { isMockMode, mockProviders } from "@/lib/recs/mock/providers";
import type { BeatportRelease } from "@/lib/recs/beatport";
import { scanOwnPlaylists, scanPublicPlaylists, type ScannedPlaylist } from "@/lib/recs/playlists";
import { findSetsWithSong } from "@/lib/recs/set-store";
import type { DjSet, SetTrack } from "@/lib/recs/sets";
import {
  cachedBeatportCharts,
  cachedBeatportReleases,
  researchBeatportCharts,
  researchBeatportReleases,
  researchDjSets,
  setsResearched,
  type BeatportFindings,
} from "@/lib/recs/web-research";
import { searchSpotifyTrack, spotifyCoolingDown, spotifyGet } from "@/lib/recs/spotify";
import { fetchSoundNetAnalysis } from "@/lib/soundnet";
import { mapSpotifyTrack, type SpotifyApiTrack, type SpotifyTrackResult } from "@/lib/spotify-track";
import { resolveTrackMetadataByIds } from "@/lib/track-metadata";
import {
  getCachedTrackRowsByIds,
  getCachedTracksAnalysis,
  getCachedTracksWithBpmAndKey,
  type TracksCacheRow,
} from "@/lib/tracks-cache";

export interface TrackAnalysis {
  bpm: number | null;
  camelot: CamelotKey | null;
}

export interface SeedMetadata {
  name: string;
  artist: string;
  album: string;
  release_date: string | null;
  image: string | null;
}

/** Schedules work to run after the response (Next's `after`). */
export type Defer = (task: () => Promise<unknown>) => void;

export interface RecsProviders {
  trackMetadata(spotifyId: string): Promise<SeedMetadata | null>;
  similarTracks(title: string, artist: string, limit: number): Promise<LastFmSimilarTrack[]>;
  similarArtists(artist: string, limit: number): Promise<LastFmSimilarArtist[]>;
  artistTopTracks(artist: string, limit: number): Promise<LastFmSimilarTrack[]>;
  artistGenres(artist: string): Promise<string[]>;
  /** Genres stored in `tracks_cache`, by Spotify id (missing ids have none stored). */
  trackGenres(spotifyIds: string[]): Promise<Map<string, string[]>>;
  /** User-made public playlists matching a search (Spotify if allowed, else Deezer). */
  publicPlaylists(query: string): Promise<ScannedPlaylist[]>;
  /** The signed-in DJ's own Spotify playlists; null when not allowed. */
  ownPlaylists(userToken: string): Promise<ScannedPlaylist[] | null>;
  /** Known DJ-set tracklists containing the song (researching more in the background). */
  djSets(title: string, artist: string, options?: { defer?: Defer }): Promise<DjSet[]>;
  /** Beatport charts with the song and its release, if researched (researching in the background otherwise). */
  beatportCharts(title: string, artist: string, options?: { defer?: Defer }): Promise<BeatportFindings | null>;
  /**
   * Known canonical Beatport releases, keyed by `trackKey`, researching missing
   * ones in the background (paid, capped) unless `research: false`.
   */
  beatportReleases(tracks: SetTrack[], options?: { defer?: Defer; research?: boolean }): Promise<Map<string, BeatportRelease>>;
  searchTrack(title: string, artist: string): Promise<SpotifyTrackResult | null>;
  /** BPM/key already in `tracks_cache`, by Spotify id. */
  cachedAnalysis(spotifyIds: string[]): Promise<Map<string, TrackAnalysis>>;
  /** BPM/key from external providers; slow, so callers batch and stop early. */
  lookupAnalysis(spotifyId: string): Promise<TrackAnalysis>;
  /** Every cached track with BPM and key (the "Your cache" pool). */
  cachePool(): Promise<TracksCacheRow[]>;
  /** Tracks released on a label (Spotify search `label:"…"`), for the label & remixer graph. */
  labelTracks(label: string): Promise<SpotifyTrackResult[]>;
  /** Remixes and edits credited to an artist ("Song (Artist Remix)"), for the label & remixer graph. */
  remixesBy(artist: string): Promise<SpotifyTrackResult[]>;
  /**
   * This week's new releases by any of these artists, as tracks: Spotify's
   * new-releases feed, or where the app can't read it (Personal tier), an
   * album search with `tag:new` for the first few artists.
   */
  newReleases(artists: string[]): Promise<SpotifyTrackResult[]>;
  /** Energy, 0–1, from audio features (ReccoBeats), by Spotify id; unknown ids (or a lookup past 6 s) are missing. */
  energies(spotifyIds: string[]): Promise<Map<string, number>>;
  /** True while Spotify is rate-limiting us and searches are being skipped. */
  rateLimited(): boolean;
}

const EXTERNAL_LOOKUP_TIMEOUT_MS = 6000;

/** `work`'s result, or `fallback` if it fails or takes longer than `EXTERNAL_LOOKUP_TIMEOUT_MS` (the external APIs have no timeout of their own). */
async function bounded<T>(work: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), EXTERNAL_LOOKUP_TIMEOUT_MS);
  });
  try {
    return await Promise.race([work.catch(() => fallback), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Up to 10 Spotify tracks for a search, or none. 10 is the most a
 * Personal-tier app may ask for (`qa/SPOTIFY_ACCESS.md`); one page is enough
 * for the label graph, which takes at most 30 candidates from every edge.
 */
async function spotifyTracks(q: string): Promise<SpotifyTrackResult[]> {
  const res = await spotifyGet<{ tracks?: { items?: SpotifyApiTrack[] } }>("/search", {
    q,
    type: "track",
    limit: "10",
    market: process.env.SPOTIFY_MARKET ?? "US",
  });
  return res.ok ? (res.data.tracks?.items ?? []).filter((item) => item?.id).map(mapSpotifyTrack) : [];
}

type ApiAlbum = { id: string; artists: Array<{ name: string }> };

const DAY_MS = 24 * 60 * 60 * 1000;
/** Artists searched for new albums per request when the new-releases feed isn't available. */
const NEW_RELEASE_SEARCHES = 4;
/** `tag:new` covers about two weeks, so an artist's answer holds for hours. */
const NEW_ALBUMS_TTL_MS = 6 * 60 * 60 * 1000;
let feedGoneUntil = 0;
const newAlbumsSeen = new Map<string, { albums: ApiAlbum[]; expires: number }>();

/** Tests only: forget what the new-release lookups learned. */
export function resetNewReleaseState(): void {
  feedGoneUntil = 0;
  newAlbumsSeen.clear();
}

/**
 * Spotify's new-releases feed, or null when this app can't read it.
 * `/browse/new-releases` is gone for Personal-tier apps (`qa/SPOTIFY_ACCESS.md`):
 * a 403 or 404 means don't ask again for a day; anything else is retried next time.
 */
async function newReleasesFeed(): Promise<ApiAlbum[] | null> {
  if (Date.now() < feedGoneUntil) return null;
  const feed = await spotifyGet<{ albums?: { items?: ApiAlbum[] } }>("/browse/new-releases", { limit: "50" });
  if (feed.ok) return feed.data.albums?.items ?? [];
  if (feed.status === 403 || feed.status === 404) feedGoneUntil = Date.now() + DAY_MS;
  return null;
}

/** An artist's albums from the last two weeks, by album search with `tag:new` (every tier allows it), kept per instance. Failed searches aren't kept. */
async function newAlbumsBy(artist: string): Promise<ApiAlbum[]> {
  const key = foldText(artist);
  const hit = newAlbumsSeen.get(key);
  if (hit && hit.expires > Date.now()) return hit.albums;
  const res = await spotifyGet<{ albums?: { items?: Array<ApiAlbum | null> } }>("/search", {
    q: `artist:"${artist.replaceAll('"', "")}" tag:new`,
    type: "album",
    limit: "10",
    market: process.env.SPOTIFY_MARKET ?? "US",
  });
  if (!res.ok) return [];
  const albums = (res.data.albums?.items ?? []).filter((a): a is ApiAlbum => Boolean(a?.id));
  if (newAlbumsSeen.size > 2000) newAlbumsSeen.clear();
  newAlbumsSeen.set(key, { albums, expires: Date.now() + NEW_ALBUMS_TTL_MS });
  return albums;
}

/** Run slow research later if we can, otherwise in the background of this request. */
function schedule(defer: Defer | undefined, task: () => Promise<unknown>): void {
  const run = () => task().catch((err) => console.warn("[recs] Background research failed:", err));
  if (defer) defer(run);
  else void run();
}
const MEMO_TTL_MS = 60 * 60 * 1000;
const memo = new Map<string, { value: Promise<unknown>; expires: number }>();

/** Per-instance memo for Last.fm artist lookups, which every request repeats for the same artists. */
function memoize<A extends unknown[], R>(name: string, fn: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  return (...args) => {
    const key = `${name}:${JSON.stringify(args).toLowerCase()}`;
    const hit = memo.get(key);
    if (hit && hit.expires > Date.now()) return hit.value as Promise<R>;
    if (memo.size > 2000) memo.clear();
    const value = fn(...args);
    memo.set(key, { value, expires: Date.now() + MEMO_TTL_MS });
    return value;
  };
}
const NO_ANALYSIS: TrackAnalysis = { bpm: null, camelot: null };

const hasKeyData = (analysis: TrackAnalysis) => analysis.camelot != null || analysis.bpm != null;

/** BPM and key from ReccoBeats, with SoundNet (metered) asked only for what ReccoBeats lacks. */
async function lookupExternal(spotifyId: string): Promise<TrackAnalysis> {
  const recco = (await fetchReccoBeatsBySpotifyIds([spotifyId])).get(spotifyId)?.analysis;
  if (recco?.bpm != null && recco.camelot != null) return { bpm: recco.bpm, camelot: recco.camelot };

  const soundnet = await fetchSoundNetAnalysis(spotifyId);
  const merged = { bpm: recco?.bpm ?? soundnet.bpm, camelot: recco?.camelot ?? soundnet.camelot };
  return hasKeyData(merged) ? merged : NO_ANALYSIS;
}

export const liveProviders: RecsProviders = {
  async trackMetadata(spotifyId) {
    const meta = (await resolveTrackMetadataByIds([spotifyId])).get(spotifyId);
    if (!meta) return null;
    return { name: meta.name, artist: meta.artist, album: meta.album, release_date: meta.release_date, image: meta.image };
  },
  similarTracks: fetchLastFmSimilarTracks,
  similarArtists: memoize("similar", fetchLastFmSimilarArtists),
  artistTopTracks: fetchLastFmArtistTopTracks,
  artistGenres: memoize("genres", fetchLastFmArtistGenres),
  async trackGenres(spotifyIds) {
    const rows = await getCachedTrackRowsByIds(spotifyIds);
    return new Map([...rows].flatMap(([id, row]) => (row.genres?.length ? [[id, row.genres] as const] : [])));
  },
  publicPlaylists: scanPublicPlaylists,
  ownPlaylists: scanOwnPlaylists,
  async djSets(title, artist, { defer } = {}) {
    const sets = await findSetsWithSong(title, artist);
    if (!(await setsResearched(title, artist))) schedule(defer, () => researchDjSets(title, artist));
    return sets;
  },
  async beatportCharts(title, artist, { defer } = {}) {
    const found = await cachedBeatportCharts(title, artist);
    if (!found) schedule(defer, () => researchBeatportCharts(title, artist));
    return found;
  },
  async beatportReleases(tracks, { defer, research = true } = {}) {
    const found = await cachedBeatportReleases(tracks);
    if (research && found.size < tracks.length) schedule(defer, () => researchBeatportReleases(tracks));
    return found;
  },
  searchTrack: searchSpotifyTrack,
  async cachedAnalysis(spotifyIds) {
    const rows = await getCachedTracksAnalysis(spotifyIds);
    return new Map([...rows].map(([id, row]) => [id, { bpm: row.bpm, camelot: row.camelot }]));
  },
  lookupAnalysis: (spotifyId) => bounded(lookupExternal(spotifyId), NO_ANALYSIS),
  cachePool: getCachedTracksWithBpmAndKey,
  async labelTracks(label) {
    return spotifyTracks(`label:"${label.replaceAll('"', "")}"`);
  },
  async remixesBy(artist) {
    // "Song (Artist Remix)", "Song [Artist Remix Edit]" or "Song - Artist Remix".
    const name = escapeRegExp(artist);
    const credit = new RegExp(`(?:[([]\\s*${name}\\s+(?:remix|rework|re-?edit|edit)\\b[^)\\]]*[)\\]]|\\s[-–—]\\s+${name}\\s+(?:remix|rework|re-?edit|edit)\\b)`, "i");
    return (await spotifyTracks(`"${artist.replaceAll('"', "")}" remix`)).filter((track) => credit.test(track.name));
  },
  async newReleases(artists) {
    const wanted = new Set(artists.map((a) => foldText(a)));
    // The feed where the app can read it; otherwise an album search per artist (theirs first, then similar ones).
    const feed = await newReleasesFeed();
    const searched = feed
      ? feed
      : (await Promise.all([...new Map(artists.map((a) => [foldText(a), a])).values()].slice(0, NEW_RELEASE_SEARCHES).map(newAlbumsBy))).flat();
    const albums = [...new Map(searched.map((a) => [a.id, a])).values()].filter((a) => a.artists.some((x) => wanted.has(foldText(x.name))));
    // A few albums at most: one request each for their tracks.
    const full = await Promise.all(
      albums.slice(0, 4).map((a) =>
        spotifyGet<{ tracks?: { items?: Array<Omit<SpotifyApiTrack, "album">> }; name: string; images?: Array<{ url: string }>; release_date?: string }>(`/albums/${a.id}`)
      )
    );
    return full.flatMap((res) =>
      res.ok
        ? (res.data.tracks?.items ?? []).map((t) =>
            mapSpotifyTrack({ ...t, album: { name: res.data.name, images: res.data.images ?? [], release_date: res.data.release_date } } as SpotifyApiTrack)
          )
        : []
    );
  },
  async energies(spotifyIds) {
    // ReccoBeats takes at most 40 ids per request.
    const ids = [...new Set(spotifyIds)];
    const batches = await Promise.all(
      Array.from({ length: Math.ceil(ids.length / 40) }, (_, i) =>
        bounded(fetchReccoBeatsBySpotifyIds(ids.slice(i * 40, (i + 1) * 40)), new Map<string, ReccoBeatsTrackData>())
      )
    );
    return new Map(
      batches.flatMap((batch) => [...batch].flatMap(([id, data]) => (data.energy != null ? [[id, data.energy] as const] : [])))
    );
  },
  rateLimited: () => spotifyCoolingDown(),
};

export function getProviders(): RecsProviders {
  return isMockMode() ? mockProviders : liveProviders;
}
