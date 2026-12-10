/**
 * `RecsProviders` backed by the fixture catalog, used when `MOCK_APIS=1` so
 * the whole engine runs with no API keys, network, or database.
 */
import { parseMusicalKeyString } from "@/lib/camelot";
import { cleanTitle, foldText, primaryArtist, splitArtists, trackKey } from "@/lib/recs/normalize";
import { pickSearchMatch } from "@/lib/recs/spotify";
import type { RecsProviders, TrackAnalysis } from "@/lib/recs/providers";
import { mapSpotifyTrack, type SpotifyApiTrack } from "@/lib/spotify-track";
import type { TracksCacheRow } from "@/lib/tracks-cache";
import { releaseFor } from "@/lib/recs/beatport";
import { findSetsWithSong } from "@/lib/recs/set-store";
import { sameSong } from "@/lib/recs/sets";
import {
  ARTIST_GENRES,
  BEATPORT_CHARTS,
  BEATPORT_RELEASES,
  DJ_SETS,
  FIXTURE_TRACKS,
  OWN_PLAYLISTS,
  PUBLIC_PLAYLISTS,
  SIMILAR_ARTISTS,
  SIMILAR_TRACKS,
  TOP_TRACKS,
  fixtureArtwork,
  type FixtureTrack,
} from "@/lib/recs/mock/fixtures";

export function isMockMode(): boolean {
  return process.env.MOCK_APIS === "1";
}

const byId = new Map(FIXTURE_TRACKS.map((track) => [track.id, track]));

function analysisOf(track: FixtureTrack): TrackAnalysis {
  return { bpm: track.bpm, camelot: track.camelot ? parseMusicalKeyString(track.camelot) : null };
}

/** Spotify API shape, so mock search goes through the real `pickSearchMatch`. */
export function toSpotifyApiTrack(track: FixtureTrack): SpotifyApiTrack {
  return {
    id: track.id,
    name: track.name,
    popularity: 50,
    artists: track.artists.map((name) => ({ id: `mock-artist-${foldText(name)}`, name })),
    album: {
      name: track.album,
      release_date: track.release_date,
      images: [{ url: fixtureArtwork(track.hue) }],
    },
    duration_ms: 372_000,
  };
}

export function toCacheRow(track: FixtureTrack): TracksCacheRow {
  return {
    spotify_id: track.id,
    artist: track.artists.join(", "),
    title: track.name,
    bpm: track.bpm,
    musical_key: null,
    camelot_label: track.camelot,
    source: "reccobeats",
    popularity: 50,
    genres: track.genres,
    artwork_url: fixtureArtwork(track.hue),
    release_date: track.release_date,
    cached_at: null,
    lookup_attempted_at: null,
    essentia_attempted_at: null,
  };
}

export const mockProviders: RecsProviders = {
  async trackMetadata(spotifyId) {
    const track = byId.get(spotifyId);
    return track
      ? {
          name: track.name,
          artist: track.artists.join(", "),
          album: track.album,
          release_date: track.release_date,
          image: fixtureArtwork(track.hue),
        }
      : null;
  },
  async similarTracks(title, artist, limit) {
    return (SIMILAR_TRACKS[trackKey(title, artist)] ?? []).slice(0, limit);
  },
  async similarArtists(artist, limit) {
    return (SIMILAR_ARTISTS[foldText(splitArtists(artist)[0] ?? "")] ?? []).slice(0, limit);
  },
  async artistTopTracks(artist, limit) {
    const lead = splitArtists(artist)[0] ?? "";
    return (TOP_TRACKS[foldText(lead)] ?? []).slice(0, limit).map((name) => ({ name, artist: lead }));
  },
  async artistGenres(artist) {
    const lead = foldText(primaryArtist(artist));
    return ARTIST_GENRES[lead] ?? FIXTURE_TRACKS.find((t) => foldText(t.artists[0]) === lead)?.genres ?? [];
  },
  async trackGenres(spotifyIds) {
    return new Map(
      spotifyIds.flatMap((id) => {
        const track = byId.get(id);
        return track?.cached && track.genres.length > 0 ? [[id, track.genres] as const] : [];
      })
    );
  },
  async publicPlaylists(query) {
    const q = foldText(query);
    const mentions = ([title, artist]: [string, string]) =>
      q.includes(foldText(cleanTitle(title, { dropRemix: true }))) && q.includes(foldText(primaryArtist(artist)));
    return PUBLIC_PLAYLISTS.filter((p) => p.tracks.some(mentions)).map((p) => ({
      id: p.id,
      source: "deezer" as const,
      name: p.name,
      tracks: p.tracks.map(([title, artist]) => ({ title, artist })),
    }));
  },
  async ownPlaylists() {
    return OWN_PLAYLISTS.map((p) => ({
      id: p.id,
      source: "own" as const,
      name: p.name,
      tracks: p.trackIds.map((id) => {
        const spotify = mapSpotifyTrack(toSpotifyApiTrack(byId.get(id)!));
        return { title: spotify.name, artist: spotify.artist, spotify };
      }),
    }));
  },
  async djSets(title, artist) {
    // Fixture sets plus anything pasted during this mock session.
    const fixtures = DJ_SETS.filter((set) => set.tracks.some((t) => sameSong(t, { title, artist })));
    return [...fixtures, ...(await findSetsWithSong(title, artist))];
  },
  async beatportCharts(title, artist) {
    const charts = BEATPORT_CHARTS.filter((c) => c.tracks.some((t) => sameSong(t, { title, artist })));
    return charts.length > 0 ? { release: releaseFor({ title, artist }, BEATPORT_RELEASES), charts } : null;
  },
  async beatportReleases(tracks) {
    return new Map(
      tracks.flatMap((t) => {
        const found = releaseFor(t, BEATPORT_RELEASES);
        return found ? [[trackKey(t.title, t.artist), found] as const] : [];
      })
    );
  },
  async searchTrack(title, artist) {
    const wanted = trackKey(title, artist).split("::")[0];
    const items = FIXTURE_TRACKS.filter((track) => trackKey(track.name, "").split("::")[0] === wanted);
    return pickSearchMatch(items.map(toSpotifyApiTrack), artist, title);
  },
  async cachedAnalysis(spotifyIds) {
    return new Map(
      spotifyIds.flatMap((id) => {
        const track = byId.get(id);
        return track?.cached ? [[id, analysisOf(track)] as const] : [];
      })
    );
  },
  async lookupAnalysis(spotifyId) {
    const track = byId.get(spotifyId);
    return track ? analysisOf(track) : { bpm: null, camelot: null };
  },
  async cachePool() {
    return FIXTURE_TRACKS.filter((track) => track.cached && track.bpm != null).map(toCacheRow);
  },
  async labelTracks(label) {
    const released = BEATPORT_RELEASES.filter((r) => r.label === label).map((r) => trackKey(r.title, r.artists.join(", ")));
    return FIXTURE_TRACKS.filter((t) => released.includes(trackKey(t.name, t.artists.join(", ")))).map((t) => mapSpotifyTrack(toSpotifyApiTrack(t)));
  },
  async remixesBy(artist) {
    const credit = new RegExp(`[([]\\s*${artist.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+(?:remix|edit)`, "i");
    return FIXTURE_TRACKS.filter((t) => credit.test(t.name)).map((t) => mapSpotifyTrack(toSpotifyApiTrack(t)));
  },
  async newReleases(artists) {
    // Fixtures flagged `fresh` by one of these artists; always 3 days old, so "new this week" works on any date.
    const wanted = new Set(artists.map(foldText));
    const released = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
    return FIXTURE_TRACKS.filter((t) => t.fresh && t.artists.some((a) => wanted.has(foldText(a)))).map((t) =>
      mapSpotifyTrack(toSpotifyApiTrack({ ...t, release_date: released }))
    );
  },
  async energies(spotifyIds) {
    return new Map(spotifyIds.flatMap((id) => { const e = byId.get(id)?.energy; return e != null ? [[id, e] as const] : []; }));
  },
  rateLimited: () => false,
};
