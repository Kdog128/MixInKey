/**
 * Table definitions for the mock-mode in-memory DB (`lib/mock/db`), mirroring
 * the Supabase tables the app uses: the pre-cycle tables (columns from the
 * `create table` comments in `lib/tracks-cache.ts` and the
 * favorites/history/setlists/bridge/next-track routes, also in
 * `qa/db/baseline-inferred.sql`) and the DJ set cycle tables from
 * `supabase/migrations/2026120902*_cycle_*.sql`, Phase 2's
 * `20261209030500_dig_research_state.sql`, Phase 7b's
 * `20261209045000_festival_lookups.sql` and
 * `20261209046000_accounts_claim.sql` (with `20261211000000_visitor_claim_keys.sql`), and the phases 10–18 track's public
 * gigs feed (`20261209050000_gig_feed.sql`), venues
 * (`20261209060000_venues.sql`) and mashup ideas
 * (`20261209070000_mashup_ideas.sql`), plus the recs engine's
 * `taste_profiles.learned_overflow` and `learned_reset_at` (`20261210020000_recs_record_reaction.sql`) (same columns, defaults,
 * not-nulls, unique keys and foreign keys; check constraints and RLS are not
 * modelled — mock mode has one trusted server).
 *
 * Used by `client.ts` (defaults, constraints, embeds), `store.ts` (empty
 * tables) and `seed.ts`. To add a table in a later phase, add one entry to
 * `MOCK_TABLES` (mirroring its migration) and a test in `client.test.ts`.
 *
 * Key exports: `MOCK_TABLES`, `TableName`, `TableSchema`, `Row`, `MockTables`,
 * `tableSchema`, `materializeRow`, `touchedAt`.
 */

export type Row = Record<string, unknown>;

export interface ForeignKey {
  table: string;
  column: string;
  onDelete: "cascade" | "restrict" | "set null";
}

export interface TableSchema {
  /** Column names, in `select *` order. */
  columns: readonly string[];
  primaryKey: readonly string[];
  unique?: readonly (readonly string[])[];
  notNull?: readonly string[];
  /** Applied when an insert omits the column (an explicit `null` stays null). */
  defaults?: Readonly<Record<string, () => unknown>>;
  references?: Readonly<Record<string, ForeignKey>>;
  /** Per-visitor table: rows carry `client_id` and get the lazy demo seed. */
  clientScoped?: boolean;
  /** Column set to now() on every update, like the migrations' `mixinkey_set_updated_at` trigger. */
  touch?: string;
}

const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const value = <T>(v: T) => () => v;
const emptyObject = () => ({});
const emptyArray = () => [];

/** Columns shared by `gig_pool_tracks` and `gig_bench_tracks` (the shared track model). */
const GIG_TRACK_COLUMNS = [
  "id", "client_id", "gig_id", "position", "spotify_id", "isrc", "title", "artist", "mix", "album",
  "bpm", "musical_key", "camelot", "energy", "danceability", "genres", "year", "release_date",
  "duration_ms", "popularity", "artwork_url", "preview_url", "preview_provider", "sources",
  "provider_data", "confidence", "confidence_score", "reason", "note", "is_wildcard",
] as const;

const GIG_TRACK_DEFAULTS = {
  id: uuid,
  position: value(0),
  genres: emptyArray,
  sources: emptyArray,
  provider_data: emptyObject,
  is_wildcard: value(false),
  created_at: now,
  updated_at: now,
};

const GIG_TRACK_NOT_NULL = [
  "client_id", "gig_id", "position", "title", "artist", "genres", "sources", "provider_data",
  "is_wildcard", "created_at", "updated_at",
];

const gigRef = (onDelete: ForeignKey["onDelete"]): ForeignKey => ({ table: "gigs", column: "id", onDelete });

export const MOCK_TABLES = {
  tracks_cache: {
    columns: [
      "spotify_id", "artist", "title", "bpm", "musical_key", "camelot_label", "source",
      "popularity", "genres", "artwork_url", "release_date", "cached_at",
      "lookup_attempted_at", "essentia_attempted_at",
    ],
    primaryKey: ["spotify_id"],
    defaults: { genres: () => [], cached_at: now },
  },
  bridge_cache: {
    columns: ["cache_key", "result", "created_at"],
    primaryKey: ["cache_key"],
    notNull: ["result"],
    defaults: { created_at: now },
  },
  next_track_cache: {
    columns: ["cache_key", "result", "created_at"],
    primaryKey: ["cache_key"],
    notNull: ["result"],
    defaults: { created_at: now },
  },
  favorites: {
    columns: [
      "id", "client_id", "spotify_id", "name", "artist", "bpm", "musical_key", "camelot",
      "image", "saved_at",
    ],
    primaryKey: ["id"],
    unique: [["client_id", "spotify_id"]],
    notNull: ["client_id", "spotify_id"],
    defaults: { id: uuid, saved_at: now },
    clientScoped: true,
  },
  setlists: {
    columns: ["id", "name", "created_at", "client_id", "gig_id"],
    primaryKey: ["id"],
    notNull: ["name"],
    defaults: { id: uuid, created_at: now },
    references: { gig_id: gigRef("set null") },
    clientScoped: true,
  },
  setlist_tracks: {
    columns: ["id", "setlist_id", "spotify_id", "position"],
    primaryKey: ["id"],
    notNull: ["spotify_id", "position"],
    defaults: { id: uuid },
    references: { setlist_id: { table: "setlists", column: "id", onDelete: "cascade" } },
  },
  comparison_history: {
    columns: ["id", "track1_spotify_id", "track2_spotify_id", "score", "compared_at", "client_id"],
    primaryKey: ["id"],
    notNull: ["track1_spotify_id", "track2_spotify_id"],
    defaults: { id: uuid, compared_at: now },
    clientScoped: true,
  },

  // ─── DJ set cycle (supabase/migrations/20261209020*_cycle_*.sql) ───────────
  gigs: {
    columns: [
      "id", "client_id", "name", "brief", "brief_settings", "gig_date", "start_time", "end_time",
      "peak_time", "timezone", "venue_notes", "vibe_notes", "status", "pool_ordered", "refilling",
      "prep", "review_rating", "review_notes", "reviewed_at", "mix_url", "created_at", "updated_at",
      // 20261209060000_venues.sql
      "venue_id",
    ],
    primaryKey: ["id"],
    notNull: [
      "client_id", "name", "brief", "brief_settings", "status", "pool_ordered", "refilling", "prep",
      "created_at", "updated_at",
    ],
    defaults: {
      id: uuid,
      brief: value(""),
      brief_settings: emptyObject,
      status: value("digging"),
      pool_ordered: value(false),
      refilling: value(false),
      prep: emptyObject,
      created_at: now,
      updated_at: now,
    },
    references: { venue_id: { table: "venues", column: "id", onDelete: "set null" } },
    clientScoped: true,
    touch: "updated_at",
  },
  gig_pool_tracks: {
    columns: [...GIG_TRACK_COLUMNS, "locked", "created_at", "updated_at"],
    primaryKey: ["id"],
    unique: [["gig_id", "spotify_id"]],
    notNull: [...GIG_TRACK_NOT_NULL, "locked"],
    defaults: { ...GIG_TRACK_DEFAULTS, locked: value(false) },
    references: { gig_id: gigRef("cascade") },
    clientScoped: true,
    touch: "updated_at",
  },
  gig_bench_tracks: {
    columns: [...GIG_TRACK_COLUMNS, "rank_score", "rank_reason", "origin", "created_at", "updated_at"],
    primaryKey: ["id"],
    unique: [["gig_id", "spotify_id"]],
    notNull: [...GIG_TRACK_NOT_NULL, "origin"],
    defaults: { ...GIG_TRACK_DEFAULTS, origin: value("research") },
    references: { gig_id: gigRef("cascade") },
    clientScoped: true,
    touch: "updated_at",
  },
  track_reactions: {
    columns: [
      "id", "client_id", "gig_id", "context", "reaction", "spotify_id", "track_key", "title", "artist",
      "track", "note", "created_at",
    ],
    primaryKey: ["id"],
    notNull: ["client_id", "context", "reaction", "title", "artist", "track", "created_at"],
    defaults: { id: uuid, context: value("dig"), track: emptyObject, created_at: now },
    references: { gig_id: gigRef("set null") },
    clientScoped: true,
  },
  taste_profiles: {
    // learned_overflow, learned_reset_at: 20261210020000_recs_record_reaction.sql.
    columns: [
      "client_id", "answers", "learned", "export_settings", "quiz_completed_at", "created_at", "updated_at", "learned_overflow",
      "learned_reset_at",
    ],
    primaryKey: ["client_id"],
    notNull: ["answers", "learned", "export_settings", "created_at", "updated_at", "learned_overflow"],
    defaults: {
      answers: emptyObject,
      learned: () => ({ artists: {}, styles: {}, notes: [] }),
      export_settings: emptyObject,
      learned_overflow: () => ({ artists: {}, styles: {} }),
      created_at: now,
      updated_at: now,
    },
    clientScoped: true,
    touch: "updated_at",
  },
  research_runs: {
    columns: [
      "id", "client_id", "gig_id", "kind", "status", "stage", "log", "counts", "input", "brief_hash",
      "notes", "error_code", "error", "attempts", "lease_owner", "lease_expires_at", "heartbeat_at",
      "created_at", "started_at", "finished_at", "updated_at",
      // 20261209030500_dig_research_state.sql
      "candidates", "cursor", "searches", "cached_from",
    ],
    primaryKey: ["id"],
    notNull: [
      "client_id", "kind", "status", "stage", "log", "counts", "input", "attempts",
      "created_at", "updated_at", "candidates", "cursor", "searches",
    ],
    defaults: {
      id: uuid,
      kind: value("dig"),
      status: value("queued"),
      stage: value(""),
      log: emptyArray,
      counts: emptyObject,
      input: emptyObject,
      attempts: value(0),
      created_at: now,
      updated_at: now,
      candidates: emptyArray,
      cursor: value(0),
      searches: value(0),
    },
    references: {
      // 20261210050000_research_runs_outlive_gig.sql: runs (and the spend the caps count) outlive their gig.
      gig_id: gigRef("set null"),
      cached_from: { table: "research_runs", column: "id", onDelete: "set null" },
    },
    clientScoped: true,
    touch: "updated_at",
  },
  perform_sessions: {
    columns: [
      "id", "client_id", "gig_id", "setlist_id", "mode", "status", "plan", "settings", "started_at",
      "ended_at", "created_at", "updated_at",
    ],
    primaryKey: ["id"],
    notNull: ["client_id", "mode", "status", "plan", "settings", "started_at", "created_at", "updated_at"],
    defaults: {
      id: uuid,
      mode: value("perform"),
      status: value("live"),
      plan: emptyArray,
      settings: emptyObject,
      started_at: now,
      created_at: now,
      updated_at: now,
    },
    references: {
      gig_id: gigRef("cascade"),
      setlist_id: { table: "setlists", column: "id", onDelete: "set null" },
    },
    clientScoped: true,
    touch: "updated_at",
  },
  perform_events: {
    columns: [
      "id", "client_id", "session_id", "type", "at", "position", "from_position", "deck", "source",
      "confidence", "spotify_id", "track", "payload", "created_at",
    ],
    primaryKey: ["id"],
    notNull: ["client_id", "session_id", "type", "at", "source", "payload", "created_at"],
    defaults: { id: uuid, at: now, source: value("manual"), payload: emptyObject, created_at: now },
    references: { session_id: { table: "perform_sessions", column: "id", onDelete: "cascade" } },
    clientScoped: true,
  },
  guest_requests: {
    columns: [
      "id", "client_id", "session_id", "gig_id", "kind", "status", "spotify_id", "title", "artist",
      "track", "guest_name", "message", "guest_fingerprint", "score", "score_detail", "created_at",
      "decided_at",
    ],
    primaryKey: ["id"],
    notNull: ["client_id", "kind", "status", "title", "artist", "created_at"],
    defaults: { id: uuid, kind: value("request"), status: value("pending"), created_at: now },
    references: {
      session_id: { table: "perform_sessions", column: "id", onDelete: "cascade" },
      gig_id: gigRef("cascade"),
    },
    clientScoped: true,
  },
  share_tokens: {
    columns: ["token", "client_id", "gig_id", "session_id", "scope", "created_at", "expires_at", "revoked_at"],
    primaryKey: ["token"],
    notNull: ["client_id", "scope", "created_at"],
    defaults: { created_at: now },
    references: {
      gig_id: gigRef("cascade"),
      session_id: { table: "perform_sessions", column: "id", onDelete: "cascade" },
    },
    clientScoped: true,
  },
  // 20261209045000_festival_lookups.sql (Phase 7b, Festival Match).
  festival_lookups: {
    columns: ["id", "client_id", "url", "url_hash", "status", "searches", "festival", "error_code", "created_at"],
    primaryKey: ["id"],
    notNull: ["client_id", "url", "url_hash", "status", "searches", "festival", "created_at"],
    defaults: { id: uuid, status: value("succeeded"), searches: value(0), festival: emptyObject, created_at: now },
    clientScoped: true,
  },
  // 20261209046000_accounts_claim.sql (written only by the claim emulation, lib/mock/db/claim.ts)
  account_links: {
    columns: ["user_id", "client_id", "created_at"],
    primaryKey: ["user_id"],
    unique: [["client_id"]],
    notNull: ["client_id", "created_at"],
    defaults: { created_at: now },
  },
  client_claims: {
    columns: ["client_id", "user_id", "canonical_client_id", "mode", "moved", "kept", "claimed_at"],
    primaryKey: ["client_id"],
    notNull: ["user_id", "canonical_client_id", "mode", "moved", "kept", "claimed_at"],
    defaults: { moved: emptyObject, kept: emptyObject, claimed_at: now },
    references: { canonical_client_id: { table: "account_links", column: "client_id", onDelete: "cascade" } },
  },

  // ─── Claim keys (supabase/migrations/20261211000000_visitor_claim_keys.sql) ─
  visitor_claim_keys: {
    columns: ["visitor_id", "key_hash", "created_at"],
    primaryKey: ["visitor_id"],
    notNull: ["key_hash", "created_at"],
    defaults: { created_at: now },
  },

  // ─── Public gigs feed (supabase/migrations/20261209050000_gig_feed.sql) ────
  gig_feeds: {
    columns: ["client_id", "token", "title", "created_at", "updated_at"],
    primaryKey: ["client_id"],
    unique: [["token"]],
    notNull: ["token", "title", "created_at", "updated_at"],
    defaults: { title: value(""), created_at: now, updated_at: now },
    clientScoped: true,
    touch: "updated_at",
  },
  gig_publications: {
    columns: ["gig_id", "client_id", "venue", "show_times", "flyer_url", "tracklist_url", "created_at", "updated_at"],
    primaryKey: ["gig_id"],
    notNull: ["client_id", "show_times", "created_at", "updated_at"],
    defaults: { show_times: value(true), created_at: now, updated_at: now },
    references: { gig_id: gigRef("cascade") },
    clientScoped: true,
    touch: "updated_at",
  },

  // ─── Venue memory (supabase/migrations/20261209060000_venues.sql) ─────────
  venues: {
    columns: [
      "id", "client_id", "name", "city", "room_size", "typical_crowd", "usual_start", "usual_end", "timezone",
      "residency", "profile", "seed_key", "archived_at", "created_at", "updated_at",
    ],
    primaryKey: ["id"],
    unique: [["client_id", "seed_key"]],
    notNull: ["client_id", "name", "typical_crowd", "residency", "profile", "created_at", "updated_at"],
    defaults: { id: uuid, typical_crowd: value(""), residency: value(false), profile: emptyObject, created_at: now, updated_at: now },
    clientScoped: true,
    touch: "updated_at",
  },
  mashup_ideas: {
    columns: ["id", "client_id", "gig_id", "setlist_id", "instrumental", "vocal", "key_shift", "note", "created_at"],
    primaryKey: ["id"],
    notNull: ["client_id", "instrumental", "vocal", "note", "created_at"],
    defaults: { id: uuid, note: value(""), created_at: now },
    references: { gig_id: gigRef("cascade"), setlist_id: { table: "setlists", column: "id", onDelete: "cascade" } },
    clientScoped: true,
  },
} satisfies Record<string, TableSchema>;

export type TableName = keyof typeof MOCK_TABLES;

/** Every table's rows, keyed by table name. */
export type MockTables = Record<TableName, Row[]>;

export function tableSchema(name: string): TableSchema | undefined {
  return Object.hasOwn(MOCK_TABLES, name) ? MOCK_TABLES[name as TableName] : undefined;
}

/** A full row: the given values, then column defaults, then null (an explicit `null` stays null). */
/** Now, or a millisecond after `previous` if that isn't earlier: an update always moves a `touch` column (`updated_at`) on. */
export function touchedAt(previous: unknown): string {
  const before = Date.parse(String(previous ?? ""));
  return new Date(Number.isNaN(before) ? Date.now() : Math.max(Date.now(), before + 1)).toISOString();
}

export function materializeRow(schema: TableSchema, values: Row): Row {
  const row: Row = {};
  for (const column of schema.columns) {
    row[column] = values[column] !== undefined ? values[column] : (schema.defaults?.[column]?.() ?? null);
  }
  return row;
}
