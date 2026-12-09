/**
 * Data access for the recommendation engine, behind one interface so the
 * engine runs unchanged against live APIs, mock fixtures (`MOCK_APIS=1`), or
 * test fakes.
 *
 * `getProviders()` picks live or mock. The live implementation wraps the
 * app's existing modules: Last.fm, rate-limited Spotify search, playlist
 * scans (Spotify or Deezer public playlists, the DJ's own Spotify playlists),
 * the `tracks_cache` table, and the ReccoBeats → SoundNet BPM/key chain.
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
import { fetchReccoBeatsBySpotifyIds } from "@/lib/reccobeats";
import { isMockMode, mockProviders } from "@/lib/recs/mock/providers";
import { scanOwnPlaylists, scanPublicPlaylists, type ScannedPlaylist } from "@/lib/recs/playlists";
import { searchSpotifyTrack, spotifyCoolingDown } from "@/lib/recs/spotify";
import { fetchSoundNetAnalysis } from "@/lib/soundnet";
import type { SpotifyTrackResult } from "@/lib/spotify-track";
import { resolveTrackMetadataByIds } from "@/lib/track-metadata";
import {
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
}

export interface RecsProviders {
  trackMetadata(spotifyId: string): Promise<SeedMetadata | null>;
  similarTracks(title: string, artist: string, limit: number): Promise<LastFmSimilarTrack[]>;
  similarArtists(artist: string, limit: number): Promise<LastFmSimilarArtist[]>;
  artistTopTracks(artist: string, limit: number): Promise<LastFmSimilarTrack[]>;
  artistGenres(artist: string): Promise<string[]>;
  /** User-made public playlists matching a search (Spotify if allowed, else Deezer). */
  publicPlaylists(query: string): Promise<ScannedPlaylist[]>;
  /** The signed-in DJ's own Spotify playlists; null when not allowed. */
  ownPlaylists(userToken: string): Promise<ScannedPlaylist[] | null>;
  searchTrack(title: string, artist: string): Promise<SpotifyTrackResult | null>;
  /** BPM/key already in `tracks_cache`, by Spotify id. */
  cachedAnalysis(spotifyIds: string[]): Promise<Map<string, TrackAnalysis>>;
  /** BPM/key from external providers; slow, so callers batch and stop early. */
  lookupAnalysis(spotifyId: string): Promise<TrackAnalysis>;
  /** Every cached track with BPM and key (the "Your cache" pool). */
  cachePool(): Promise<TracksCacheRow[]>;
  /** True while Spotify is rate-limiting us and searches are being skipped. */
  rateLimited(): boolean;
}

const EXTERNAL_LOOKUP_TIMEOUT_MS = 6000;
const NO_ANALYSIS: TrackAnalysis = { bpm: null, camelot: null };

const hasKeyData = (analysis: TrackAnalysis) => analysis.camelot != null || analysis.bpm != null;

async function lookupExternal(spotifyId: string): Promise<TrackAnalysis> {
  const recco = (await fetchReccoBeatsBySpotifyIds([spotifyId])).get(spotifyId)?.analysis;
  if (recco && hasKeyData(recco)) return { bpm: recco.bpm, camelot: recco.camelot };

  const soundnet = await fetchSoundNetAnalysis(spotifyId);
  return hasKeyData(soundnet) ? { bpm: soundnet.bpm, camelot: soundnet.camelot } : NO_ANALYSIS;
}

export const liveProviders: RecsProviders = {
  async trackMetadata(spotifyId) {
    const meta = (await resolveTrackMetadataByIds([spotifyId])).get(spotifyId);
    if (!meta) return null;
    return { name: meta.name, artist: meta.artist, album: meta.album, release_date: meta.release_date };
  },
  similarTracks: fetchLastFmSimilarTracks,
  similarArtists: fetchLastFmSimilarArtists,
  artistTopTracks: fetchLastFmArtistTopTracks,
  artistGenres: fetchLastFmArtistGenres,
  publicPlaylists: scanPublicPlaylists,
  ownPlaylists: scanOwnPlaylists,
  searchTrack: searchSpotifyTrack,
  async cachedAnalysis(spotifyIds) {
    const rows = await getCachedTracksAnalysis(spotifyIds);
    return new Map([...rows].map(([id, row]) => [id, { bpm: row.bpm, camelot: row.camelot }]));
  },
  async lookupAnalysis(spotifyId) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<TrackAnalysis>((resolve) => {
      timer = setTimeout(() => resolve(NO_ANALYSIS), EXTERNAL_LOOKUP_TIMEOUT_MS);
    });
    try {
      return await Promise.race([lookupExternal(spotifyId).catch(() => NO_ANALYSIS), timeout]);
    } finally {
      clearTimeout(timer);
    }
  },
  cachePool: getCachedTracksWithBpmAndKey,
  rateLimited: () => spotifyCoolingDown(),
};

export function getProviders(): RecsProviders {
  return isMockMode() ? mockProviders : liveProviders;
}
