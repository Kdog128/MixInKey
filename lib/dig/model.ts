/**
 * Dig's API shapes and row mapping: pool and bench tracks (the shared
 * `Track` plus row id, position, why it fits, confidence, wildcard, lock,
 * reaction, bench rank), research runs as the UI sees them, and the
 * `DigView` every Dig route returns. Pure; client and server.
 *
 * Key exports: `POOL_SIZE`, `BENCH_TARGET`, `BENCH_MIN`, `POLL_MS`,
 * `Reaction`, `DigTrack`, `PoolTrack`, `BenchTrack`, `RunLogLine`,
 * `RunCounts`, `ResearchRunView`, `DigView`, `DigTrackRow`,
 * `TRACK_ROW_COLUMNS`, `toDigTrack`, `toPoolTrack`, `toBenchTrack`,
 * `toRunView`, `trackLine`.
 */
import { normalizeTrack, type Track } from "@/lib/track";

/** The pool always holds this many tracks once research has filled it. */
export const POOL_SIZE = 50;
/** Most tracks one pool import takes (`POST /api/gigs/[id]/pool/import`); a longer playlist is cut to its first ones before any lookup. */
export const POOL_IMPORT_MAX = 500;
/** Research overflow and refills aim for this many bench tracks. */
export const BENCH_TARGET = 15;
/** Below this the bench refills automatically. */
export const BENCH_MIN = 8;
/** At most this many wildcards in the pool (Krate showed about one in ten). */
export const MAX_POOL_WILDCARDS = 5;
/** How often the UI polls `GET /api/gigs/[id]` while `poll` is true. */
export const POLL_MS = 2500;

export type Reaction = "fire" | "keep" | "skip" | "ice";

export interface DigTrack extends Track {
  /** Row id (uuid) — use it in Dig routes; `spotify_id` is the track. */
  id: string;
  position: number;
  /** Release year of this version. */
  year: number | null;
  /** One line on why it fits the brief. */
  reason: string | null;
  /** The confidence explanation (tooltip), e.g. "ReccoBeats: 124 BPM, 8A. Beatport agrees." */
  note: string | null;
  /** 0–1. */
  confidence_score: number | null;
  /** "Deliberately outside your usual taste, still fits the brief." */
  is_wildcard: boolean;
  preview_provider: string | null;
  /** Providers had no BPM/key; the browser could run Essentia on the preview. */
  needs_analysis: boolean;
  /** Record label, from research. */
  label: string | null;
}

export interface PoolTrack extends DigTrack {
  locked: boolean;
  /** The DJ's 🔥 or 👍 on this track in this gig (👎/🧊 remove it). */
  reaction: "fire" | "keep" | null;
}

export interface BenchTrack extends DigTrack {
  rank_score: number | null;
  /** Why it ranks where it does, e.g. "You 🔥'd Amani Sol". */
  rank_reason: string | null;
  /** research | recs | refill | demoted */
  origin: string;
}

export interface RunLogLine {
  at: string;
  level: "info" | "warn" | "error";
  message: string;
}

export interface RunCounts {
  candidates: number;
  verified: number;
  rejected: number;
  pool: number;
  bench: number;
  wildcards: number;
}

export type RunStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

export interface ResearchRunView {
  id: string;
  /** dig | redig | refill */
  kind: string;
  status: RunStatus;
  /** queued or running. */
  active: boolean;
  stage: string;
  log: RunLogLine[];
  counts: RunCounts;
  /** Candidates checked so far / found. */
  progress: { done: number; total: number };
  notes: string | null;
  /** no_key | cap_visitor | cap_global | nothing_verified | provider_timeout | rate_limited | bad_response | … */
  error_code: string | null;
  error: string | null;
  /** Reused research from an identical brief (no Perplexity calls). */
  cached: boolean;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  /** While running: when the current worker's lease ends (a run past it is picked up by the next poll). */
  lease_expires_at: string | null;
}

export interface DigView {
  /** The latest dig or re-dig (active, or the last one that finished): drives the research status and log. */
  run: ResearchRunView | null;
  /** The latest bench refill: drives the bench's "Filling…" state and the "Bench couldn't refill" toast. */
  refill: ResearchRunView | null;
  pool: PoolTrack[];
  bench: BenchTrack[];
  /** A bench refill is in flight. */
  refilling: boolean;
  /** The pool is in set order (sorted or dragged). */
  pool_ordered: boolean;
  counts: { pool: number; bench: number; wildcards: number; fire: number; locked: number; target: number };
  /** Keep polling every `POLL_MS` while true. */
  poll: boolean;
}

/** The columns a pool/bench row shares with a researched track. */
export interface DigTrackRow {
  spotify_id: string | null;
  isrc: string | null;
  title: string;
  artist: string;
  mix: string | null;
  album: string | null;
  bpm: number | null;
  musical_key: string | null;
  camelot: string | null;
  energy: number | null;
  danceability: number | null;
  genres: string[];
  year: number | null;
  release_date: string | null;
  duration_ms: number | null;
  popularity: number | null;
  artwork_url: string | null;
  preview_url: string | null;
  preview_provider: string | null;
  sources: unknown[];
  provider_data: Record<string, unknown>;
  confidence: "high" | "medium" | "low" | null;
  confidence_score: number | null;
  reason: string | null;
  note: string | null;
  is_wildcard: boolean;
}

export const TRACK_ROW_COLUMNS = [
  "spotify_id", "isrc", "title", "artist", "mix", "album", "bpm", "musical_key", "camelot", "energy", "danceability",
  "genres", "year", "release_date", "duration_ms", "popularity", "artwork_url", "preview_url", "preview_provider",
  "sources", "provider_data", "confidence", "confidence_score", "reason", "note", "is_wildcard",
] as const satisfies readonly (keyof DigTrackRow)[];

type Row = Record<string, unknown>;

const num = (value: unknown) => {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
};
const str = (value: unknown) => (typeof value === "string" && value ? value : null);
const record = (value: unknown): Row => (value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : {});

export function toDigTrack(row: Row): DigTrack {
  const track = normalizeTrack(row) ?? normalizeTrack({ title: row.title ?? "" })!;
  const data = record(row.provider_data);
  return {
    ...track,
    provider: str(record(data.pipeline).source) ?? track.provider,
    id: String(row.id),
    position: num(row.position) ?? 0,
    year: num(row.year),
    reason: str(row.reason),
    note: str(row.note),
    confidence_score: num(row.confidence_score),
    is_wildcard: row.is_wildcard === true,
    preview_provider: str(row.preview_provider),
    needs_analysis: data.needs_analysis === true,
    label: str(data.label),
  };
}

export function toPoolTrack(row: Row, reaction: PoolTrack["reaction"] = null): PoolTrack {
  return { ...toDigTrack(row), locked: row.locked === true, reaction };
}

export function toBenchTrack(row: Row): BenchTrack {
  return { ...toDigTrack(row), rank_score: num(row.rank_score), rank_reason: str(row.rank_reason), origin: str(row.origin) ?? "research" };
}

const EMPTY_COUNTS: RunCounts = { candidates: 0, verified: 0, rejected: 0, pool: 0, bench: 0, wildcards: 0 };

export function toRunView(row: Row): ResearchRunView {
  const status = (["queued", "running", "succeeded", "failed", "cancelled"].includes(String(row.status)) ? row.status : "failed") as RunStatus;
  const counts = { ...EMPTY_COUNTS, ...record(row.counts) } as RunCounts;
  const candidates = Array.isArray(row.candidates) && row.candidates.length > 0 ? row.candidates.length : counts.candidates;
  return {
    id: String(row.id),
    kind: String(row.kind ?? "dig"),
    status,
    active: status === "queued" || status === "running",
    stage: String(row.stage ?? ""),
    log: Array.isArray(row.log) ? (row.log as RunLogLine[]) : [],
    counts,
    progress: { done: Math.min(num(row.cursor) ?? 0, candidates), total: candidates },
    notes: str(row.notes),
    error_code: str(row.error_code),
    error: str(row.error),
    cached: row.cached_from != null,
    created_at: String(row.created_at ?? ""),
    started_at: str(row.started_at),
    finished_at: str(row.finished_at),
    lease_expires_at: str(row.lease_expires_at),
  };
}

/** "Artist — Title (Mix)", as toasts and log lines name a track. */
export function trackLine(track: { artist: string; title: string; mix?: string | null }): string {
  const mix = track.mix && !track.title.toLowerCase().includes(track.mix.toLowerCase()) ? ` (${track.mix})` : "";
  return `${track.artist} — ${track.title}${mix}`;
}
