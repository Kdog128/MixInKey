/**
 * Backup and restore against the database (server, service key): every query
 * is filtered by the visitor's client_id, except the restore's id check,
 * which only asks whether the file's ids exist (to keep the restore off other
 * visitors' rows; it reads nothing else).
 *
 * `exportBackup` reads all of a visitor's rows (paged, so tables past the
 * API's row limit come out whole) into a `Backup`; a table the database
 * doesn't have yet is listed in `missing` instead of failing. `restoreBackup`
 * plans the restore (`plan.ts`), then:
 * - `replace` hands the whole plan to the `restore_backup_replace` database
 *   function (20261209090000, venues from 20261209130000), which deletes and
 *   re-inserts in one transaction: a refused row changes nothing, and gigs
 *   that come back keep their feed publication and share links (and their
 *   venue, when the file doesn't carry venues). Tables the file doesn't carry
 *   (`missing`) are left as they are. Without that migration, replace answers
 *   "needs the database update" rather than risk a half-done swap.
 * - `merge` hands the planned rows to `restore_backup_merge`
 *   (20261209140000), which adds them in one transaction: a refused row
 *   changes nothing, so a retry starts over cleanly (a merge skips the
 *   children of parents the visitor has, so a half-done merge would leave a
 *   set without its tracks for good). Before that migration, merge adds rows
 *   request by request, parents first, as it used to.
 *
 * A table the database doesn't have is found by its first read, or by a
 * probe (`probe`) when there's nothing to read (set tracks of no sets).
 *
 * Also the visitor-wide `backup` share token (`lib/share-tokens.ts`):
 * `backupToken`, `revokeBackupToken`, `resolveBackupToken`.
 *
 * Used by `app/api/backup/**`. Key exports: `exportBackup`, `restoreBackup`,
 * `RestoreResult`, `BackupError`, `backupToken`, `revokeBackupToken`,
 * `resolveBackupToken`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { BACKUP_APP, BACKUP_TABLES, BACKUP_VERSION, TABLE_SPECS, emptyBackupData, type Backup, type BackupRow, type BackupTable } from "@/lib/backup/format";
import { planRestore, uniqueKey, type ExistingRows, type RestoreMode, type TableCounts } from "@/lib/backup/plan";
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { currentShareToken, liveShareToken, resolveShareToken, revokeShareTokens, type DbFail } from "@/lib/share-tokens";

type Db = Pick<SupabaseClient, "from" | "rpc">;
type DbError = { code?: string; message: string };

/** Rows per request (PostgREST's default cap is 1000). */
const PAGE = 1000;
/** Ids per `in` filter (keeps the URL short). */
const CHUNK = 150;
const INSERT_BATCH = 500;

export class BackupError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: "needs_migration"
  ) {
    super(message);
    this.name = "BackupError";
  }
}

const NEEDS_MIGRATION = "Backup links need the database update. Downloading and restoring files still works.";
const REPLACE_NEEDS_MIGRATION = "Replacing your data with a backup needs the database update. Merging it in still works.";

const tokenFail: DbFail = (error, context) => {
  if (isMissingSchemaError(error)) {
    warnMissingSchemaOnce("backup", error);
    throw new BackupError(503, NEEDS_MIGRATION, "needs_migration");
  }
  console.error(`[backup] ${context} failed:`, error.message);
  throw new BackupError(500, `Couldn't ${context}.`);
};

function dbFail(error: DbError, context: string): never {
  console.error(`[backup] ${context} failed:`, error.message);
  throw new BackupError(500, `The database refused the ${context} (${error.message}).`);
}

class MissingTable extends Error {}

const chunks = <T>(items: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

/** Every row a query returns, page by page. */
async function readAll(table: string, query: (from: number, to: number) => PromiseLike<{ data: unknown; error: DbError | null }>): Promise<BackupRow[]> {
  const rows: BackupRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    if (error) {
      if (isMissingSchemaError(error)) {
        warnMissingSchemaOnce("backup", error);
        throw new MissingTable(table);
      }
      dbFail(error, `read of ${table}`);
    }
    const page = (data ?? []) as BackupRow[];
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

/** Throws `MissingTable` when the database doesn't have `table`; reads no rows. */
const probe = (db: Db, table: BackupTable) => readAll(table, () => db.from(table).select(TABLE_SPECS[table].columns[0]).limit(0));

/** The visitor's rows of `table` with `columns`; set tracks come through the visitor's sets. */
async function visitorRows(db: Db, clientId: string, table: BackupTable, columns: string, setlistIds: readonly string[]): Promise<BackupRow[]> {
  const order = TABLE_SPECS[table].order;
  if (table !== "setlist_tracks") {
    return readAll(table, (from, to) => db.from(table).select(columns).eq("client_id", clientId).order(order).order(TABLE_SPECS[table].id ? "id" : order).range(from, to));
  }
  if (setlistIds.length === 0) return probe(db, table);
  const rows: BackupRow[] = [];
  for (const ids of chunks(setlistIds, CHUNK)) {
    rows.push(...(await readAll(table, (from, to) => db.from(table).select(columns).in("setlist_id", ids).order("setlist_id").order(order).range(from, to))));
  }
  return rows;
}

/** A table's columns, without references into tables this database doesn't have (a gig's `venue_id` before the venues migration). */
const columnsFor = (table: BackupTable, missing: readonly BackupTable[]) =>
  TABLE_SPECS[table].columns.filter((column) => !TABLE_SPECS[table].refs.some((ref) => ref.column === column && missing.includes(ref.table))).join(", ");

/** Everything the visitor has, as a backup file. */
export async function exportBackup(db: Db, clientId: string, now = new Date()): Promise<Backup> {
  const data = emptyBackupData();
  const missing: BackupTable[] = [];
  for (const table of BACKUP_TABLES) {
    try {
      data[table] = await visitorRows(db, clientId, table, columnsFor(table, missing), data.setlists.map((row) => row.id as string));
    } catch (err) {
      if (!(err instanceof MissingTable)) throw err;
      missing.push(table);
    }
  }
  return { app: BACKUP_APP, version: BACKUP_VERSION, exported_at: now.toISOString(), ...(missing.length > 0 && { missing }), data };
}

export interface RestoreResult {
  mode: RestoreMode;
  tables: Record<BackupTable, TableCounts>;
  /** Tables this database doesn't have yet (their rows were left out). */
  missing: BackupTable[];
}

/** What the visitor already has of `table`, and which of the file's ids belong to someone else. */
async function existingRows(db: Db, clientId: string, table: BackupTable, fileRows: readonly BackupRow[], setlistIds: readonly string[]): Promise<ExistingRows> {
  const spec = TABLE_SPECS[table];
  const columns = [...new Set([...(spec.id ? ["id"] : []), ...(spec.unique ?? [])])];
  const own = new Set<string>();
  const keys = new Set<string>();
  const keyIds = new Map<string, string>();
  // Nothing to compare (set tracks have no id or unique key): still find out whether the table exists.
  if (columns.length === 0) {
    await probe(db, table);
    return { own, taken: new Set(), keys, keyIds };
  }
  for (const row of await visitorRows(db, clientId, table, columns.join(", "), setlistIds)) {
    if (spec.id) own.add(row.id as string);
    const key = spec.unique ? uniqueKey(row, spec.unique) : null;
    if (key == null) continue;
    keys.add(key);
    if (spec.id) keyIds.set(key, row.id as string);
  }
  const taken = new Set<string>();
  const unknown = spec.id ? [...new Set(fileRows.map((row) => row.id as string))].filter((id) => !own.has(id)) : [];
  for (const ids of chunks(unknown, CHUNK)) {
    const { data, error } = await db.from(table).select("id").in("id", ids);
    if (error) dbFail(error, `check of ${table}`);
    for (const row of (data ?? []) as { id: string }[]) taken.add(row.id);
  }
  return { own, taken, keys, keyIds };
}

async function readTaste(db: Db, clientId: string): Promise<BackupRow | null> {
  const { data, error } = await db.from("taste_profiles").select(TABLE_SPECS.taste_profiles.columns.join(", ")).eq("client_id", clientId).maybeSingle();
  if (error) {
    if (isMissingSchemaError(error)) throw new MissingTable("taste_profiles");
    dbFail(error, "read of taste_profiles");
  }
  return (data as BackupRow | null) ?? null;
}

/** Restores `backup` into the visitor's data (`merge` adds what's missing; `replace` swaps everything for the file). */
export async function restoreBackup(db: Db, clientId: string, backup: Backup, mode: RestoreMode): Promise<RestoreResult> {
  const missing: BackupTable[] = [];
  const existing: Partial<Record<BackupTable, ExistingRows>> = {};
  let taste: BackupRow | null = null;
  let setlistIds: string[] = [];

  for (const table of BACKUP_TABLES) {
    try {
      if (table === "taste_profiles") taste = await readTaste(db, clientId);
      else existing[table] = await existingRows(db, clientId, table, backup.data[table], setlistIds);
      if (table === "setlists") setlistIds = [...existing.setlists!.own];
    } catch (err) {
      if (!(err instanceof MissingTable)) throw err;
      missing.push(table);
    }
  }

  // Not restored: tables this database doesn't have, and tables the file doesn't carry (a replace keeps the visitor's).
  const skipped = BACKUP_TABLES.filter((table) => missing.includes(table) || backup.missing?.includes(table));
  const plan = planRestore({ backup, clientId, mode, existing, taste, skipTables: skipped });
  const present = BACKUP_TABLES.filter((table) => !skipped.includes(table));
  const tables = Object.fromEntries(present.map((table) => [table, table === "taste_profiles" ? (plan.taste ? [plan.taste] : []) : plan.inserts[table]]));
  if (mode === "replace") {
    // One transaction in the database (20261209090000_backup_restore_replace.sql):
    // a refused row leaves the visitor's data as it was, and gigs that come back
    // keep their feed publication, share links and venue.
    const { error } = await db.rpc("restore_backup_replace", { p_client_id: clientId, p_tables: tables });
    if (error) {
      // Before 20261209130000 the function refuses `venues`: the same missing update.
      if (isMissingSchemaError(error) || /venues is not a backed-up table/.test(error.message)) {
        warnMissingSchemaOnce("backup", error);
        throw new BackupError(503, REPLACE_NEEDS_MIGRATION, "needs_migration");
      }
      console.error("[backup] replace restore failed:", error.message);
      throw new BackupError(500, `The database refused the restore, so nothing was changed (${error.message}).`);
    }
    return { mode, tables: plan.counts, missing };
  }

  // One transaction (20261209140000_backup_restore_merge.sql): all of it or none, so a retry can finish the job.
  const merged = await db.rpc("restore_backup_merge", { p_client_id: clientId, p_tables: tables });
  if (!merged.error) return { mode, tables: plan.counts, missing };
  if (!isMissingSchemaError(merged.error)) {
    console.error("[backup] merge restore failed:", merged.error.message);
    throw new BackupError(500, `The database refused the restore, so nothing was changed (${merged.error.message}).`);
  }
  // Before that migration: request by request, parents first.
  warnMissingSchemaOnce("backup", merged.error);
  for (const table of present) {
    if (table === "taste_profiles") {
      if (!plan.taste) continue;
      const { error } = await db.from(table).upsert({ ...plan.taste, client_id: clientId }, { onConflict: "client_id" });
      if (error) dbFail(error, `restore of ${table}`);
      continue;
    }
    for (const rows of chunks(plan.inserts[table], INSERT_BATCH)) {
      // A column a row leaves out takes its default, not null (rows may differ in which columns they carry).
      const { error } = await db.from(table).insert(rows, { defaultToNull: false });
      if (error) dbFail(error, `restore of ${table}`);
    }
  }
  return { mode, tables: plan.counts, missing };
}

// ─── The backup link (a visitor-wide `backup` share token) ─────────────────

export const currentBackupToken = (db: Db, clientId: string) => currentShareToken(db, clientId, "visitor", "backup", tokenFail);

export const backupToken = (db: Db, clientId: string, rotate: boolean) => liveShareToken(db, clientId, "visitor", "backup", tokenFail, { rotate });

export const revokeBackupToken = (db: Db, clientId: string) => revokeShareTokens(db, clientId, "visitor", "backup", tokenFail);

/** The visitor a live backup token belongs to, or null (unknown, revoked, rotated or another scope). */
export async function resolveBackupToken(db: Db, token: string): Promise<string | null> {
  return (await resolveShareToken(db, token, ["backup"], tokenFail))?.client_id ?? null;
}
