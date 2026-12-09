/**
 * MusicBrainz recording search fixture
 * (`GET musicbrainz.org/ws/2/recording?query=recording:"…" AND artist:"…"&fmt=json`)
 * and AcousticBrainz, which was shut down in 2022: every lookup is a 404, so
 * the app's "MusicBrainz found the recording but has no BPM/key" path runs.
 */
import { MOCK_TRACKS, baseTitle, mockUuid, normalizeText, type MockTrack } from "@/lib/mock/catalog";
import { json, type MockProvider, type MockRequest } from "@/lib/mock/http";

/** Pulls a quoted Lucene field (`recording:"Low Tide \(Dub\)"`) out of the query, unescaped. */
function field(query: string, name: string): string {
  const raw = query.match(new RegExp(`${name}:"((?:[^"\\\\]|\\\\.)*)"`, "i"))?.[1] ?? "";
  return raw.replace(/\\(.)/g, "$1");
}

function recording(track: MockTrack) {
  return {
    id: track.mbid,
    score: 100,
    title: baseTitle(track.title),
    length: track.durationMs,
    video: null,
    "artist-credit": track.artists.map((a, i) => ({
      name: a.name,
      ...(i < track.artists.length - 1 ? { joinphrase: " feat. " } : {}),
      artist: { id: mockUuid(`mb-artist:${a.id}`), name: a.name, "sort-name": a.name.split(" ").reverse().join(", ") },
    })),
    "first-release-date": track.album.releaseDate,
    releases: [
      {
        id: mockUuid(`mb-release:${track.album.id}`),
        title: track.album.name,
        status: "Official",
        "release-group": { "primary-type": track.album.type === "album" ? "Album" : "Single" },
      },
    ],
    isrcs: [track.isrc],
  };
}

function search(req: MockRequest): Response {
  if (req.url.pathname !== "/ws/2/recording") return json({ error: "Not Found", help: "For usage, please see: https://musicbrainz.org/development/mmd" }, 404);
  const query = req.url.searchParams.get("query") ?? "";
  const title = normalizeText(baseTitle(field(query, "recording")));
  const artist = normalizeText(field(query, "artist"));
  const limit = Math.min(Math.max(Number(req.url.searchParams.get("limit") ?? 25) || 25, 1), 100);
  const matches = MOCK_TRACKS.filter(
    (t) =>
      !t.missing.has("musicbrainz") &&
      normalizeText(baseTitle(t.title)) === title &&
      t.artists.some((a) => normalizeText(a.name) === artist)
  );
  return json({
    created: new Date().toISOString(),
    count: matches.length,
    offset: 0,
    recordings: matches.slice(0, limit).map(recording),
  });
}

export const musicbrainz: MockProvider = {
  name: "musicbrainz",
  hosts: ["musicbrainz.org"],
  latencyMs: 320,
  failure: 503,
  handle: search,
  error: (status) =>
    json(
      { error: "Your requests are exceeding the allowable rate limit. Please see https://wiki.musicbrainz.org/MusicBrainz_API/Rate_Limiting for more information." },
      status
    ),
};

export const acousticbrainz: MockProvider = {
  name: "acousticbrainz",
  hosts: ["acousticbrainz.org"],
  latencyMs: 150,
  failure: "timeout",
  handle: () => json({ message: "Not found" }, 404),
  error: (status) => json({ message: "Service unavailable" }, status),
};
