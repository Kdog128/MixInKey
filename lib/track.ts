/**
 * The shared track model: one `Track` shape for every track the app touches
 * (search results, favorites, Set Planner rows, the `tracks_cache`, What's
 * Next picks, and from Phase 2 gig pool/bench rows and research candidates),
 * plus `normalizeTrack`, which reads any of those shapes, including legacy
 * localStorage and DB rows, into it.
 *
 * Used by `lib/setlist.ts`, `lib/favorites.ts`, `lib/compatibility-pair.ts`
 * and `components/track-search.tsx`; new cycle code (gigs, Dig, Perform)
 * should take and return `Track`. Feature-specific shapes (`SetlistTrack`,
 * `FavoriteTrack`, `TrackResult`) stay as they are for stored data and are
 * built from a `Track`.
 *
 * The normalizer only reads and coerces; it never derives one field from
 * another (no Camelot from the musical key, no artwork lookup), so moving code
 * onto it changes no behaviour.
 *
 * Key exports: `Track`, `TrackSource`, `TrackConfidence`, `TrackResult`,
 * `TrackAnalysis`, `normalizeTrack`, `emptyTrack`, `trackKey`, `toTrackResult`.
 */
import type { CamelotKey } from "@/lib/camelot";

export type TrackConfidence = "high" | "medium" | "low";

/** Where a BPM/key (or the track itself) came from: a web page (research) or a MixInKey provider. */
export interface TrackSource {
  kind: "web" | "provider";
  /** e.g. "Beatport", "reccobeats". */
  label: string;
  url?: string;
  /** What this source says, when it gave a reading. */
  bpm?: number | null;
  camelot?: string | null;
}

export interface Track {
  /**
   * The id the app keys the track by: its Spotify id, or the provider id of
   * an iTunes search-fallback result (stored data has always used that id as
   * `spotify_id`). Null for tracks known only by artist and title.
   */
  spotify_id: string | null;
  title: string;
  artist: string;
  /** Spotify id of the first artist. */
  artist_id: string | null;
  /** "" when unknown, like `TrackResult.album`. */
  album: string;
  /** Version credit, e.g. "Extended Mix" (Krate's `mix`). */
  mix: string | null;
  bpm: number | null;
  /** As the source wrote it, e.g. "Am" or "A minor". */
  musical_key: string | null;
  /** Camelot label as the source wrote it, e.g. "8A". */
  camelot: string | null;
  /** 0–1. */
  energy: number | null;
  /** 0–1. */
  danceability: number | null;
  genres: string[];
  artwork_url: string | null;
  preview_url: string | null;
  duration_ms: number | null;
  /** Spotify popularity, 0–100. */
  popularity: number | null;
  /** "YYYY", "YYYY-MM" or "YYYY-MM-DD". */
  release_date: string | null;
  isrc: string | null;
  explicit: boolean | null;
  /** Web and provider evidence for the BPM/key. */
  sources: TrackSource[];
  confidence: TrackConfidence | null;
  /** The provider the BPM/key came from (`tracks_cache.source`), e.g. "reccobeats". */
  provider: string | null;
}

/** A track search result (`/api/spotify/search`), as the search box and Compatibility use it. */
export interface TrackResult {
  id: string;
  spotify_id?: string | null;
  name: string;
  artist: string;
  artist_id: string | null;
  album: string;
  image: string | null;
  preview_url: string | null;
  duration_ms: number;
  popularity: number;
  explicit: boolean;
  release_date: string | null;
  isrc?: string | null;
}

/** BPM and key from the analysis pipeline (a subset of Compatibility's `TrackFeatures`). */
export interface TrackAnalysis {
  bpm: number | null;
  musical_key: string | null;
  camelot: CamelotKey | null;
}

export function emptyTrack(): Track {
  return {
    spotify_id: null,
    title: "",
    artist: "",
    artist_id: null,
    album: "",
    mix: null,
    bpm: null,
    musical_key: null,
    camelot: null,
    energy: null,
    danceability: null,
    genres: [],
    artwork_url: null,
    preview_url: null,
    duration_ms: null,
    popularity: null,
    release_date: null,
    isrc: null,
    explicit: null,
    sources: [],
    confidence: null,
    provider: null,
  };
}

type Fields = Record<string, unknown>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONFIDENCE = new Set<string>(["high", "medium", "low"]);

const isRecord = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Trimmed non-empty string, or null. */
function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** A finite number, also from a numeric string. */
function num(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

const positive = (value: unknown) => {
  const n = num(value);
  return n != null && n > 0 ? n : null;
};

const nonNegative = (value: unknown) => {
  const n = num(value);
  return n != null && n >= 0 ? n : null;
};

/** First field that `read` accepts. */
function pick<T>(raw: Fields, keys: string[], read: (value: unknown) => T | null): T | null {
  for (const key of keys) {
    const value = read(raw[key]);
    if (value != null) return value;
  }
  return null;
}

/** 0–1 as is; Krate's 1–10 scale ÷ 10; percentages ÷ 100. */
function unit(value: unknown): number | null {
  const n = nonNegative(value);
  if (n == null) return null;
  if (n <= 1) return n;
  if (n <= 10) return n / 10;
  return n <= 100 ? n / 100 : null;
}

/** "A, B" or ["A", "B"] or [{ name: "A" }, …]. */
function names(value: unknown): string | null {
  if (!Array.isArray(value)) return text(value);
  const list = value.map((item) => text(isRecord(item) ? item.name : item)).filter((n): n is string => n != null);
  return list.length > 0 ? list.join(", ") : null;
}

function genres(raw: Fields): string[] {
  const value = raw.genres ?? raw.genre;
  const list = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  return [...new Set(list.map(text).filter((g): g is string => g != null))];
}

/** A Camelot label string, or a `CamelotKey` object's label. */
function camelot(value: unknown): string | null {
  return isRecord(value) ? text(value.label) : text(value);
}

function source(value: unknown): TrackSource | null {
  if (!isRecord(value)) return null;
  const label = text(value.label);
  if (!label) return null;
  const out: TrackSource = { kind: value.kind === "provider" ? "provider" : "web", label };
  const url = text(value.url);
  if (url) out.url = url;
  if (value.bpm !== undefined) out.bpm = positive(value.bpm);
  if (value.camelot !== undefined) out.camelot = camelot(value.camelot);
  return out;
}

function confidence(raw: Fields): TrackConfidence | null {
  const level = text(raw.confidence)?.toLowerCase();
  if (level && CONFIDENCE.has(level)) return level as TrackConfidence;
  return raw.low_confidence === true ? "low" : null;
}

/** `id` counts as the track id unless it's a DB row's uuid. */
const trackId = (value: unknown) => {
  const id = text(value);
  return id && !UUID_RE.test(id) ? id : null;
};

/**
 * Reads any track-like object into a `Track`, or null when it has neither a
 * title nor an id. Accepted fields (first non-empty wins):
 *
 * - id: `spotify_id`, `id` (search results; ignored when it's a row uuid)
 * - title: `title`, `name` · artist: `artist`, `artists` (strings or `{ name }`)
 * - artwork: `image`, `artwork_url`, `artwork` · preview: `preview_url`, `previewUrl`
 * - BPM: `bpm`, `tempo` (numbers or numeric strings, > 0)
 * - key: `musical_key`, `key` (strings) · Camelot: `camelot` (label or `CamelotKey`), `camelot_label`
 * - energy, danceability: 0–1, Krate's 1–10 or percent, stored as 0–1
 * - genres: `genres` (array or comma list), `genre` · release: `release_date`, `year`
 * - sources: `[{ label, url }]` (web) or `[{ kind, label, url?, bpm?, camelot? }]`
 * - confidence: `confidence` ("high" | "medium" | "low"), `low_confidence: true` → "low"
 * - provider: `provider`, `source` (a provider name, as in `tracks_cache`)
 */
export function normalizeTrack(raw: unknown): Track | null {
  if (!isRecord(raw)) return null;
  const spotifyId = pick(raw, ["spotify_id"], text) ?? pick(raw, ["id"], trackId);
  const title = pick(raw, ["title", "name"], text);
  if (!spotifyId && !title) return null;

  const year = num(raw.year);
  return {
    spotify_id: spotifyId,
    title: title ?? "",
    artist: pick(raw, ["artist", "artists"], names) ?? "",
    artist_id: text(raw.artist_id),
    album: pick(raw, ["album"], (value) => (isRecord(value) ? text(value.name) : text(value))) ?? "",
    mix: text(raw.mix),
    bpm: pick(raw, ["bpm", "tempo"], positive),
    musical_key: pick(raw, ["musical_key", "key"], text),
    camelot: pick(raw, ["camelot", "camelot_label"], camelot),
    energy: unit(raw.energy),
    danceability: unit(raw.danceability),
    genres: genres(raw),
    artwork_url: pick(raw, ["image", "artwork_url", "artwork"], text),
    preview_url: pick(raw, ["preview_url", "previewUrl"], text),
    duration_ms: nonNegative(raw.duration_ms),
    popularity: nonNegative(raw.popularity),
    release_date: text(raw.release_date) ?? (year != null && year > 0 ? String(Math.trunc(year)) : null),
    isrc: text(raw.isrc),
    explicit: typeof raw.explicit === "boolean" ? raw.explicit : null,
    sources: Array.isArray(raw.sources)
      ? raw.sources.map(source).filter((s): s is TrackSource => s != null)
      : [],
    confidence: confidence(raw),
    provider: pick(raw, ["provider", "source"], text),
  };
}

const squash = (value: string) => value.toLowerCase().replace(/\s+/g, " ").trim();

/** Dedupe key: the track id, else `artist|title|mix` lowercased. */
export function trackKey(track: Pick<Track, "spotify_id" | "artist" | "title" | "mix">): string {
  if (track.spotify_id) return track.spotify_id;
  return `~${squash(track.artist)}|${squash(track.title)}|${squash(track.mix ?? "")}`;
}

/** The search-result shape the search box, Compatibility and `buildSetlistTrack` take. */
export function toTrackResult(track: Track): TrackResult {
  return {
    id: track.spotify_id ?? "",
    name: track.title,
    artist: track.artist,
    artist_id: track.artist_id,
    album: track.album,
    image: track.artwork_url,
    preview_url: track.preview_url,
    duration_ms: track.duration_ms ?? 0,
    popularity: track.popularity ?? 0,
    explicit: track.explicit ?? false,
    release_date: track.release_date,
    isrc: track.isrc,
  };
}
