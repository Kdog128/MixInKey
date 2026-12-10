/**
 * The backup file: one JSON document with everything a visitor has made in
 * MixInKey, versioned and validated with Zod. Pure; client and server.
 *
 * Shape: `{ app: "mixinkey", version: 1, exported_at, missing?, data }`,
 * where `data` holds one array of rows per table in `BACKUP_TABLES` (parents
 * before children) and `missing` lists tables the file doesn't carry: the
 * exporting database didn't have them yet, or the file predates them (a
 * table absent from `data` is read as missing, so a restore leaves the
 * visitor's rows of it alone). Rows never carry `client_id`: a backup belongs
 * to whoever restores it. Columns are a fixed list per table (`TABLE_SPECS`),
 * so unknown keys in a file are dropped and the format doesn't drift with the
 * database. Every column is checked against its database type and CHECK
 * constraints (`COLUMN_TYPES`), so a restore never starts on a file the
 * database would refuse part-way.
 *
 * Left out on purpose: `share_tokens` (live credentials; a restored backup
 * must not re-open links the owner rotated), `research_runs` (job leases and
 * logs, meaningless on another device), `gigs.refilling` (a job flag), and
 * `guest_requests.guest_fingerprint` (a server-salted hash used only for rate
 * limits). Caches (`tracks_cache`, `bridge_cache`, …) aren't anyone's data.
 * Venues (the phases 10–18 track's venue memory) are in, so gigs keep their
 * room; that track's public feed and mashup ideas aren't yet.
 *
 * Used by `lib/backup/plan.ts`, `lib/backup/store.ts`, the `/api/backup`
 * routes and the Settings page. Key exports: `BACKUP_APP`, `BACKUP_VERSION`,
 * `BACKUP_TABLES`, `BackupTable`, `TABLE_SPECS`, `TableSpec`, `Backup`,
 * `BackupRow`, `parseBackup`, `emptyBackupData`, `MAX_BACKUP_BYTES`,
 * `MAX_TABLE_ROWS`, `MAX_TOTAL_ROWS`, `TABLE_LABELS`, `NOT_NULL`.
 */
import { z } from "zod";

export const BACKUP_APP = "mixinkey";
export const BACKUP_VERSION = 1;

/** The largest backup accepted, as JSON text. */
export const MAX_BACKUP_BYTES = 25 * 1024 * 1024;
export const MAX_TABLE_ROWS = 50_000;
export const MAX_TOTAL_ROWS = 150_000;

/** Every backed-up table, parents before children (the order rows are restored in). */
export const BACKUP_TABLES = [
  "venues",
  "gigs",
  "setlists",
  "setlist_tracks",
  "favorites",
  "comparison_history",
  "gig_pool_tracks",
  "gig_bench_tracks",
  "track_reactions",
  "taste_profiles",
  "perform_sessions",
  "perform_events",
  "guest_requests",
] as const;
export type BackupTable = (typeof BACKUP_TABLES)[number];

export type BackupRow = Record<string, unknown>;

export interface TableRef {
  column: string;
  table: BackupTable;
  /** The row can't exist without it (else the reference is cleared). */
  required: boolean;
}

export interface TableSpec {
  /** Stored columns (never `client_id`). */
  columns: readonly string[];
  /** Rows have a uuid `id` the restore keeps or remaps. */
  id: boolean;
  /** Columns pointing at other backed-up rows. */
  refs: readonly TableRef[];
  /** On a merge, rows come only with this parent (a gig's pool, a set's tracks, a session's events). */
  owner?: string;
  /** Unique among the visitor's rows besides `id`: a merge skips matches, and a file's duplicates keep the first. */
  unique?: readonly string[];
  /** Export order. */
  order: string;
}

const gigRef = (required: boolean): TableRef => ({ column: "gig_id", table: "gigs", required });

const GIG_TRACK = [
  "id", "gig_id", "position", "spotify_id", "isrc", "title", "artist", "mix", "album", "bpm", "musical_key", "camelot", "energy",
  "danceability", "genres", "year", "release_date", "duration_ms", "popularity", "artwork_url", "preview_url", "preview_provider",
  "sources", "provider_data", "confidence", "confidence_score", "reason", "note", "is_wildcard", "created_at", "updated_at",
] as const;

export const TABLE_SPECS: Record<BackupTable, TableSpec> = {
  // Venue memory (20261209060000_venues.sql). A seeded residency is one per visitor (`seed_key`).
  venues: {
    columns: [
      "id", "name", "city", "room_size", "typical_crowd", "usual_start", "usual_end", "timezone", "residency", "profile", "seed_key",
      "archived_at", "created_at", "updated_at",
    ],
    id: true,
    refs: [],
    unique: ["seed_key"],
    order: "created_at",
  },
  gigs: {
    columns: [
      "id", "name", "brief", "brief_settings", "gig_date", "start_time", "end_time", "peak_time", "timezone", "venue_notes", "vibe_notes",
      "status", "pool_ordered", "prep", "review_rating", "review_notes", "reviewed_at", "mix_url", "venue_id", "created_at", "updated_at",
    ],
    id: true,
    refs: [{ column: "venue_id", table: "venues", required: false }],
    order: "created_at",
  },
  setlists: { columns: ["id", "name", "gig_id", "created_at"], id: true, refs: [gigRef(false)], order: "created_at" },
  setlist_tracks: {
    columns: ["setlist_id", "spotify_id", "position"],
    id: false,
    refs: [{ column: "setlist_id", table: "setlists", required: true }],
    owner: "setlist_id",
    order: "position",
  },
  favorites: {
    columns: ["id", "spotify_id", "name", "artist", "bpm", "musical_key", "camelot", "image", "saved_at"],
    id: true,
    refs: [],
    unique: ["spotify_id"],
    order: "saved_at",
  },
  comparison_history: { columns: ["id", "track1_spotify_id", "track2_spotify_id", "score", "compared_at"], id: true, refs: [], order: "compared_at" },
  gig_pool_tracks: { columns: [...GIG_TRACK, "locked"], id: true, refs: [gigRef(true)], owner: "gig_id", unique: ["gig_id", "spotify_id"], order: "position" },
  gig_bench_tracks: {
    columns: [...GIG_TRACK, "rank_score", "rank_reason", "origin"],
    id: true,
    refs: [gigRef(true)],
    owner: "gig_id",
    unique: ["gig_id", "spotify_id"],
    order: "position",
  },
  track_reactions: {
    columns: ["id", "gig_id", "context", "reaction", "spotify_id", "track_key", "title", "artist", "track", "note", "created_at"],
    id: true,
    refs: [gigRef(false)],
    order: "created_at",
  },
  taste_profiles: {
    columns: ["answers", "learned", "learned_overflow", "learned_reset_at", "export_settings", "quiz_completed_at", "created_at", "updated_at"],
    id: false,
    refs: [],
    order: "created_at",
  },
  perform_sessions: {
    columns: ["id", "gig_id", "setlist_id", "mode", "status", "plan", "settings", "started_at", "ended_at", "created_at", "updated_at"],
    id: true,
    refs: [gigRef(false), { column: "setlist_id", table: "setlists", required: false }],
    order: "started_at",
  },
  perform_events: {
    columns: ["id", "session_id", "type", "at", "position", "from_position", "deck", "source", "confidence", "spotify_id", "track", "payload", "created_at"],
    id: true,
    refs: [{ column: "session_id", table: "perform_sessions", required: true }],
    owner: "session_id",
    order: "at",
  },
  guest_requests: {
    columns: [
      "id", "session_id", "gig_id", "kind", "status", "spotify_id", "title", "artist", "track", "guest_name", "message", "score",
      "score_detail", "created_at", "decided_at",
    ],
    id: true,
    refs: [{ column: "session_id", table: "perform_sessions", required: false }, gigRef(false)],
    order: "created_at",
  },
};

/** Plain-English names for restore summaries: [one, many]. */
export const TABLE_LABELS: Record<BackupTable, readonly [string, string]> = {
  venues: ["venue", "venues"],
  gigs: ["gig", "gigs"],
  setlists: ["set", "sets"],
  setlist_tracks: ["set track", "set tracks"],
  favorites: ["favorite", "favorites"],
  comparison_history: ["compared pair", "compared pairs"],
  gig_pool_tracks: ["pool track", "pool tracks"],
  gig_bench_tracks: ["bench track", "bench tracks"],
  track_reactions: ["reaction", "reactions"],
  taste_profiles: ["taste profile", "taste profiles"],
  perform_sessions: ["perform session", "perform sessions"],
  perform_events: ["perform log event", "perform log events"],
  guest_requests: ["guest request", "guest requests"],
};

// ─── Row schemas: the columns above, with the checks the database would make ──

const uuid = z.uuid();
const slug = z.string().regex(/^[a-z][a-z0-9_]*$/);
const text = z.string().max(20_000);
const optionalText = text.nullable().optional();
const nonEmpty = z.string().min(1).max(2_000);

const nullable = (type: z.ZodType) => type.nullable().optional();
const int = (min = -(2 ** 31), max = 2 ** 31 - 1) => nullable(z.int().min(min).max(max));
const smallint = (min = -32_768, max = 32_767) => int(min, max);
const real = nullable(z.number());
const fraction = nullable(z.number().min(0).max(1));
const timestamp = nullable(
  z
    .string()
    .regex(/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/, "isn't a date and time")
    .refine((value) => !Number.isNaN(Date.parse(value)), "isn't a date and time")
);
const jsonObject = z.record(z.string(), z.unknown());
const jsonArray = z.array(z.unknown());
const columns = (names: readonly string[], type: z.ZodType) => Object.fromEntries(names.map((name) => [name, type]));

/**
 * Every stored column's type by name, with the database's checks (the
 * migrations, and the pre-existing tables as `qa/db/baseline-inferred.sql`
 * has them), so a file the database would refuse is refused here, before a
 * restore writes anything. Where tables differ for the same name, the table's
 * entry in `OVERRIDES` wins.
 */
const COLUMN_TYPES: Record<string, z.ZodType> = {
  ...columns(
    [
      "name", "artist", "title", "brief", "timezone", "venue_notes", "vibe_notes", "review_notes", "spotify_id", "isrc", "mix", "album",
      "musical_key", "camelot", "release_date", "artwork_url", "preview_url", "preview_provider", "reason", "note", "rank_reason", "track_key",
      "image", "city", "typical_crowd", "seed_key",
    ],
    nullable(z.string())
  ),
  // jsonb: the shape the app reads (its default's type), so a stored value never breaks a reader.
  ...columns(["brief_settings", "prep", "provider_data", "track", "answers", "learned", "learned_overflow", "export_settings", "settings", "payload", "profile"], jsonObject.optional()),
  sources: jsonArray.optional(),
  // A Perform session's plan: track snapshots (`readSnapshot` reads them).
  plan: z.array(jsonObject).optional(),
  score_detail: nullable(jsonObject),
  ...columns(["created_at", "updated_at", "reviewed_at", "saved_at", "compared_at", "quiz_completed_at", "learned_reset_at", "started_at", "ended_at", "at", "decided_at", "archived_at"], timestamp),
  gig_date: nullable(z.iso.date()),
  ...columns(["start_time", "end_time", "peak_time", "usual_start", "usual_end"], nullable(z.iso.time())),
  ...columns(["pool_ordered", "is_wildcard", "locked", "residency"], nullable(z.boolean())),
  genres: nullable(z.array(z.string())),
  ...columns(["position", "from_position"], int()),
  duration_ms: int(0),
  year: smallint(),
  popularity: smallint(0, 100),
  deck: smallint(1, 4),
  ...columns(["bpm", "score", "rank_score", "confidence"], real),
  ...columns(["energy", "danceability", "confidence_score"], fraction),
};

/** A pool or bench track's checks (`20261209020100_cycle_dig.sql`). */
const GIG_TRACK_CHECKS: z.ZodRawShape = {
  title: nonEmpty,
  artist: nonEmpty,
  position: z.int().min(0).max(2 ** 31 - 1).optional(),
  bpm: nullable(z.number().gt(0).lt(400)),
  camelot: nullable(z.string().regex(/^(1[0-2]|[1-9])[AB]$/)),
  confidence: nullable(z.enum(["high", "medium", "low"])),
};

const OVERRIDES: Partial<Record<BackupTable, z.ZodRawShape>> = {
  venues: {
    name: z.string().min(1).max(200),
    city: nullable(z.string().min(1).max(100)),
    room_size: int(1, 100_000),
    typical_crowd: z.string().max(2_000).optional(),
  },
  gigs: {
    name: z.string().min(1).max(200),
    status: z.enum(["digging", "planned", "prepped", "played", "reviewed"]).optional(),
    review_rating: z.number().int().min(1).max(5).nullable().optional(),
    mix_url: z.string().max(2_000).nullable().optional(),
  },
  setlists: { name: nonEmpty },
  // A saved set may hold a track with no Spotify match (stored as "", as the setlist routes accept).
  setlist_tracks: { spotify_id: z.string().max(2_000), position: z.int().min(-(2 ** 31)).max(2 ** 31 - 1) },
  favorites: { spotify_id: nonEmpty },
  comparison_history: { track1_spotify_id: nonEmpty, track2_spotify_id: nonEmpty },
  gig_pool_tracks: GIG_TRACK_CHECKS,
  gig_bench_tracks: { ...GIG_TRACK_CHECKS, origin: slug.optional() },
  track_reactions: {
    context: slug.optional(),
    reaction: z.enum(["fire", "keep", "skip", "ice", "up", "down", "never", "always"]),
    title: nonEmpty,
    artist: nonEmpty,
    note: optionalText,
  },
  perform_sessions: { mode: z.enum(["perform", "chill"]).optional(), status: z.enum(["live", "paused", "ended"]).optional() },
  perform_events: { type: slug, source: slug.optional(), confidence: fraction, track: nullable(jsonObject) },
  guest_requests: {
    kind: z.enum(["request", "collab"]).optional(),
    track: nullable(jsonObject),
    status: z.enum(["pending", "accepted", "dismissed", "played"]).optional(),
    title: nonEmpty,
    artist: nonEmpty,
    guest_name: z.string().max(60).nullable().optional(),
    message: z.string().max(280).nullable().optional(),
  },
};

/**
 * Columns the database declares NOT NULL, per table (the ones a backup row
 * carries; `client_id` is set on restore). A row may leave them out (the
 * column default applies) but not send null. Kept in step with the
 * migrations by a test against the mock schema.
 */
export const NOT_NULL: Record<BackupTable, readonly string[]> = {
  venues: ["name", "typical_crowd", "residency", "profile", "created_at", "updated_at"],
  gigs: ["name", "brief", "brief_settings", "status", "pool_ordered", "prep", "created_at", "updated_at"],
  setlists: ["name"],
  setlist_tracks: ["spotify_id", "position"],
  favorites: ["spotify_id"],
  comparison_history: ["track1_spotify_id", "track2_spotify_id"],
  gig_pool_tracks: ["gig_id", "position", "title", "artist", "genres", "sources", "provider_data", "is_wildcard", "created_at", "updated_at", "locked"],
  gig_bench_tracks: ["gig_id", "position", "title", "artist", "genres", "sources", "provider_data", "is_wildcard", "created_at", "updated_at", "origin"],
  track_reactions: ["context", "reaction", "title", "artist", "track", "created_at"],
  taste_profiles: ["answers", "learned", "learned_overflow", "export_settings", "created_at", "updated_at"],
  perform_sessions: ["mode", "status", "plan", "settings", "started_at", "created_at", "updated_at"],
  perform_events: ["session_id", "type", "at", "source", "payload", "created_at"],
  guest_requests: ["kind", "status", "title", "artist", "created_at"],
};

function rowSchema(table: BackupTable) {
  const spec = TABLE_SPECS[table];
  const shape: Record<string, z.ZodType> = Object.fromEntries(spec.columns.map((column) => [column, COLUMN_TYPES[column]]));
  if (spec.id) shape.id = uuid;
  for (const ref of spec.refs) shape[ref.column] = ref.required ? uuid : uuid.nullable().optional();
  Object.assign(shape, OVERRIDES[table]);
  const untyped = spec.columns.filter((column) => !shape[column]);
  if (untyped.length) throw new Error(`lib/backup/format: no type for ${table}.${untyped.join(", ")}`);
  for (const column of NOT_NULL[table]) {
    shape[column] = shape[column].refine((value) => value !== null, { message: "can't be null" });
  }
  // Unknown keys (client_id included) are dropped.
  return z.object(shape);
}

const dataSchema = z.object(
  Object.fromEntries(BACKUP_TABLES.map((table) => [table, z.array(rowSchema(table)).max(MAX_TABLE_ROWS).default([])])) as Record<
    BackupTable,
    z.ZodDefault<z.ZodArray<z.ZodObject>>
  >
);

const backupSchema = z.object({
  app: z.literal(BACKUP_APP),
  version: z.literal(BACKUP_VERSION),
  exported_at: z.string().max(64),
  missing: z.array(z.enum(BACKUP_TABLES)).optional(),
  data: dataSchema,
});

export interface Backup {
  app: typeof BACKUP_APP;
  version: typeof BACKUP_VERSION;
  exported_at: string;
  /** Tables the file doesn't carry (the exporting database didn't have them yet, or the file predates them). */
  missing?: BackupTable[];
  data: Record<BackupTable, BackupRow[]>;
}

export const emptyBackupData = (): Record<BackupTable, BackupRow[]> =>
  Object.fromEntries(BACKUP_TABLES.map((table) => [table, []])) as unknown as Record<BackupTable, BackupRow[]>;

/** A parsed, checked backup, or the first problem in plain English. */
export function parseBackup(value: unknown): { ok: true; backup: Backup } | { ok: false; error: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, error: "This file isn't a MixInKey backup." };
  const head = value as Record<string, unknown>;
  if (head.app !== BACKUP_APP) return { ok: false, error: "This file isn't a MixInKey backup." };
  if (typeof head.version === "number" && head.version > BACKUP_VERSION) return { ok: false, error: "This backup comes from a newer MixInKey. Reload the page and try again." };
  const result = backupSchema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    return { ok: false, error: `The backup doesn't check out (${issue.path.join(".") || "file"}: ${issue.message}).` };
  }
  const backup = result.data as Backup;
  // A table the file doesn't have at all (an older export) isn't in it: the restore must leave the visitor's rows alone.
  const data = head.data as Record<string, unknown>;
  const missing = BACKUP_TABLES.filter((table) => backup.missing?.includes(table) || !Object.hasOwn(data, table));
  if (missing.length > 0) backup.missing = missing;
  const total = BACKUP_TABLES.reduce((sum, table) => sum + backup.data[table].length, 0);
  if (total > MAX_TOTAL_ROWS) return { ok: false, error: `The backup is too big (${total} rows; at most ${MAX_TOTAL_ROWS}).` };
  if (backup.data.taste_profiles.length > 1) return { ok: false, error: "The backup doesn't check out (data.taste_profiles: more than one profile)." };
  return { ok: true, backup };
}
