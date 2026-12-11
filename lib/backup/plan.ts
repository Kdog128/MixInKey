/**
 * Restore planning: which rows of a backup to write for one visitor, with
 * which ids, in which order. Pure apart from hashing (server).
 *
 * Ids: a row keeps its id when it's already the visitor's or nobody's; an id
 * that belongs to another visitor becomes `derivedId(visitor, id)` (a uuid
 * hashed from both), so the restore never touches someone else's row and a
 * second restore of the same file lands on the same ids. References follow
 * their parent's new id; one that points at a row the visitor doesn't own
 * and the file doesn't hold is cleared (or the row dropped when it can't
 * exist without it, like a pool track without its gig).
 *
 * Modes:
 * - `merge` adds what's missing and keeps what you have: rows whose id the
 *   visitor already has are skipped, and so are a skipped gig's pool and
 *   bench, a skipped set's tracks and a skipped session's events (they come
 *   with their parent or not at all), favorites you already hearted, and
 *   seeded residencies you already have (the file's gigs at one point at
 *   yours).
 *   The taste profile is merged field by field (`mergeTaste`).
 * - `replace` writes every row (the store deletes the visitor's rows first).
 * Learning: a 🔥/🧊 row notes the reset generation it was learned under
 * (`track.taste_reset_at`, compared with the profile's `learned_reset_at`),
 * so scores and the reactions that still count stay in step. A replace
 * writes the file's profile and every row as they were, and so does a merge
 * that takes the file's learning (yours is empty) into an account with no
 * reactions. With reactions of yours there, it gives the learning a fresh
 * generation instead: the file's rows that counted there are written under
 * it, so none of your older rows suddenly count, and what the counted rows
 * you already have (skipped) taught is taken back out of the scores. Every other 🔥/🧊 row
 * it writes counts for no profile (`UNLEARNED`), so taking one back takes
 * nothing from scores it never added to.
 * A reference into a table the database can't take yet is left out of the
 * row (a gig's `venue_id` before the venues migration).
 * Both are idempotent: restoring the same file again changes nothing.
 *
 * Used by `lib/backup/store.ts`. Key exports: `planRestore`, `RestorePlan`,
 * `ExistingRows`, `RestoreMode`, `derivedId`, `mergeTaste`, `UNLEARNED`.
 */
import { createHash } from "node:crypto";
import { BACKUP_TABLES, TABLE_SPECS, type Backup, type BackupRow, type BackupTable } from "@/lib/backup/format";
import { forgotten, learnedUnder, readLearned, readOverflow, takeBack } from "@/lib/dig/taste";

export type RestoreMode = "merge" | "replace";

export interface ExistingRows {
  /** Ids the restoring visitor already has. */
  own: Set<string>;
  /** Ids of the file's rows that belong to someone else. */
  taken: Set<string>;
  /** The visitor's `unique` keys (`uniqueKey`), for merges. */
  keys: Set<string>;
  /** The visitor's row id per `unique` key (tables with ids), so references to a skipped duplicate land on theirs. */
  keyIds?: Map<string, string>;
}

export interface TableCounts {
  added: number;
  skipped: number;
}

export interface RestorePlan {
  /** Rows to insert, per table, in `BACKUP_TABLES` order, with the visitor's client_id. */
  inserts: Record<BackupTable, BackupRow[]>;
  /** The taste profile to upsert (without client_id), or null to leave it. */
  taste: BackupRow | null;
  counts: Record<BackupTable, TableCounts>;
}

/** A uuid (version 8, RFC 9562) hashed from the visitor and the old id. */
export function derivedId(clientId: string, id: string): string {
  const h = createHash("sha256").update(`mixinkey-backup\u0000${clientId}\u0000${id}`).digest("hex");
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** The row's `unique` columns as one string, or null when one is null (like Postgres, nulls never collide). */
export const uniqueKey = (row: BackupRow, columns: readonly string[]): string | null =>
  columns.some((column) => row[column] == null) ? null : JSON.stringify(columns.map((column) => row[column]));

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** True when no learned signal holds anything (every key, so listening and any later signal count too). */
function isEmptyLearned(value: unknown): boolean {
  if (!isRecord(value)) return true;
  const filled = (v: unknown) => (Array.isArray(v) ? v.length > 0 : isRecord(v) ? Object.keys(v).length > 0 : v != null);
  return !Object.values(value).some(filled);
}

/** Whether a merge takes the file's learned signals: only into an empty profile (none, or nothing learned), and only when there are some. */
const takesLearning = (existing: BackupRow | null, incoming: BackupRow) => isEmptyLearned(existing?.learned) && !isEmptyLearned(incoming.learned);

/**
 * A reset generation no profile has (`resetLearned` stamps the moment of the
 * reset): a reaction learned under it counts toward no profile's scores
 * (`forgotten`), so taking it back takes nothing.
 */
export const UNLEARNED = new Date(0).toISOString();
const LEARNING_REACTIONS = new Set(["fire", "ice"]);

/**
 * The visitor's taste profile after merging in a backup's: their own quiz
 * answers and export settings win key by key, learned signals come from the
 * backup only when theirs are empty (with what the ±5 cap holds back and the
 * reset they were learned under; `planRestore` moves them to a fresh
 * generation), and the earlier quiz date stays.
 */
export function mergeTaste(existing: BackupRow | null, incoming: BackupRow): BackupRow {
  if (!existing) return incoming;
  const object = (v: unknown) => (isRecord(v) ? v : {});
  return {
    ...existing,
    answers: { ...object(incoming.answers), ...object(existing.answers) },
    ...(takesLearning(existing, incoming) && {
        learned: incoming.learned,
        learned_overflow: incoming.learned_overflow ?? { artists: {}, styles: {} },
        learned_reset_at: incoming.learned_reset_at ?? null,
      }),
    export_settings: { ...object(incoming.export_settings), ...object(existing.export_settings) },
    quiz_completed_at: existing.quiz_completed_at ?? incoming.quiz_completed_at ?? null,
  };
}

const TASTE_FIELDS = ["answers", "learned", "learned_overflow", "learned_reset_at", "export_settings", "quiz_completed_at"] as const;
const sameTaste = (a: BackupRow, b: BackupRow) => TASTE_FIELDS.every((field) => JSON.stringify(a[field] ?? null) === JSON.stringify(b[field] ?? null));

export function planRestore({
  backup,
  clientId,
  mode,
  existing,
  taste,
  skipTables = [],
  now = new Date(),
}: {
  backup: Backup;
  clientId: string;
  mode: RestoreMode;
  existing: Partial<Record<BackupTable, ExistingRows>>;
  /** The visitor's current taste profile (merge). */
  taste: BackupRow | null;
  /** Tables the database can't take yet. */
  skipTables?: readonly BackupTable[];
  /** A merge that takes the file's learning into an account with reactions starts its reset generation at this moment. */
  now?: Date;
}): RestorePlan {
  const inserts = {} as Record<BackupTable, BackupRow[]>;
  const counts = {} as Record<BackupTable, TableCounts>;
  /** Old id → new id, per table, for every row of the file. */
  const ids = new Map<BackupTable, Map<string, string>>();
  /** New ids written by this restore, per table. */
  const written = new Map<BackupTable, Set<string>>();
  const none: ExistingRows = { own: new Set(), taken: new Set(), keys: new Set() };
  let tasteRow: BackupRow | null = null;
  const fileTaste = skipTables.includes("taste_profiles") ? undefined : backup.data.taste_profiles[0];
  // The file's 🔥/🧊 count toward the visitor's scores only if the learning they went into comes with them:
  // the ones that counted in the file, under the file's reset (a replace) or a fresh one (a merge).
  const learningComes = fileTaste != null && takesLearning(mode === "replace" ? null : taste, fileTaste);
  const fileResetAt = typeof fileTaste?.learned_reset_at === "string" ? fileTaste.learned_reset_at : null;
  // The visitor's own rows could carry the file's generation (two profiles' "never reset" look alike): then a fresh one.
  const theirs = mode === "merge" && (existing.track_reactions?.own.size ?? 0) > 0;
  const generation = theirs ? now.toISOString() : fileResetAt;
  const counted = (row: BackupRow) => learningComes && !forgotten(learnedUnder(row), fileResetAt);
  /** Counted 🔥/🧊 of the file this restore doesn't write (a merge: the visitor already has them). */
  const kept: BackupRow[] = [];

  for (const table of BACKUP_TABLES) {
    const spec = TABLE_SPECS[table];
    const rows = skipTables.includes(table) ? [] : backup.data[table];
    const seen = existing[table] ?? none;
    const map = new Map<string, string>();
    const added = new Set<string>();
    const keys = new Set(mode === "merge" ? seen.keys : []);
    const keyIds = new Map(mode === "merge" ? seen.keyIds : []);
    ids.set(table, map);
    written.set(table, added);
    inserts[table] = [];
    counts[table] = { added: 0, skipped: 0 };

    if (table === "taste_profiles") {
      const incoming = rows[0];
      if (!incoming) continue;
      let next = mode === "merge" ? mergeTaste(taste, incoming) : incoming;
      if (mode === "merge" && learningComes) {
        // The rows it counted that stay as the visitor's don't count under the new generation: their part comes out of the scores.
        const learning = kept.length > 0 ? takeBack({ learned: readLearned(next.learned), overflow: readOverflow(next.learned_overflow) }, kept) : null;
        next = { ...next, ...(learning && { learned: learning.learned, learned_overflow: learning.overflow }), learned_reset_at: generation };
      }
      if (mode === "merge" && taste && sameTaste(taste, next)) counts[table].skipped = 1;
      else {
        // An explicit null stays (a merge's `learned_reset_at: null` replaces the visitor's reset); a column left out takes its default.
        tasteRow = Object.fromEntries(spec.columns.filter((column) => next[column] !== undefined).map((column) => [column, next[column]]));
        counts[table].added = 1;
      }
      continue;
    }

    for (const row of rows) {
      if (spec.id) {
        const id = row.id as string;
        const derived = derivedId(clientId, id);
        // The visitor's copy from an earlier restore wins, even once the original id is free again (its owner deleted it).
        map.set(id, seen.own.has(id) ? id : seen.own.has(derived) || seen.taken.has(id) ? derived : id);
      }
    }

    for (const row of rows) {
      const next: BackupRow = { ...row };
      const learning = table === "track_reactions" && LEARNING_REACTIONS.has(String(row.reaction));
      if (learning && (!counted(row) || generation !== fileResetAt)) {
        next.track = { ...(isRecord(row.track) ? row.track : {}), taste_reset_at: counted(row) ? generation : UNLEARNED };
      }
      let dropped = false;
      for (const ref of spec.refs) {
        if (skipTables.includes(ref.table)) {
          // The parent's table isn't restored: the row can't come, or comes without the column.
          if (ref.required) dropped = true;
          delete next[ref.column];
          continue;
        }
        const value = row[ref.column];
        if (typeof value !== "string") {
          if (ref.required) dropped = true;
          continue;
        }
        // A parent this restore writes, or (merge) one the visitor already has; a replace deletes theirs first.
        const mapped = ids.get(ref.table)?.get(value) ?? value;
        const kept = mode === "merge" && (existing[ref.table] ?? none).own.has(mapped);
        const target = written.get(ref.table)!.has(mapped) || kept ? mapped : null;
        if (target == null && ref.required) dropped = true;
        next[ref.column] = target;
      }
      if (table === "guest_requests" && next.session_id == null && next.gig_id == null) dropped = true;

      const id = spec.id ? ids.get(table)!.get(row.id as string)! : null;
      if (id) next.id = id;
      const owner = spec.refs.find((ref) => ref.column === spec.owner);
      const ownerWritten = !owner || written.get(owner.table)!.has(next[owner.column] as string);
      const key = spec.unique ? uniqueKey(next, spec.unique) : null;
      const skip =
        dropped ||
        (id != null && added.has(id)) ||
        (key != null && keys.has(key)) ||
        (mode === "merge" && ((id != null && seen.own.has(id)) || !ownerWritten));

      if (skip) {
        if (learning && counted(row)) kept.push(row);
        // A duplicate of a row that stays (the visitor's, or the file's first): references follow it there.
        const survivor = key != null && !dropped ? keyIds.get(key) : undefined;
        if (spec.id && survivor) ids.get(table)!.set(row.id as string, survivor);
        counts[table].skipped += 1;
        continue;
      }
      if (id) added.add(id);
      if (key) {
        keys.add(key);
        if (id) keyIds.set(key, id);
      }
      // Set tracks have no client_id of their own (they hang off their set).
      inserts[table].push(table === "setlist_tracks" ? next : { ...next, client_id: clientId });
      counts[table].added += 1;
    }
  }

  return { inserts, taste: tasteRow, counts };
}
