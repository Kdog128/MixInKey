/**
 * Last.fm fixtures for the methods the app calls: `artist.getinfo` (tags →
 * genres), `track.getsimilar` (What's Next candidates) and
 * `artist.getsimilar` (Festival Match: catalog artists sharing a genre,
 * the closest first — `match` 1 for the nearest, falling with fewer shared
 * genres and a wider popularity gap), `user.gettopartists` (a listener's
 * top artists for personalization: every
 * username exists except ones containing "nobody", which answer error 6
 * "User not found"; the chart is a deterministic shuffle of the catalog's
 * artists per user and period). Errors use Last.fm's `{ error, message }`
 * bodies. Artists without `lastfmTags` in the catalog and tracks missing
 * `lastfm` are unknown, as obscure releases often are.
 *
 * To add a method, add a case to `METHODS` returning the documented JSON
 * shape.
 */
import { mockArtworkUrl } from "@/lib/mock/artwork";
import {
  MOCK_ARTISTS,
  MOCK_TRACKS,
  findArtistByName,
  hashInts,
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

/** Last.fm's `artist.getSimilar`: shared genres first, then the nearest popularity. */
function similarArtists(params: URLSearchParams): Response {
  const seed = findArtistByName(params.get("artist") ?? "");
  if (!seed?.lastfmTags) return lastfmError(6, "The artist you supplied could not be found");
  const limit = Math.min(Math.max(Number(params.get("limit") ?? 100) || 100, 1), 250);
  const ranked = MOCK_ARTISTS.filter((a) => a !== seed && a.lastfmTags && a.genres.some((g) => seed.genres.includes(g)))
    .map((artist) => ({ artist, score: artist.genres.filter((g) => seed.genres.includes(g)).length * 100 - Math.abs(artist.popularity - seed.popularity) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  const top = ranked[0]?.score ?? 1;
  return json({
    similarartists: {
      artist: ranked.map(({ artist, score }) => {
        const tracks = MOCK_TRACKS.filter((t) => t.artists[0] === artist);
        return {
          name: artist.name,
          mbid: mockUuid(`mb-artist:${artist.id}`),
          match: String(Math.max(0.05, Math.round((score / top) * 1e6) / 1e6)),
          url: artistUrl(artist),
          image: images(tracks[0]?.album.id ?? artist.id),
          streamable: "0",
        };
      }),
      "@attr": { artist: seed.name },
    },
  });
}

const PERIOD_PLAYS: Record<string, number> = { "7day": 1, "1month": 4, "3month": 12, "6month": 24, "12month": 48, overall: 150 };

/** A listener's chart: the catalog's artists in a per-user, per-period order, play counts falling with rank. */
function topArtists(params: URLSearchParams): Response {
  const user = params.get("user")?.trim() ?? "";
  if (!user || /nobody/i.test(user)) return lastfmError(6, "User not found", 404);
  const period = params.get("period") && PERIOD_PLAYS[params.get("period")!] ? params.get("period")! : "overall";
  const limit = Math.min(Math.max(Number(params.get("limit") ?? 50) || 50, 1), 1000);
  const page = Math.max(Number(params.get("page") ?? 1) || 1, 1);
  const chart = MOCK_ARTISTS.map((artist) => ({ artist, order: hashInts(`lastfm-top:${user.toLowerCase()}:${period}:${artist.id}`, 1)[0] })).sort(
    (a, b) => a.order - b.order
  );
  const slice = chart.slice((page - 1) * limit, page * limit);
  return json({
    topartists: {
      artist: slice.map(({ artist }, i) => {
        const rank = (page - 1) * limit + i + 1;
        const tracks = MOCK_TRACKS.filter((t) => t.artists[0] === artist);
        return {
          streamable: "0",
          image: images(tracks[0]?.album.id ?? artist.id),
          mbid: artist.lastfmTags ? mockUuid(`mb-artist:${artist.id}`) : "",
          url: artistUrl(artist),
          playcount: String(Math.round((PERIOD_PLAYS[period] * 400) / (rank + 2))),
          "@attr": { rank: String(rank) },
          name: artist.name,
        };
      }),
      "@attr": { user, totalPages: String(Math.ceil(chart.length / limit)), page: String(page), perPage: String(limit), total: String(chart.length) },
    },
  });
}

const METHODS: Record<string, (params: URLSearchParams) => Response> = {
  "artist.getinfo": artistInfo,
  "artist.getsimilar": similarArtists,
  "track.getsimilar": similarTracks,
  "user.gettopartists": topArtists,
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
