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
 * `saveTaste`, `LearnedProfile`, `readLearnedProfile`, `updateLearned`,
 * `resetLearned`, `ReactionChange`, `saveReactionAtomically`, `inTurn`,
 * `patchLearned`, `LearnedPatch`, `createResearchRun`, `getExportSettings`,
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
import { emptyLearned, readAnswers, readLearned, readOverflow, type LearnedSignals, type Learning, type QuizAnswers } from "@/lib/dig/taste";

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
  // Two lookups, not one window over both kinds: a busy bench queues many refills, and they mustn't push the dig out of view.
  const latest = async (refills: boolean) => {
    const query = db.from("research_runs").select(RUN_COLUMNS).eq("gig_id", gigId).eq("client_id", clientId);
    const { data, error } = await (refills ? query.eq("kind", "refill") : query.neq("kind", "refill")).order("created_at", { ascending: false }).limit(1);
    if (error) fail(error, "load runs");
    return ((data ?? []) as Row[])[0] ?? null;
  };
  const [research, refill] = await Promise.all([latest(false), latest(true)]);
  return { research, refill };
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

/** Tries at a learned-taste change before giving up on a visitor whose taste keeps changing underneath. */
const LEARN_ATTEMPTS = 5;

/** The learned part of a taste profile, as read for a change to it. */
export interface LearnedProfile extends Learning {
  /** When learned taste was last reset (`learned_reset_at`): reactions learned under an earlier value no longer count. */
  resetAt: string | null;
  /** `updated_at`, for a compare-and-swap; null when there's no profile yet. */
  updatedAt: string | null;
  /** Whether the profile has `learned_overflow` (the recs migration); without it, only the capped scores are kept. */
  tracked: boolean;
}

/** A `taste_profiles` row (`*`) as a `LearnedProfile`. */
export function readLearnedProfile(row: Row | null): LearnedProfile {
  return {
    learned: row ? readLearned(row.learned) : emptyLearned(),
    overflow: readOverflow(row?.learned_overflow),
    resetAt: typeof row?.learned_reset_at === "string" ? row.learned_reset_at : null,
    updatedAt: typeof row?.updated_at === "string" ? row.updated_at : null,
    tracked: row != null && "learned_overflow" in row,
  };
}

/**
 * `change` applied to the visitor's learned taste (and what the cap holds
 * back) as a compare-and-swap on `updated_at` (the trigger's column). If
 * another write lands between the read and the write (What's Next's
 * `recs_record_reaction`, a 🔥 in another tab), it reads again and re-applies
 * the change, so neither is lost.
 */
export async function updateLearned(db: Db, clientId: string, change: (profile: LearnedProfile) => Learning): Promise<LearnedSignals> {
  let tracked = true;
  for (let attempt = 0; attempt < LEARN_ATTEMPTS; attempt++) {
    const read = await db.from("taste_profiles").select("*").eq("client_id", clientId).maybeSingle();
    if (read.error) fail(read.error, "load taste");
    const row = read.data as Row | null;
    const profile = readLearnedProfile(row);
    const { learned, overflow } = change(profile);
    // No profile yet: whether it can keep the overflow shows when it's created.
    const keeps = row ? profile.tracked : tracked;
    const values = { learned, ...(keeps ? { learned_overflow: overflow } : {}) };
    const write = row
      ? await db.from("taste_profiles").update(values).eq("client_id", clientId).eq("updated_at", row.updated_at).select("client_id")
      : await db.from("taste_profiles").insert({ client_id: clientId, ...values }).select("client_id");
    if (!write.error && (write.data ?? []).length > 0) return learned;
    if (write.error && !row && keeps && isMissingSchemaError(write.error)) {
      tracked = false;
      continue;
    }
    // No row matched, or another request created the profile first: the taste moved on.
    if (write.error && write.error.code !== "23505") fail(write.error, "save taste");
  }
  throw new Error("save taste: it kept changing; try again");
}

/**
 * Clears learned taste (quiz answers stay), and with the recs migration, what
 * the cap held back too, with a new `learned_reset_at`. Each reaction notes the
 * value it was learned under, so one learned before this (even a moment before,
 * mid-request) no longer counts, and taking it back takes nothing.
 */
export async function resetLearned(db: Db, clientId: string): Promise<TasteProfile> {
  const reset = { client_id: clientId, learned: emptyLearned(), learned_overflow: { artists: {}, styles: {} }, learned_reset_at: new Date().toISOString() };
  const { error } = await db.from("taste_profiles").upsert(reset, { onConflict: "client_id" });
  if (error && !isMissingSchemaError(error)) fail(error, "save taste");
  return error ? saveTaste(db, clientId, { learned: emptyLearned() }) : getTaste(db, clientId);
}

/** The reaction change `recs_record_reaction` saves: What's Next's (context `recs`) or Dig's (`dig`, in a gig). */
export interface ReactionChange {
  context: "recs" | "dig";
  gigId: string | null;
  spotifyId: string;
  /** The reactions that stand: recs 🔥/🧊, Dig 🔥/👍. */
  kinds: readonly string[];
  /** Ids of the track's standing reactions the change was worked out from; the change replaces them. */
  standing: unknown[];
  /** The new reaction (`reaction`, `track_key`, `title`, `artist`, `track`), or null to take it back. */
  row: Row | null;
  /** The learned taste after it, or null to leave the taste alone. */
  learning: Learning | null;
  /** `updated_at` of the taste it was worked out from; null when there was no profile. */
  tasteUpdatedAt: string | null;
}

/**
 * Saves `change` in one transaction (`recs_record_reaction`): the old rows
 * out, the new one in and the learned taste, all or nothing, and only if the
 * rows and taste it was worked out from are still current. False when they
 * aren't (a double tap, another tab or server), so the caller works it out
 * again; null when the function isn't in the database yet.
 */
export async function saveReactionAtomically(db: Db, clientId: string, change: ReactionChange): Promise<boolean | null> {
  const saved = await db.rpc("recs_record_reaction", {
    p_client_id: clientId,
    p_context: change.context,
    p_gig_id: change.gigId,
    p_spotify_id: change.spotifyId,
    p_kinds: change.kinds,
    p_standing: change.standing,
    p_row: change.row,
    p_learned: change.learning?.learned ?? null,
    p_overflow: change.learning?.overflow ?? null,
    p_taste_updated_at: change.tasteUpdatedAt,
  });
  if (!saved.error) return saved.data === true;
  if (!isMissingSchemaError(saved.error)) fail(saved.error, "save reaction");
  warnMissingSchemaOnce("reactions", saved.error);
  return null;
}

/** Each database client's queues, per visitor: one client per server process (`createSupabaseServerClient`). */
const turns = new WeakMap<object, Map<string, Promise<unknown>>>();

/**
 * `work` once every earlier `work` for `clientId` on `db` has finished: a
 * visitor's reaction changes run one at a time per server (one database
 * client per process). Across servers, only `recs_record_reaction` keeps them
 * apart; this covers the step-by-step saves of a database without it.
 */
export function inTurn<T>(db: Db, clientId: string, work: () => Promise<T>): Promise<T> {
  const queues = turns.get(db) ?? new Map<string, Promise<unknown>>();
  turns.set(db, queues);
  const run = (queues.get(clientId) ?? Promise.resolve()).then(work);
  const done = run.catch(() => {});
  queues.set(clientId, done);
  void done.then(() => {
    if (queues.get(clientId) === done) queues.delete(clientId);
  });
  return run;
}

export async function saveTaste(db: Db, clientId: string, patch: Partial<{ answers: QuizAnswers; learned: LearnedSignals; quiz_completed_at: string | null }>): Promise<TasteProfile> {
  const { error } = await db.from("taste_profiles").upsert({ client_id: clientId, ...patch }, { onConflict: "client_id" });
  if (error) fail(error, "save taste");
  return getTaste(db, clientId);
}

/**
 * What `patchLearned` changes: top-level keys of `learned` to replace
 * (`{ sets }`), and entries of an object-valued key to set (null removes:
 * `{ listening: { lastfm: null } }`).
 */
export interface LearnedPatch {
  set?: Partial<Pick<LearnedSignals, "sets">>;
  merge?: Partial<Record<"listening", Record<string, unknown>>>;
}

/** `patch`'s merge resolved against `learned`, as top-level keys to replace (20261209100000's `update_taste_learned` only replaces keys). */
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
  return set;
}

/**
 * Changes only the given parts of the visitor's learned signals, against the
 * value in the database, in one update (`patch_taste_learned`,
 * 20261209180000), so concurrent writers — a Reset, a review, a reaction, a
 * Spotify and a Last.fm sync — don't put back what another just changed (the
 * update moves `updated_at`, so a reaction's compare-and-swap works its
 * change out again). With only 20261209100000 applied, the merge is
 * resolved against a fresh read and sent as a whole key; before that, read,
 * change and save.
 */
export async function patchLearned(db: Db, clientId: string, patch: LearnedPatch): Promise<void> {
  const latest = await db.rpc("patch_taste_learned", { p_client_id: clientId, p_set: patch.set ?? {}, p_merge: patch.merge ?? {} });
  if (!latest.error) return;
  if (!isMissingSchemaError(latest.error)) fail(latest.error, "save taste");
  warnMissingSchemaOnce("dig", latest.error);
  const { learned } = await getTaste(db, clientId);
  const set = resolvedSet(learned, patch);
  const { error } = await db.rpc("update_taste_learned", { p_client_id: clientId, p_set: set });
  if (!error) return;
  if (!isMissingSchemaError(error)) fail(error, "save taste");
  await saveTaste(db, clientId, { learned: { ...learned, ...set } });
}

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
