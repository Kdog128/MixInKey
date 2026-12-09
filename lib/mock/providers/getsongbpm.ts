/**
 * GetSongBPM fixture: `GET api.getsong.co/search/?api_key=&type=&lookup=`.
 * `type=both` takes `song:<title> artist:<artist>`, `type=song` a bare title.
 * Hits come back as `{ search: [...] }` with string `tempo` and `key_of` in the
 * site's notation (♯/♭, "m" for minor); misses as `{ search: { error: "no result" } }`.
 */
import {
  MOCK_TRACKS,
  baseTitle,
  hashInts,
  mockUuid,
  normalizeText,
  pitchClassAndMode,
  providerView,
  type MockTrack,
} from "@/lib/mock/catalog";
import { json, type MockProvider, type MockRequest } from "@/lib/mock/http";

const NOTE_NAMES = ["C", "D♭", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];

const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const shortId = (key: string) => hashInts(key, 2).map((n) => n.toString(36)).join("").slice(0, 8);

function result(track: MockTrack) {
  const view = providerView(track, "getsongbpm")!;
  const { pitch, mode } = pitchClassAndMode(view.camelot);
  const artist = track.artists[0];
  const title = baseTitle(track.title);
  const id = shortId(`gsb:${track.id}`);
  return {
    id,
    title,
    uri: `https://getsongbpm.com/song/${slug(title)}/${id}`,
    artist: {
      id: shortId(`gsb-artist:${artist.id}`),
      name: artist.name,
      uri: `https://getsongbpm.com/artist/${slug(artist.name)}/${shortId(`gsb-artist:${artist.id}`)}`,
      img: null,
      genres: artist.genres.slice(0, 2),
      from: artist.country,
      mbid: mockUuid(`mb-artist:${artist.id}`),
    },
    album: { title: track.album.name, uri: null, year: track.album.releaseDate.slice(0, 4) },
    tempo: String(view.bpm),
    time_sig: "4/4",
    key_of: `${NOTE_NAMES[pitch]}${mode === 0 ? "m" : ""}`,
    open_key: `${((view.camelot.number + 4) % 12) + 1}${view.camelot.letter === "A" ? "m" : "d"}`,
    danceability: Math.round(track.danceability * 100),
    acousticness: Math.round(track.energy * 7),
  };
}

const sameTitle = (track: MockTrack, title: string) =>
  normalizeText(baseTitle(track.title)) === normalizeText(baseTitle(title));

/** `song:… artist:…` → candidates matching both; a bare title → every same-titled song. */
function find(type: string, lookup: string): MockTrack[] {
  const pool = MOCK_TRACKS.filter((t) => !t.missing.has("getsongbpm"));
  if (type === "both") {
    const song = lookup.match(/song:(.*?)(?=\s+artist:|$)/i)?.[1]?.trim() ?? "";
    const artist = normalizeText(lookup.match(/artist:(.*)$/i)?.[1] ?? "");
    return pool.filter(
      (t) => sameTitle(t, song) && t.artists.some((a) => normalizeText(a.name).includes(artist) || artist.includes(normalizeText(a.name)))
    );
  }
  return pool.filter((t) => sameTitle(t, lookup));
}

function handle(req: MockRequest): Response {
  const params = req.url.searchParams;
  if (!/^\/search\/?$/.test(req.url.pathname)) return json({ error: "Invalid endpoint" }, 404);
  if (!params.get("api_key")) return json({ error: "API key is missing" }, 401);
  const type = params.get("type") ?? "song";
  const lookup = params.get("lookup") ?? "";
  const matches = find(type, lookup).slice(0, 10);
  return json({ search: matches.length ? matches.map(result) : { error: "no result" } });
}

export const getsongbpm: MockProvider = {
  name: "getsongbpm",
  hosts: ["api.getsong.co"],
  latencyMs: 420,
  failure: 503,
  handle,
  error: (status) => json({ error: status === 429 ? "Too many requests" : "Service unavailable" }, status),
};
