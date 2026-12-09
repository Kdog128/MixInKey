/**
 * Deezer fixtures: `GET api.deezer.com/search?q=` (track objects with signed
 * 30-second `preview` links) and the preview CDN `cdnt-preview.dzcdn.net`,
 * which streams the track's synthesized clip from `lib/mock/audio.ts` so the
 * in-browser Essentia fallback analyses real audio.
 *
 * Deezer's search documents `artist:`/`track:`/`album:` filters but not `isrc:`,
 * so an `isrc:` query matches nothing here (see qa/BASELINE.md fidelity notes).
 */
import { mockArtworkUrl } from "@/lib/mock/artwork";
import { mockClipWav } from "@/lib/mock/audio";
import { MOCK_TRACKS, baseTitle, hashInts, searchTracks, type MockTrack } from "@/lib/mock/catalog";
import { bytes, json, text, type MockProvider, type MockRequest } from "@/lib/mock/http";

const PREVIEW_HOST = "cdnt-preview.dzcdn.net";

const hex = (key: string, words: number) => hashInts(key, words).map((n) => n.toString(16).padStart(8, "0")).join("");

/** `/api/1/1/a/b/c/0/<md5-ish>.mp3` — the shape of Deezer's preview paths. */
function previewPath(track: MockTrack): string {
  const digest = hex(`deezer-preview:${track.id}`, 4);
  return `/api/1/1/${digest[0]}/${digest[1]}/${digest[2]}/0/${digest}.mp3`;
}

let tracksByPreviewPath: Map<string, MockTrack> | null = null;

function trackForPreview(path: string): MockTrack | undefined {
  tracksByPreviewPath ??= new Map(MOCK_TRACKS.map((t) => [previewPath(t), t]));
  return tracksByPreviewPath.get(path);
}

function previewUrl(track: MockTrack): string {
  const path = previewPath(track);
  const exp = Math.floor(Date.now() / 1000) + 900;
  return `https://${PREVIEW_HOST}${path}?hdnea=exp=${exp}~acl=${path}*~data=user_id=0,application_id=42~hmac=${hex(`hmac:${path}:${exp}`, 8)}`;
}

/** Deezer writes mix names as a version suffix: "Title (Extended Mix)". */
function deezerTitle(track: MockTrack): { title: string; short: string; version: string } {
  const short = baseTitle(track.title);
  const version = track.title.match(/\s+-\s+(.*(?:mix|edit|dub|version))$/i)?.[1];
  return version ? { title: `${short} (${version})`, short, version: `(${version})` } : { title: track.title, short, version: "" };
}

function trackObject(track: MockTrack) {
  const artist = track.artists[0];
  const [artistId, albumId] = hashInts(`deezer:${artist.id}|${track.album.id}`, 2).map((n) => 1_000 + (n % 9_000_000));
  const md5 = hex(`deezer-cover:${track.album.id}`, 4);
  const cover = (size: string) => mockArtworkUrl(track.album.id, size);
  const { title, short, version } = deezerTitle(track);
  return {
    id: track.deezerId,
    readable: true,
    title,
    title_short: short,
    title_version: version,
    link: `https://www.deezer.com/track/${track.deezerId}`,
    duration: Math.round(track.durationMs / 1000),
    rank: 100_000 + track.popularity * 9_000,
    explicit_lyrics: track.explicit,
    explicit_content_lyrics: track.explicit ? 1 : 0,
    explicit_content_cover: 0,
    preview: previewUrl(track),
    md5_image: md5,
    artist: {
      id: artistId,
      name: artist.name,
      link: `https://www.deezer.com/artist/${artistId}`,
      picture: cover("120"),
      picture_small: cover("56"),
      picture_medium: cover("250"),
      picture_big: cover("500"),
      picture_xl: cover("1000"),
      tracklist: `https://api.deezer.com/artist/${artistId}/top?limit=50`,
      type: "artist",
    },
    album: {
      id: albumId,
      title: track.album.name,
      cover: cover("120"),
      cover_small: cover("56"),
      cover_medium: cover("250"),
      cover_big: cover("500"),
      cover_xl: cover("1000"),
      md5_image: md5,
      tracklist: `https://api.deezer.com/album/${albumId}/tracks`,
      type: "album",
    },
    type: "track",
  };
}

function search(req: MockRequest): Response {
  if (req.url.pathname !== "/search" && req.url.pathname !== "/search/track") {
    return json({ error: { type: "DataException", message: "no data", code: 800 } });
  }
  const q = req.url.searchParams.get("q")?.trim() ?? "";
  if (!q) return json({ error: { type: "MissingParameterException", message: "Missing parameters: q", code: 501 } });
  const limit = Math.min(Math.max(Number(req.url.searchParams.get("limit") ?? 25) || 25, 1), 100);
  const matches = /^isrc:/i.test(q) ? [] : searchTracks(q, { limit: 100, provider: "deezer" });
  return json({ data: matches.slice(0, limit).map(trackObject), total: matches.length });
}

function preview(req: MockRequest): Response {
  const track = trackForPreview(req.url.pathname);
  if (!track || !req.url.searchParams.get("hdnea")) return text("Forbidden", 403, "text/html");
  return bytes(mockClipWav(track.clip), "audio/wav", { "cache-control": "public, max-age=3600" });
}

export const deezer: MockProvider = {
  name: "deezer",
  hosts: ["api.deezer.com", PREVIEW_HOST],
  latencyMs: 140,
  failure: 503,
  handle: (req) => (req.url.hostname === PREVIEW_HOST ? preview(req) : search(req)),
  error: (status) => json({ error: { type: "Exception", message: status === 429 ? "Quota limit exceeded" : "Service unavailable", code: status === 429 ? 4 : 700 } }, status),
};
