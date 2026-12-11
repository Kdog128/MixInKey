/**
 * Playlist co-occurrence — "people who played X also played Y".
 *
 * `rankCooccurrence` scores every track that sits near the seed in a set of
 * playlists: closer is stronger, right after the seed counts extra, and each
 * playlist counts once per track. Playlists without the seed can still anchor
 * on the seed's artists, at a lower weight.
 *
 * Scanning:
 * - `scanPublicPlaylists(query)` reads user-made public playlists from
 *   Spotify when the app is allowed to read their contents, and otherwise
 *   from Deezer. Spotify refuses that to Personal-tier apps (see
 *   `qa/SPOTIFY_ACCESS.md`); the first refusal switches to Deezer for 12 hours.
 *   Searches and playlist contents are cached for 3 days (`scan-cache.ts`).
 * - `scanOwnPlaylists(userToken)` reads the signed-in DJ's own and
 *   collaborative Spotify playlists (`playlist-read-private`). Personal data,
 *   so it's only memoized in memory for 30 minutes and never stored.
 */
import { createHash } from "node:crypto";
import { getDeezerPlaylistTracks, searchDeezerPlaylists } from "@/lib/recs/deezer-playlists";
import { foldText, primaryArtist, splitArtists, trackKey } from "@/lib/recs/normalize";
import { cachedScan } from "@/lib/recs/scan-cache";
import {
  getSpotifyPlaylistTracks,
  getUserPlaylists,
  searchSpotifyPlaylists,
  type SpotifyPlaylistSummary,
} from "@/lib/recs/spotify";
import type { SpotifyTrackResult } from "@/lib/spotify-track";

export type PlaylistSource = "spotify" | "deezer" | "own";

export interface PlaylistTrack {
  title: string;
  artist: string;
  /** Present when the playlist came from Spotify, so no search is needed. */
  spotify?: SpotifyTrackResult;
}

export interface ScannedPlaylist {
  id: string;
  source: PlaylistSource;
  name: string;
  tracks: PlaylistTrack[];
}

export interface CooccurringTrack extends PlaylistTrack {
  /** Sum of proximity weights across playlists. */
  score: number;
  /** `score` squashed to 0–1 for blending with other signals. */
  strength: number;
  /** Distinct playlists the track shares with the seed. */
  playlists: number;
  /** Times it was placed directly after the seed. */
  after: number;
  /** Seen in the signed-in DJ's own playlists. */
  own: boolean;
  /** Anchored on the seed itself, or only on the seed's artists. */
  anchor: "track" | "artist";
  /** Name of the first playlist it was found in. */
  example: string;
}

/** Only neighbours this close to the seed count. */
export const COOCCURRENCE_WINDOW = 10;
const AFTER_BONUS = 0.5;
const ARTIST_ANCHOR_WEIGHT = 0.35;
const OWN_PLAYLIST_WEIGHT = 2;

export function rankCooccurrence(
  playlists: ScannedPlaylist[],
  seeds: Array<{ title: string; artist: string; spotify_id?: string }>,
  { anchorArtists = [] }: { anchorArtists?: string[] } = {}
): CooccurringTrack[] {
  const seedKeys = new Set(seeds.map((s) => trackKey(s.title, s.artist)));
  const seedIds = new Set(seeds.flatMap((s) => (s.spotify_id ? [s.spotify_id] : [])));
  const artistKeys = new Set(anchorArtists.map(foldText));
  const isSeed = (t: PlaylistTrack) => seedKeys.has(trackKey(t.title, t.artist)) || seedIds.has(t.spotify?.id ?? "");
  const byArtist = (t: PlaylistTrack) => splitArtists(t.artist).some((a) => artistKeys.has(foldText(a)));
  const ranked = new Map<string, CooccurringTrack & { seenIn: Set<string> }>();

  for (const playlist of playlists) {
    let anchors = playlist.tracks.flatMap((t, i) => (isSeed(t) ? [i] : []));
    const anchor = anchors.length > 0 ? "track" : "artist";
    if (anchor === "artist") anchors = playlist.tracks.flatMap((t, i) => (byArtist(t) ? [i] : []));
    if (anchors.length === 0) continue;
    const weight =
      (anchor === "track" ? 1 : ARTIST_ANCHOR_WEIGHT) * (playlist.source === "own" ? OWN_PLAYLIST_WEIGHT : 1);
    const playlistKey = `${playlist.source}:${playlist.id}`;

    playlist.tracks.forEach((track, i) => {
      if (isSeed(track) || anchors.includes(i)) return;
      const distance = Math.min(...anchors.map((a) => Math.abs(a - i)));
      if (distance > COOCCURRENCE_WINDOW) return;
      const after = anchors.includes(i - 1);
      const key = trackKey(track.title, track.artist);
      let entry = ranked.get(key);
      if (!entry) {
        entry = {
          ...track,
          score: 0,
          strength: 0,
          playlists: 0,
          after: 0,
          own: false,
          anchor,
          example: playlist.name,
          seenIn: new Set(),
        };
        ranked.set(key, entry);
      }
      entry.spotify ??= track.spotify;
      if (!entry.seenIn.has(playlistKey)) {
        entry.seenIn.add(playlistKey);
        entry.playlists++;
        entry.score += weight * (1 / distance + (after ? AFTER_BONUS : 0));
        if (after) entry.after++;
      }
      entry.own ||= playlist.source === "own";
      if (anchor === "track") entry.anchor = "track";
    });
  }

  return [...ranked.values()]
    .map(({ seenIn: _seenIn, ...track }) => ({ ...track, strength: 1 - Math.exp(-track.score / 2) }))
    .sort((a, b) => b.score - a.score || b.playlists - a.playlists);
}

const DAY_MS = 86_400_000;
const SCAN_TTL = { ttlMs: 3 * DAY_MS, emptyTtlMs: DAY_MS };
const PLAYLISTS_PER_QUERY = 6;
const SPOTIFY_BLOCK_MS = 12 * 60 * 60 * 1000;
const OWN_PLAYLISTS_MAX = 20;
const OWN_MEMO_MS = 30 * 60 * 1000;

let spotifyBlockedUntil = 0;
const ownMemo = new Map<string, { playlists: ScannedPlaylist[]; expires: number }>();

export function resetPlaylistScanState(): void {
  spotifyBlockedUntil = 0;
  ownMemo.clear();
}

const spotifyTracks = (tracks: SpotifyTrackResult[]): PlaylistTrack[] =>
  tracks.map((t) => ({ title: t.name, artist: t.artist, spotify: t }));

async function scanSpotify(query: string): Promise<ScannedPlaylist[] | null> {
  const found = await cachedScan("playlist_search", "spotify", `spotify:search:v1:${foldText(query)}`, SCAN_TTL, () =>
    searchSpotifyPlaylists(query)
  );
  if (!found) return null;

  const read = (p: SpotifyPlaylistSummary) =>
    cachedScan("playlist_tracks", "spotify", `spotify:playlist:v1:${p.id}`, SCAN_TTL, async () => {
      const tracks = await getSpotifyPlaylistTracks(p.id);
      if (tracks === "forbidden") {
        spotifyBlockedUntil = Date.now() + SPOTIFY_BLOCK_MS;
        console.warn("[recs/playlists] Spotify won't show playlist contents to this app; using Deezer");
        return null;
      }
      return tracks;
    });

  const [first, ...rest] = found.slice(0, PLAYLISTS_PER_QUERY);
  if (!first) return [];
  const firstTracks = await read(first);
  if (Date.now() < spotifyBlockedUntil) return null;
  const restTracks = await Promise.all(rest.map(read));
  return [first, ...rest].flatMap((p, i) => {
    const tracks = i === 0 ? firstTracks : restTracks[i - 1];
    return tracks ? [{ id: p.id, source: "spotify" as const, name: p.name, tracks: spotifyTracks(tracks) }] : [];
  });
}

async function scanDeezer(query: string): Promise<ScannedPlaylist[]> {
  const found = await cachedScan("playlist_search", "deezer", `deezer:search:v1:${foldText(query)}`, SCAN_TTL, () =>
    searchDeezerPlaylists(query)
  );
  const picked = (found ?? []).slice(0, PLAYLISTS_PER_QUERY);
  const tracks = await Promise.all(
    picked.map((p) =>
      cachedScan("playlist_tracks", "deezer", `deezer:playlist:v1:${p.id}`, SCAN_TTL, () => getDeezerPlaylistTracks(p.id))
    )
  );
  return picked.flatMap((p, i) => (tracks[i] ? [{ id: p.id, source: "deezer" as const, name: p.name, tracks: tracks[i]! }] : []));
}

/** User-made public playlists matching `query`, from Spotify if allowed, else Deezer. */
export async function scanPublicPlaylists(query: string): Promise<ScannedPlaylist[]> {
  if (Date.now() >= spotifyBlockedUntil) {
    const spotify = await scanSpotify(query);
    if (spotify && spotify.length > 0) return spotify;
  }
  return scanDeezer(query);
}

/** The signed-in DJ's own and collaborative playlists; null if not allowed (reconnect for the scope). */
export async function scanOwnPlaylists(userToken: string): Promise<ScannedPlaylist[] | null> {
  const memoKey = createHash("sha256").update(userToken).digest("hex");
  const hit = ownMemo.get(memoKey);
  if (hit && hit.expires > Date.now()) return hit.playlists;

  const summaries = await getUserPlaylists(userToken);
  if (!summaries) return null;
  // When /me failed we can't tell which are owned: try them all and keep what Spotify shows.
  const readable = summaries.some((p) => p.readable) ? summaries.filter((p) => p.readable) : summaries;
  const picked = readable.slice(0, OWN_PLAYLISTS_MAX);
  const tracks = await Promise.all(picked.map((p) => getSpotifyPlaylistTracks(p.id, { userToken })));
  const playlists = picked.flatMap((p, i) => {
    const list = tracks[i];
    return Array.isArray(list) ? [{ id: p.id, source: "own" as const, name: p.name, tracks: spotifyTracks(list) }] : [];
  });

  // A read that failed may work next time, so only a complete scan is remembered.
  if (playlists.length === picked.length) ownMemo.set(memoKey, { playlists, expires: Date.now() + OWN_MEMO_MS });
  return playlists;
}

/** Search terms for playlists around a seed: the song itself, then its lead artist plus a genre. */
export function playlistQueries(
  lookups: Array<{ title: string; artist: string }>,
  genre: string | null
): { songs: string[]; artist: string | null } {
  const songs = lookups.map((l) => `${l.title} ${primaryArtist(l.artist)}`);
  const lead = lookups[0] ? primaryArtist(lookups[0].artist) : "";
  return { songs, artist: lead ? (genre ? `${lead} ${genre}` : lead) : null };
}
