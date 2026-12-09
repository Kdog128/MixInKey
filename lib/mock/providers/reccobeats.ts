/**
 * ReccoBeats fixtures: `GET /v1/audio-features?ids=` and `GET /v1/track?ids=`
 * (Spotify ids in, `{ content: [...] }` out, unknown ids silently omitted, at
 * most 40 ids). Feature tempo/key/mode come from the catalog's ReccoBeats view,
 * so its deliberate overrides and gaps show up here.
 */
import {
  findTrackById,
  hashInts,
  mockUuid,
  pitchClassAndMode,
  providerView,
  type MockTrack,
} from "@/lib/mock/catalog";
import { json, type MockProvider, type MockRequest } from "@/lib/mock/http";

const MAX_IDS = 40;

function known(ids: string[]): MockTrack[] {
  return ids.map(findTrackById).filter((t): t is MockTrack => !!t && !t.missing.has("reccobeats"));
}

const fraction = (n: number, scale = 1000) => Math.round((n % scale) / scale * 1000) / 1000;

function feature(track: MockTrack) {
  const view = providerView(track, "reccobeats")!;
  const { pitch, mode } = pitchClassAndMode(view.camelot);
  const [h0, h1, h2, h3] = hashInts(`recco:${track.id}`, 4);
  return {
    id: mockUuid(`recco:${track.id}`),
    href: `https://open.spotify.com/track/${track.id}`,
    acousticness: fraction(h0, 80_000) / 10,
    danceability: track.danceability,
    energy: track.energy,
    instrumentalness: Math.round((0.35 + fraction(h1) * 0.6) * 1000) / 1000,
    key: pitch,
    liveness: Math.round((0.04 + fraction(h2) * 0.2) * 1000) / 1000,
    loudness: -Math.round((5 + fraction(h3) * 5) * 1000) / 1000,
    mode,
    speechiness: Math.round((0.03 + fraction(h3 >>> 3) * 0.08) * 1000) / 1000,
    tempo: Math.round((view.bpm + (fraction(h0 >>> 5) - 0.5) * 0.4) * 1000) / 1000,
    valence: track.valence,
  };
}

function trackInfo(track: MockTrack) {
  return {
    id: mockUuid(`recco:${track.id}`),
    trackTitle: track.title,
    artists: track.artists.map((a) => ({
      id: mockUuid(`recco-artist:${a.id}`),
      name: a.name,
      href: `https://open.spotify.com/artist/${a.id}`,
    })),
    durationMs: track.durationMs,
    isrc: track.isrc,
    ean: null,
    upc: null,
    href: `https://open.spotify.com/track/${track.id}`,
    availableCountries: "CA,DE,ES,FR,GB,IT,NL,US,ZA",
    popularity: track.popularity,
  };
}

function handle(req: MockRequest): Response {
  const ids = (req.url.searchParams.get("ids") ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  const endpoint = req.url.pathname;
  if (endpoint !== "/v1/audio-features" && endpoint !== "/v1/track") {
    return json({ timestamp: new Date().toISOString(), status: 404, error: "Not Found", path: endpoint }, 404);
  }
  if (ids.length === 0 || ids.length > MAX_IDS) {
    return json({ timestamp: new Date().toISOString(), status: 400, error: `ids must contain 1-${MAX_IDS} values`, path: endpoint }, 400);
  }
  const tracks = known(ids);
  return json({ content: endpoint === "/v1/track" ? tracks.map(trackInfo) : tracks.map(feature) });
}

export const reccobeats: MockProvider = {
  name: "reccobeats",
  hosts: ["api.reccobeats.com"],
  latencyMs: 160,
  failure: 500,
  handle,
  error: (status) =>
    json({ timestamp: new Date().toISOString(), status, error: status === 429 ? "Too Many Requests" : "Internal Server Error", path: "/v1" }, status),
};
