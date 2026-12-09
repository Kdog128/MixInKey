/**
 * Last.fm fixtures for the methods the app calls: `artist.getinfo` (tags →
 * genres) and `track.getsimilar` (What's Next candidates). Errors use Last.fm's
 * `{ error, message }` bodies. Artists without `lastfmTags` in the catalog and
 * tracks missing `lastfm` are unknown, as obscure releases often are.
 *
 * To add a method (e.g. `artist.getsimilar` for later phases), add a case to
 * `METHODS` returning the documented JSON shape.
 */
import { mockArtworkUrl } from "@/lib/mock/artwork";
import {
  MOCK_TRACKS,
  findArtistByName,
  matchTrack,
  mockUuid,
  type MockArtist,
  type MockTrack,
} from "@/lib/mock/catalog";
import { json, type MockProvider } from "@/lib/mock/http";

const lastfmError = (error: number, message: string, status = 200) => json({ error, message, links: [] }, status);
const pathName = (value: string) => encodeURIComponent(value).replace(/%20/g, "+");
const artistUrl = (artist: MockArtist) => `https://www.last.fm/music/${pathName(artist.name)}`;

function images(albumId: string) {
  return (["small", "medium", "large", "extralarge"] as const).map((size, i) => ({
    "#text": mockArtworkUrl(albumId, String([34, 64, 174, 300][i])),
    size,
  }));
}

function artistInfo(params: URLSearchParams): Response {
  const artist = findArtistByName(params.get("artist") ?? "");
  if (!artist?.lastfmTags) return lastfmError(6, "The artist you supplied could not be found");
  const tracks = MOCK_TRACKS.filter((t) => t.artists[0] === artist);
  return json({
    artist: {
      name: artist.name,
      mbid: mockUuid(`mb-artist:${artist.id}`),
      url: artistUrl(artist),
      image: images(tracks[0]?.album.id ?? artist.id),
      streamable: "0",
      ontour: "0",
      stats: { listeners: String(artist.followers * 3), playcount: String(artist.followers * 41) },
      similar: { artist: [] },
      tags: { tag: artist.lastfmTags.map((name) => ({ name, url: `https://www.last.fm/tag/${pathName(name)}` })) },
      bio: {
        links: { link: { "#text": "", rel: "original", href: `${artistUrl(artist)}/+wiki` } },
        published: "01 Jan 2024, 00:00",
        summary: `${artist.name} is a fictional ${artist.genres[0]} artist from MixInKey's mock catalog.`,
        content: `${artist.name} is a fictional ${artist.genres[0]} artist from MixInKey's mock catalog.`,
      },
    },
  });
}

/** Stand-in for Last.fm's listener co-occurrence: shared genres, then tempo distance. */
function similarity(seed: MockTrack, other: MockTrack): number {
  const shared = other.genres.filter((g) => seed.genres.includes(g)).length;
  return shared * 10 - Math.abs(seed.bpm - other.bpm);
}

function similarTracks(params: URLSearchParams): Response {
  const seed = matchTrack(params.get("track") ?? "", params.get("artist") ?? "", "lastfm");
  if (!seed) return lastfmError(6, "Track not found");
  const limit = Math.min(Math.max(Number(params.get("limit") ?? 100) || 100, 1), 250);
  const ranked = MOCK_TRACKS.filter((t) => t !== seed && !t.missing.has("lastfm") && t.genres.some((g) => seed.genres.includes(g)))
    .map((track) => ({ track, score: similarity(seed, track) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  const top = ranked[0]?.score ?? 1;
  return json({
    similartracks: {
      track: ranked.map(({ track, score }, i) => ({
        name: track.title,
        playcount: 1_000 + track.popularity * 731,
        mbid: track.mbid,
        match: Math.max(0.01, Math.round((score / top) * (1 - i * 0.02) * 1e6) / 1e6),
        url: `${artistUrl(track.artists[0])}/_/${pathName(track.title)}`,
        streamable: { "#text": "0", fulltrack: "0" },
        duration: Math.round(track.durationMs / 1000),
        artist: { name: track.artists[0].name, mbid: mockUuid(`mb-artist:${track.artists[0].id}`), url: artistUrl(track.artists[0]) },
        image: images(track.album.id),
      })),
      "@attr": { artist: seed.artists[0].name },
    },
  });
}

const METHODS: Record<string, (params: URLSearchParams) => Response> = {
  "artist.getinfo": artistInfo,
  "track.getsimilar": similarTracks,
};

export const lastfm: MockProvider = {
  name: "lastfm",
  hosts: ["ws.audioscrobbler.com"],
  latencyMs: 210,
  failure: 503,
  handle(req) {
    const params = req.url.searchParams;
    if (!params.get("api_key")) return lastfmError(10, "Invalid API key - You must be granted a valid key by last.fm", 403);
    const method = METHODS[(params.get("method") ?? "").toLowerCase()];
    return method ? method(params) : lastfmError(3, "Invalid Method - No method with that name in this package", 400);
  },
  error: (status) =>
    status === 429
      ? lastfmError(29, "Rate Limit Exceeded", 429)
      : lastfmError(16, "There was a temporary error processing your request. Please try again", status),
};
