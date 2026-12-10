/**
 * Data access for the mashup finder, behind one interface so it runs
 * unchanged against live APIs, mock fixtures (`MOCK_APIS=1`) or test fakes.
 *
 * - `recs`: the recommendation engine's providers (`lib/recs/providers.ts`),
 *   which the finder hands to `recommendNextTracks` and reads the cache pool
 *   from. Nothing here duplicates the engine.
 * - `traits`: energy, instrumentalness and genres from ReccoBeats, 40 ids per
 *   request (its limit).
 * - `versions`: a song's acapella, vocal-mix, instrumental, tool and dub
 *   releases, from one rate-limited Spotify search per song
 *   (`spotifyGet` in `lib/recs/spotify.ts`, sharing the engine's budget).
 *
 * In mock mode, versions and the recs fixtures' traits come from
 * `lib/mashups/mock.ts`; catalog tracks get theirs from the mocked ReccoBeats.
 *
 * Key exports: `MashupProviders`, `TrackTraits`, `liveMashupProviders`,
 * `mockMashupProviders`, `getMashupProviders`, `versionsIn`, `reccoTraits`,
 * `RECCO_BATCH`.
 */
import { MOCK_TRAITS, MOCK_VERSIONS } from "@/lib/mashups/mock";
import type { Version } from "@/lib/mashups/model";
import { sameSong, versionKind } from "@/lib/mashups/versions";
import { fetchReccoBeatsBySpotifyIds } from "@/lib/reccobeats";
import { isMockMode, mockProviders } from "@/lib/recs/mock/providers";
import { cleanTitle, primaryArtist } from "@/lib/recs/normalize";
import { liveProviders, type RecsProviders } from "@/lib/recs/providers";
import { spotifyGet } from "@/lib/recs/spotify";
import { mapSpotifyTrack, type SpotifyApiTrack } from "@/lib/spotify-track";

export interface TrackTraits {
  energy: number | null;
  instrumentalness: number | null;
  genres: string[];
}

export interface MashupProviders {
  recs: RecsProviders;
  traits(spotifyIds: string[]): Promise<Map<string, TrackTraits>>;
  /** Versions of the song that are their own release ("Song (Acapella)"). */
  versions(track: { title: string; artist: string }): Promise<Version[]>;
}

/** ReccoBeats' `/audio-features` takes at most 40 ids per request. */
export const RECCO_BATCH = 40;

/** Traits from ReccoBeats, in batches of 40; a failed batch only loses its own ids. */
export async function reccoTraits(spotifyIds: string[]): Promise<Map<string, TrackTraits>> {
  const ids = [...new Set(spotifyIds)];
  const batches = Array.from({ length: Math.ceil(ids.length / RECCO_BATCH) }, (_, i) => ids.slice(i * RECCO_BATCH, (i + 1) * RECCO_BATCH));
  const results = await Promise.all(batches.map((batch) => fetchReccoBeatsBySpotifyIds(batch).catch(() => new Map())));
  return new Map(
    results.flatMap((data) => [...data].map(([id, d]) => [id, { energy: d.energy, instrumentalness: d.instrumentalness, genres: d.genres }] as const))
  );
}

/** Versions among search results: the same song by the same artist, with a version credit. */
export function versionsIn(items: Array<{ id: string; name: string; artist: string }>, track: { title: string; artist: string }): Version[] {
  return items.flatMap((item) => {
    const kind = versionKind(item.name);
    return kind && sameSong(track, { title: item.name, artist: item.artist })
      ? [{ kind, spotify_id: item.id, title: item.name, artist: item.artist, url: `https://open.spotify.com/track/${item.id}` }]
      : [];
  });
}

export const liveMashupProviders: MashupProviders = {
  recs: liveProviders,
  traits: reccoTraits,
  async versions(track) {
    const res = await spotifyGet<{ tracks?: { items?: SpotifyApiTrack[] } }>("/search", {
      q: `track:${cleanTitle(track.title, { dropRemix: true })} artist:${primaryArtist(track.artist)}`,
      type: "track",
      limit: "20",
      market: process.env.SPOTIFY_MARKET ?? "US",
    });
    return res.ok ? versionsIn((res.data.tracks?.items ?? []).filter((i) => i?.id).map(mapSpotifyTrack), track) : [];
  },
};

export const mockMashupProviders: MashupProviders = {
  recs: mockProviders,
  async traits(spotifyIds) {
    const traits = await reccoTraits(spotifyIds.filter((id) => !MOCK_TRAITS[id]));
    for (const id of spotifyIds) if (MOCK_TRAITS[id]) traits.set(id, MOCK_TRAITS[id]);
    return traits;
  },
  async versions(track) {
    return versionsIn(MOCK_VERSIONS, track);
  },
};

export function getMashupProviders(): MashupProviders {
  return isMockMode() ? mockMashupProviders : liveMashupProviders;
}
