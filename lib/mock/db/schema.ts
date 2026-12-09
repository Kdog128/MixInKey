/**
 * Table definitions for the mock-mode in-memory DB (`lib/mock/db`), mirroring
 * the Supabase tables the app uses (columns from the `create table` comments in
 * `lib/tracks-cache.ts` and the favorites/history/setlists/bridge/next-track
 * routes).
 *
 * Used by `client.ts` (defaults, constraints, embeds), `store.ts` (empty
 * tables) and `seed.ts`. To add a table in a later phase, add one entry to
 * `MOCK_TABLES` (mirroring its migration) and a test in `client.test.ts`.
 *
 * Key exports: `MOCK_TABLES`, `TableName`, `TableSchema`, `Row`, `MockTables`,
 * `tableSchema`, `materializeRow`.
 */

export type Row = Record<string, unknown>;

export interface ForeignKey {
  table: string;
  column: string;
  onDelete: "cascade" | "restrict";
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
}

const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();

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
    columns: ["id", "name", "created_at", "client_id"],
    primaryKey: ["id"],
    notNull: ["name"],
    defaults: { id: uuid, created_at: now },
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
} satisfies Record<string, TableSchema>;

export type TableName = keyof typeof MOCK_TABLES;

/** Every table's rows, keyed by table name. */
export type MockTables = Record<TableName, Row[]>;

export function tableSchema(name: string): TableSchema | undefined {
  return Object.hasOwn(MOCK_TABLES, name) ? MOCK_TABLES[name as TableName] : undefined;
}

/** A full row: the given values, then column defaults, then null (an explicit `null` stays null). */
export function materializeRow(schema: TableSchema, values: Row): Row {
  const row: Row = {};
  for (const column of schema.columns) {
    row[column] = values[column] !== undefined ? values[column] : (schema.defaults?.[column]?.() ?? null);
  }
  return row;
}
