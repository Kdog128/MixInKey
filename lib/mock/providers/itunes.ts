/**
 * iTunes Search API fixture (`GET itunes.apple.com/search`), the search route's
 * fallback when Spotify answers 429. Results use the API's real field names;
 * like the real API they carry no ISRC.
 */
import { mockArtworkUrl } from "@/lib/mock/artwork";
import { MOCK_TRACKS, artistLine, hashInts, searchTracks, type MockTrack } from "@/lib/mock/catalog";
import { json, type MockProvider, type MockRequest } from "@/lib/mock/http";

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function result(track: MockTrack) {
  const [artistId, collectionId] = hashInts(`itunes:${track.artists[0].id}|${track.album.id}`, 2).map((n) => 100_000_000 + (n % 900_000_000));
  const albumTracks = MOCK_TRACKS.filter((t) => t.album.id === track.album.id);
  const art = (size: number) => mockArtworkUrl(track.album.id, `${size}x${size}bb`);
  const explicitness = track.explicit ? "explicit" : "notExplicit";
  return {
    wrapperType: "track",
    kind: "song",
    artistId,
    collectionId,
    trackId: track.itunesId,
    artistName: artistLine(track).replace(/, ([^,]*)$/, " & $1"),
    collectionName: track.album.type === "single" ? `${track.album.name} - Single` : track.album.name,
    trackName: track.title,
    collectionCensoredName: track.album.name,
    trackCensoredName: track.title,
    artistViewUrl: `https://music.apple.com/us/artist/${slug(track.artists[0].name)}/${artistId}?uo=4`,
    collectionViewUrl: `https://music.apple.com/us/album/${slug(track.album.name)}/${collectionId}?i=${track.itunesId}&uo=4`,
    trackViewUrl: `https://music.apple.com/us/album/${slug(track.album.name)}/${collectionId}?i=${track.itunesId}&uo=4`,
    previewUrl: null,
    artworkUrl30: art(30),
    artworkUrl60: art(60),
    artworkUrl100: art(100),
    collectionPrice: track.album.type === "single" ? 1.29 : 9.99,
    trackPrice: 1.29,
    releaseDate: `${track.album.releaseDate}T12:00:00Z`,
    collectionExplicitness: explicitness,
    trackExplicitness: explicitness,
    discCount: 1,
    discNumber: 1,
    trackCount: albumTracks.length,
    trackNumber: albumTracks.indexOf(track) + 1,
    trackTimeMillis: track.durationMs,
    country: "USA",
    currency: "USD",
    primaryGenreName: track.genres.some((g) => g.includes("house")) ? "House" : "Dance",
    isStreamable: true,
  };
}

function handle(req: MockRequest): Response {
  if (req.url.pathname !== "/search") return json({ errorMessage: "Invalid request", queryParameters: {} }, 404);
  const term = req.url.searchParams.get("term")?.trim() ?? "";
  const limit = Math.min(Math.max(Number(req.url.searchParams.get("limit") ?? 50) || 50, 1), 200);
  const results = term ? searchTracks(term, { limit, provider: "itunes" }).map(result) : [];
  return json({ resultCount: results.length, results });
}

export const itunes: MockProvider = {
  name: "itunes",
  hosts: ["itunes.apple.com"],
  latencyMs: 220,
  failure: 503,
  handle,
  error: (status) => json({ errorMessage: "Service temporarily unavailable" }, status),
};
