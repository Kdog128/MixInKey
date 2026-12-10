/**
 * Dig's server-side data access: the gig's research runs, pool and bench
 * rows, reactions and the visitor's taste profile (and, from Phase 4, the
 * export settings stored with it). Every query is filtered
 * by the visitor's client_id (the routes use the service key, which
 * bypasses RLS), except the two documented cross-visitor reads in `caps.ts`
 * (cap counts, brief cache).
 *
 * Errors are `DigError`s carrying a `DigErrorCode` (`copy.ts`):
 * `needs_migration` when a Dig table, column or function isn't in the
 * database yet (logged once), `not_found`, or a plain `Error` for anything
 * else. Used by `research.ts`, `pool.ts`, `caps.ts` and the Dig routes.
 *
 * Key exports: `Db`, `DigError`, `fail`, `loadGig`, `loadDigView`, `digSummaries`,
 * `latestRuns`, `getRun`, `insertRun`, `updateRun`, `claimRun`,
 * `heartbeatRun`, `poolRows`, `benchRows`, `gigReactions`, `getTaste`,
 * `saveTaste`, `patchLearned`, `LearnedPatch`, `getExportSettings`,
 * `saveExportSettings`, `RUN_COLUMNS`,
 * `TRACK_SELECT`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { DIG_ERRORS, type DigErrorCode } from "@/lib/dig/copy";
import {
  POOL_SIZE,
  toBenchTrack,
  toPoolTrack,
  toRunView,
  type DigView,
  type PoolTrack,
} from "@/lib/dig/model";
import { emptyLearned, MAX_NOTES, readAnswers, readLearned, type LearnedSignals, type QuizAnswers } from "@/lib/dig/taste";

export type Db = Pick<SupabaseClient, "from" | "rpc">;
type Row = Record<string, unknown>;
type DbError = { code?: string; message: string };

export class DigError extends Error {
  constructor(
    readonly code: DigErrorCode,
    message: string = DIG_ERRORS[code].message
  ) {
    super(message);
    this.name = "DigError";
  }
}

/** Throws the right error for a failed query. */
export function fail(error: DbError, context: string): never {
  if (isMissingSchemaError(error)) {
    warnMissingSchemaOnce("dig", error);
    throw new DigError("needs_migration");
  }
  console.error(`[dig] ${context} failed:`, error.message);
  throw new Error(`${context}: ${error.message}`);
}

export const RUN_COLUMNS =
  "id, client_id, gig_id, kind, status, stage, log, counts, input, brief_hash, notes, error_code, error, attempts, lease_owner, lease_expires_at, heartbeat_at, created_at, started_at, finished_at, candidates, cursor, searches, cached_from";

const TRACK_COLUMNS =
  "id, gig_id, position, spotify_id, isrc, title, artist, mix, album, bpm, musical_key, camelot, energy, danceability, genres, year, release_date, duration_ms, popularity, artwork_url, preview_url, preview_provider, sources, provider_data, confidence, confidence_score, reason, note, is_wildcard, created_at";

export const TRACK_SELECT = {
  pool: `${TRACK_COLUMNS}, locked`,
  bench: `${TRACK_COLUMNS}, rank_score, rank_reason, origin`,
} as const;

export async function loadGig(db: Db, clientId: string, gigId: string): Promise<Row> {
  const { data, error } = await db
    .from("gigs")
    .select("id, name, brief, brief_settings, status, pool_ordered, refilling")
    .eq("id", gigId)
    .eq("client_id", clientId)
    .maybeSingle();
  if (error) fail(error, "load gig");
  if (!data) throw new DigError("not_found", "Gig not found");
  return data as Row;
}

export async function poolRows(db: Db, clientId: string, gigId: string): Promise<Row[]> {
  const { data, error } = await db
    .from("gig_pool_tracks")
    .select(TRACK_SELECT.pool)
    .eq("gig_id", gigId)
    .eq("client_id", clientId)
    .order("position")
    .order("created_at");
  if (error) fail(error, "load pool");
  return (data ?? []) as Row[];
}

export async function benchRows(db: Db, clientId: string, gigId: string): Promise<Row[]> {
  const { data, error } = await db
    .from("gig_bench_tracks")
    .select(TRACK_SELECT.bench)
    .eq("gig_id", gigId)
    .eq("client_id", clientId)
    .order("position")
    .order("created_at");
  if (error) fail(error, "load bench");
  return (data ?? []) as Row[];
}

export interface GigReactions {
  /** spotify_id → the latest 🔥/👍 still standing in this gig. */
  standing: Map<string, "fire" | "keep">;
  /** spotify_ids skipped or iced in this gig (never re-added to it). */
  removed: Set<string>;
  /** "Artist — Title" of removed tracks, for the research prompt's "don't suggest". */
  removedNames: string[];
}

/** The gig's reactions (Dig context), latest per track. */
export async function gigReactions(db: Db, clientId: string, gigId: string): Promise<GigReactions> {
  const { data, error } = await db
    .from("track_reactions")
    .select("reaction, spotify_id, title, artist, created_at")
    .eq("client_id", clientId)
    .eq("gig_id", gigId)
    .eq("context", "dig")
    .order("created_at", { ascending: true });
  if (error) fail(error, "load reactions");
  const latest = new Map<string, Row>();
  for (const row of (data ?? []) as Row[]) if (row.spotify_id) latest.set(String(row.spotify_id), row);
  const standing = new Map<string, "fire" | "keep">();
  const removed = new Set<string>();
  const removedNames: string[] = [];
  for (const [id, row] of latest) {
    if (row.reaction === "fire" || row.reaction === "keep") standing.set(id, row.reaction);
    if (row.reaction === "skip" || row.reaction === "ice") {
      removed.add(id);
      removedNames.push(`${row.artist} — ${row.title}`);
    }
  }
  return { standing, removed, removedNames };
}

/** The latest dig/redig run and the latest refill run of a gig. */
export async function latestRuns(db: Db, clientId: string, gigId: string): Promise<{ research: Row | null; refill: Row | null }> {
  const { data, error } = await db
    .from("research_runs")
    .select(RUN_COLUMNS)
    .eq("gig_id", gigId)
    .eq("client_id", clientId)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) fail(error, "load runs");
  const rows = (data ?? []) as Row[];
  return {
    research: rows.find((row) => row.kind !== "refill") ?? null,
    refill: rows.find((row) => row.kind === "refill") ?? null,
  };
}

export async function getRun(db: Db, clientId: string, runId: string): Promise<Row> {
  const { data, error } = await db.from("research_runs").select(RUN_COLUMNS).eq("id", runId).eq("client_id", clientId).maybeSingle();
  if (error) fail(error, "load run");
  if (!data) throw new DigError("not_found", "Research run not found");
  return data as Row;
}

export async function insertRun(db: Db, values: Row): Promise<Row> {
  const { data, error } = await db.from("research_runs").insert(values).select(RUN_COLUMNS).single();
  if (error) fail(error, "create run");
  return data as Row;
}

/**
 * Creates a gig's dig or re-dig unless one is already queued or running:
 * `start_research_run` (20261209170000) checks and inserts under a per-gig
 * lock, so a double submit or two tabs start one dig, not two. Answers the
 * new run (`created: true`) or the active one. Before that migration, a plain
 * insert (the caller's own check is all there is).
 */
export async function createResearchRun(db: Db, values: Row): Promise<{ row: Row; created: boolean }> {
  const { data, error } = await db.rpc("start_research_run", { p_client_id: values.client_id, p_gig_id: values.gig_id, p_run: values });
  if (!error) {
    const answer = data as { created: boolean; run: Row };
    return { row: answer.run, created: answer.created };
  }
  if (!isMissingSchemaError(error)) fail(error, "create run");
  warnMissingSchemaOnce("dig", error);
  return { row: await insertRun(db, values), created: true };
}

/**
 * Writes `patch` to a run, only while `worker` holds its lease (pass null to
 * skip that check). Returns false when the lease was lost.
 */
export async function updateRun(db: Db, runId: string, patch: Row, worker: string | null): Promise<boolean> {
  let query = db.from("research_runs").update(patch).eq("id", runId);
  if (worker) query = query.eq("lease_owner", worker);
  const { data, error } = await query.select("id");
  if (error) fail(error, "update run");
  return (data ?? []).length > 0;
}

/** `claim_research_run` for one run: the claimed row, or null when it isn't claimable. */
export async function claimRun(db: Db, runId: string, worker: string, leaseSeconds: number): Promise<Row | null> {
  const { data, error } = await db.rpc("claim_research_run", { p_worker: worker, p_lease_seconds: leaseSeconds, p_run_id: runId });
  if (error) fail(error, "claim run");
  const rows = (Array.isArray(data) ? data : data ? [data] : []) as Row[];
  return rows[0] ?? null;
}

export async function heartbeatRun(db: Db, runId: string, worker: string, leaseSeconds: number): Promise<boolean> {
  const { data, error } = await db.rpc("heartbeat_research_run", { p_run_id: runId, p_worker: worker, p_lease_seconds: leaseSeconds });
  if (error) fail(error, "heartbeat run");
  return data === true;
}

export interface TasteProfile {
  answers: QuizAnswers;
  learned: LearnedSignals;
  quiz_completed_at: string | null;
}

export async function getTaste(db: Db, clientId: string): Promise<TasteProfile> {
  const { data, error } = await db
    .from("taste_profiles")
    .select("answers, learned, quiz_completed_at")
    .eq("client_id", clientId)
    .maybeSingle();
  if (error) fail(error, "load taste");
  const row = (data ?? {}) as Row;
  return {
    answers: readAnswers(row.answers),
    learned: data ? readLearned(row.learned) : emptyLearned(),
    quiz_completed_at: typeof row.quiz_completed_at === "string" ? row.quiz_completed_at : null,
  };
}

export async function saveTaste(db: Db, clientId: string, patch: Partial<{ answers: QuizAnswers; learned: LearnedSignals; quiz_completed_at: string | null }>): Promise<TasteProfile> {
  const { error } = await db.from("taste_profiles").upsert({ client_id: clientId, ...patch }, { onConflict: "client_id" });
  if (error) fail(error, "save taste");
  return getTaste(db, clientId);
}

/**
 * What `patchLearned` changes: top-level keys of `learned` to replace, artist
 * / style scores to set (0 removes), entries of an object-valued key to set
 * (null removes: `{ listening: { lastfm: null } }`), and a note to put first.
 */
export interface LearnedPatch {
  set?: Partial<Pick<LearnedSignals, "sets" | "listening" | "reset_at">>;
  scores?: Partial<Record<"artists" | "styles", Record<string, number>>>;
  merge?: Partial<Record<"listening", Record<string, unknown>>>;
  note?: string;
}

/** `patch`'s merge and note resolved against `learned`, as top-level keys to replace (the older functions only replace keys). */
function resolvedSet(learned: LearnedSignals, patch: LearnedPatch): Record<string, unknown> {
  const set: Record<string, unknown> = { ...patch.set };
  for (const [key, entries] of Object.entries(patch.merge ?? {})) {
    const current = { ...((learned as unknown as Record<string, Record<string, unknown>>)[key] ?? {}) };
    for (const [name, value] of Object.entries(entries ?? {})) {
      if (value === null) delete current[name];
      else current[name] = value;
    }
    set[key] = current;
  }
  if (patch.note) set.notes = [patch.note, ...learned.notes].slice(0, MAX_NOTES);
  return set;
}

/**
 * Changes only the given parts of the visitor's learned signals, against the
 * value in the database, in one update (`update_taste_learned`,
 * 20261209180000), so concurrent writers — a Reset, a review, a reaction, a
 * Spotify and a Last.fm sync — don't put back what another just changed.
 * With only 20261209100000 applied, merge and note are resolved against a
 * fresh read and sent as whole keys; before that, read, change and save.
 */
export async function patchLearned(db: Db, clientId: string, patch: LearnedPatch): Promise<void> {
  const latest = await db.rpc("update_taste_learned", {
    p_client_id: clientId,
    p_set: patch.set ?? {},
    p_scores: patch.scores ?? {},
    p_merge: patch.merge ?? {},
    p_note: patch.note ?? null,
    p_max_notes: MAX_NOTES,
  });
  if (!latest.error) return;
  if (!isMissingSchemaError(latest.error)) fail(latest.error, "save taste");
  warnMissingSchemaOnce("dig", latest.error);
  const { learned } = await getTaste(db, clientId);
  const set = resolvedSet(learned, patch);
  const { error } = await db.rpc("update_taste_learned", { p_client_id: clientId, p_set: set, p_scores: patch.scores ?? {} });
  if (!error) return;
  if (!isMissingSchemaError(error)) fail(error, "save taste");
  const next: LearnedSignals = { ...learned, ...set, artists: { ...learned.artists }, styles: { ...learned.styles } };
  for (const kind of ["artists", "styles"] as const) {
    for (const [name, score] of Object.entries(patch.scores?.[kind] ?? {})) {
      if (score === 0) delete next[kind][name];
      else next[kind][name] = score;
    }
  }
  await saveTaste(db, clientId, { learned: next });
}

/** The visitor's export settings (`taste_profiles.export_settings`, Phase 4), as stored: unread fields are the caller's to default. */
export async function getExportSettings(db: Db, clientId: string): Promise<unknown> {
  const { data, error } = await db.from("taste_profiles").select("export_settings").eq("client_id", clientId).maybeSingle();
  if (error) fail(error, "load export settings");
  return (data as Row | null)?.export_settings ?? null;
}

export async function saveExportSettings(db: Db, clientId: string, settings: Record<string, unknown>): Promise<void> {
  const { error } = await db.from("taste_profiles").upsert({ client_id: clientId, export_settings: settings }, { onConflict: "client_id" });
  if (error) fail(error, "save export settings");
}

/** Everything the gig page renders from Dig. */
export async function loadDigView(db: Db, clientId: string, gigId: string): Promise<DigView> {
  const gig = await loadGig(db, clientId, gigId);
  const [pool, bench, reactions, runs] = await Promise.all([
    poolRows(db, clientId, gigId),
    benchRows(db, clientId, gigId),
    gigReactions(db, clientId, gigId),
    latestRuns(db, clientId, gigId),
  ]);
  const poolTracks: PoolTrack[] = pool.map((row) => toPoolTrack(row, reactions.standing.get(String(row.spotify_id)) ?? null));
  const run = runs.research ? toRunView(runs.research) : null;
  const refill = runs.refill ? toRunView(runs.refill) : null;
  const refilling = gig.refilling === true || refill?.active === true;
  return {
    run,
    refill,
    pool: poolTracks,
    bench: bench.map(toBenchTrack),
    refilling,
    pool_ordered: gig.pool_ordered === true,
    counts: {
      pool: poolTracks.length,
      bench: bench.length,
      wildcards: poolTracks.filter((t) => t.is_wildcard).length,
      fire: poolTracks.filter((t) => t.reaction === "fire").length,
      locked: poolTracks.filter((t) => t.locked).length,
      target: POOL_SIZE,
    },
    poll: run?.active === true || refilling,
  };
}

export interface DigSummary {
  pool_count: number;
  /** A dig, re-dig or refill is queued or running (the gig list polls while any is). */
  researching: boolean;
  /** The artwork of the pool's first track with a cover (the gig card's blurred background), or null. */
  cover: string | null;
}

/**
 * Pool size and research state per gig, for the gig list; an empty map when
 * the Dig tables aren't there yet (the list still loads).
 */
export async function digSummaries(db: Db, clientId: string, gigIds: string[]): Promise<Map<string, DigSummary>> {
  const summaries = new Map<string, DigSummary>(gigIds.map((id) => [id, { pool_count: 0, researching: false, cover: null }]));
  if (gigIds.length === 0) return summaries;
  const [pool, runs] = await Promise.all([
    db.from("gig_pool_tracks").select("gig_id, artwork_url").eq("client_id", clientId).in("gig_id", gigIds).order("position", { ascending: true }),
    db.from("research_runs").select("gig_id").eq("client_id", clientId).in("gig_id", gigIds).in("status", ["queued", "running"]),
  ]);
  const error = pool.error ?? runs.error;
  if (error) {
    if (isMissingSchemaError(error)) {
      warnMissingSchemaOnce("dig", error);
      return new Map();
    }
    fail(error, "gig summaries");
  }
  for (const row of (pool.data ?? []) as Row[]) {
    const summary = summaries.get(String(row.gig_id))!;
    summary.pool_count++;
    if (!summary.cover && typeof row.artwork_url === "string" && row.artwork_url) summary.cover = row.artwork_url;
  }
  for (const row of (runs.data ?? []) as Row[]) summaries.get(String(row.gig_id))!.researching = true;
  return summaries;
}
