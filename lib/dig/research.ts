/**
 * Durable research runs: start a dig, re-dig or bench refill, and advance it
 * one bounded step at a time. Server only.
 *
 * A run is a `research_runs` row. Each step claims it with
 * `claim_research_run` (a 90 s lease, heartbeats during web searches), does
 * at most ~40 s of work, saves everything it learned on the row (stage, log,
 * counts, candidates, cursor) and writes pool/bench rows as each track
 * verifies, then releases the lease. Whoever calls next — the step's own
 * self-fetch, or the gig page's polling noticing an expired lease — resumes
 * from the cursor. A worker that loses its lease (expired, claimed by
 * another) stops at its next write.
 *
 * Dig / re-dig: (1) three Perplexity searches in parallel (or the brief
 * cache's candidates), dedupe, wanted tracks first, ordered by Dig's
 * preferences; (2) verify candidates in chunks of 8 (`verify.ts`): the pool
 * fills to 50 (at most 5 wildcards), the overflow goes to the bench (up to
 * 15); stop early when both are full; (3) rank the bench, finish. A re-dig
 * keeps locked and 🔥 tracks and replaces the rest when its search is done.
 * Zero verified → failed, `nothing_verified`.
 *
 * Refill: the recommendation engine (`lib/recs-client.ts`) seeded by the
 * gig's 🔥/locked tracks, Dig's filters (no 🧊 artists, nothing already in
 * the gig) and ranking; then unverified leftovers from the last dig; then,
 * only if still short, one small Perplexity search (counts against the
 * caps). Tops the pool back up to 50 from the bench. Nothing found →
 * `bench_stuck`.
 *
 * Mock mode paces pool inserts (`MOCK_LATENCY`-aware) so a mock dig streams
 * into the pool over about 20 s.
 *
 * Key exports: `startResearch`, `queueRefill`, `stepRun`, `isStalled`,
 * `LEASE_SECONDS`, `STEP_BUDGET_MS`, `MOCK_POOL_FILL_MS`.
 */
import { BENCH_MIN, BENCH_TARGET, MAX_POOL_WILDCARDS, POOL_SIZE, toRunView, trackLine, type ResearchRunView, type RunCounts, type RunLogLine } from "@/lib/dig/model";
import { readBriefSettings, type BriefSettings } from "@/lib/dig/brief";
import { briefHash, checkCaps, findCachedRun } from "@/lib/dig/caps";
import { candidateKey, CANDIDATES_JSON_SCHEMA, dedupeCandidates, parseCandidates, type Candidate } from "@/lib/dig/candidates";
import { DIG_ERRORS, type DigErrorCode } from "@/lib/dig/copy";
import { hasPerplexityKey, PerplexityError, searchPerplexity } from "@/lib/dig/perplexity";
import { buildRefillSearch, buildSearches, type ResearchSearch } from "@/lib/dig/prompts";
import { orderCandidates, rankContext, scoreTrack, type RankContext } from "@/lib/dig/rank";
import { rankBench, topUpPool } from "@/lib/dig/bench";
import {
  benchRows,
  claimRun,
  DigError,
  getRun,
  getTaste,
  gigReactions,
  heartbeatRun,
  insertRun,
  latestRuns,
  loadGig,
  poolRows,
  updateRun,
  type Db,
} from "@/lib/dig/store";
import { readAnswers, readLearned, splitArtistNames, tasteFingerprint, tasteFragments, type LearnedSignals, type QuizAnswers } from "@/lib/dig/taste";
import { recommendationRow, verifyCandidates, VERIFY_CHUNK, type VerifyOutcome } from "@/lib/dig/verify";
import { isMockMode, mockLatencyFactor } from "@/lib/mock/env";
import { getRecommendations } from "@/lib/recs-client";
import { foldText } from "@/lib/dig/text";

export const LEASE_SECONDS = 90;
export const STEP_BUDGET_MS = 40_000;
/** A mock dig fills the pool over about this long at MOCK_LATENCY=1. */
export const MOCK_POOL_FILL_MS = 20_000;
const HEARTBEAT_MS = 20_000;
const MAX_LOG = 400;
const BENCH_MAX = 30;
/** A run whose worker keeps dying is failed after this many claims. */
const MAX_ATTEMPTS = 6;

type Row = Record<string, unknown>;

interface RunInput {
  brief: string;
  settings: BriefSettings;
  taste: string[];
  answers: QuizAnswers;
  learned: LearnedSignals;
  /** "Artist — Title" not to suggest. */
  avoid: string[];
  /** Candidate keys and Spotify ids never to add (kept tracks, iced/skipped in this gig). */
  avoid_keys: string[];
  avoid_ids: string[];
  /** Re-dig: pool rows to keep (locked or 🔥). */
  keep_ids?: string[];
  cleared?: boolean;
  /** Refill: tracks to find more like, and why it was queued. */
  seeds?: string[];
  reason?: string;
  gathered?: boolean;
}

const now = () => new Date().toISOString();
const line = (level: RunLogLine["level"], message: string): RunLogLine => ({ at: now(), level, message });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class LeaseLost extends Error {}

// ─── Starting runs ───────────────────────────────────────────────────────────

async function activeRun(db: Db, clientId: string, gigId: string): Promise<Row | null> {
  const { research, refill } = await latestRuns(db, clientId, gigId);
  return [research, refill].find((row) => row && (row.status === "queued" || row.status === "running")) ?? null;
}

export interface StartResult {
  run: ResearchRunView;
  /** False when a run was already active and is returned instead. */
  created: boolean;
  /** Reused an identical brief's research (no Perplexity calls). */
  cached: boolean;
}

/**
 * Starts research for a gig: a dig when the pool is empty, else a re-dig
 * that keeps locked and 🔥 tracks. Returns the active run instead when one
 * is already going. Throws `DigError` (`no_brief`, `no_key`, `cap_visitor`,
 * `cap_global`, `not_found`, `needs_migration`).
 */
export async function startResearch(db: Db, clientId: string, gigId: string, at = Date.now()): Promise<StartResult> {
  const gig = await loadGig(db, clientId, gigId);
  const active = await activeRun(db, clientId, gigId);
  if (active && active.kind !== "refill") return { run: toRunView(active), created: false, cached: false };

  const settings = readBriefSettings(gig.brief_settings);
  const brief = String(gig.brief ?? "").trim();
  if (brief.length < 5 && !settings.wanted?.length) throw new DigError("no_brief");

  const [taste, pool, reactions] = await Promise.all([
    getTaste(db, clientId),
    poolRows(db, clientId, gigId),
    gigReactions(db, clientId, gigId),
  ]);
  const kind = pool.length > 0 ? "redig" : "dig";
  const kept = pool.filter((row) => row.locked === true || reactions.standing.get(String(row.spotify_id)) === "fire");
  const keptNames = kept.map((row) => trackLine(row as { artist: string; title: string }));
  const input: RunInput = {
    brief,
    settings,
    taste: tasteFragments(taste.answers, taste.learned),
    answers: taste.answers,
    learned: taste.learned,
    avoid: [...keptNames, ...reactions.removedNames],
    avoid_keys: kept.map((row) => candidateKey({ artist: String(row.artist), title: String(row.title), mix: (row.mix as string | null) ?? null })),
    avoid_ids: [...kept.map((row) => String(row.spotify_id)), ...reactions.removed],
    ...(kind === "redig" && { keep_ids: kept.map((row) => String(row.id)) }),
  };
  const hash = briefHash(brief, settings, tasteFingerprint(taste.answers, taste.learned));
  const base = { client_id: clientId, gig_id: gigId, kind, status: "queued", input, brief_hash: hash };

  if (kind === "dig") {
    const cached = await findCachedRun(db, hash, at);
    if (cached) {
      const candidates = (cached.candidates as Candidate[]).filter((c) => !input.avoid_keys.includes(candidateKey(c)));
      const row = await insertRun(db, {
        ...base,
        candidates,
        cached_from: cached.id,
        notes: cached.notes ?? null,
        stage: "Reusing research from an identical brief",
        counts: { candidates: candidates.length },
        log: [line("info", `Same brief, settings and taste as a dig from ${String(cached.created_at).slice(0, 16).replace("T", " ")} UTC: reusing its ${candidates.length} candidates. No web searches spent.`)],
      });
      if (active) await cancelRun(db, active);
      return { run: toRunView(row), created: true, cached: true };
    }
  }

  if (!hasPerplexityKey()) throw new DigError("no_key");
  const cap = await checkCaps(db, clientId, at);
  if (cap) throw new DigError(cap);

  const row = await insertRun(db, {
    ...base,
    stage: "Queued",
    log: [line("info", kind === "redig" ? `Re-dig queued. Keeping ${kept.length} locked/🔥 track${kept.length === 1 ? "" : "s"}.` : "Research queued.")],
  });
  // A refill in flight would race the new research for the bench; the dig fills it anyway.
  if (active) await cancelRun(db, active);
  return { run: toRunView(row), created: true, cached: false };
}

/** Stops a run (its worker loses the lease at its next write); a cancelled refill clears the gig's refilling flag. */
async function cancelRun(db: Db, run: Row): Promise<void> {
  await updateRun(db, String(run.id), { status: "cancelled", finished_at: now(), lease_owner: null, lease_expires_at: null, stage: "Superseded by new research" }, null);
  if (run.kind === "refill") await db.from("gigs").update({ refilling: false }).eq("id", String(run.gig_id)).eq("client_id", String(run.client_id));
}

/**
 * Queues a bench refill seeded by `seeds` (pool Spotify ids; 🔥/locked
 * tracks are added by the worker). No-op (null) while any run is active.
 */
export async function queueRefill(db: Db, clientId: string, gigId: string, seeds: string[], reason: string): Promise<ResearchRunView | null> {
  if (await activeRun(db, clientId, gigId)) return null;
  const row = await insertRun(db, {
    client_id: clientId,
    gig_id: gigId,
    kind: "refill",
    status: "queued",
    stage: "Queued",
    input: { seeds, reason },
    log: [line("info", `Bench refill queued: ${reason}.`)],
  });
  const { error } = await db.from("gigs").update({ refilling: true }).eq("id", gigId).eq("client_id", clientId);
  if (error) console.warn("[dig] Couldn't mark the gig refilling:", error.message);
  return toRunView(row);
}

/** Queued, or running with an expired lease: nobody is working on it. */
export function isStalled(run: { status: string; lease_expires_at?: unknown } | ResearchRunView | Row, at = Date.now()): boolean {
  const row = run as Row;
  if (row.status === "queued") return true;
  if (row.status !== "running") return false;
  const expires = Date.parse(String(row.lease_expires_at ?? ""));
  return !Number.isFinite(expires) || expires < at;
}

// ─── Steps ───────────────────────────────────────────────────────────────────

interface GigState {
  poolIds: Set<string>;
  benchIds: Set<string>;
  poolCount: number;
  benchCount: number;
  wildcards: number;
  nextPosition: number;
  removed: Set<string>;
}

class Job {
  readonly id: string;
  readonly clientId: string;
  readonly gigId: string;
  readonly kind: string;
  readonly input: RunInput;
  log: RunLogLine[];
  counts: RunCounts;
  candidates: Candidate[];
  cursor: number;
  stage: string;
  searches: number;
  private lastPoolInsert = 0;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    readonly db: Db,
    readonly row: Row,
    readonly worker: string
  ) {
    this.id = String(row.id);
    this.clientId = String(row.client_id);
    this.gigId = String(row.gig_id);
    this.kind = String(row.kind);
    this.input = (row.input ?? {}) as RunInput;
    this.log = Array.isArray(row.log) ? (row.log as RunLogLine[]) : [];
    this.counts = { candidates: 0, verified: 0, rejected: 0, pool: 0, bench: 0, wildcards: 0, ...(row.counts as object) };
    this.candidates = Array.isArray(row.candidates) ? (row.candidates as Candidate[]) : [];
    this.cursor = Number(row.cursor ?? 0);
    this.stage = String(row.stage ?? "");
    this.searches = Number(row.searches ?? 0);
  }

  note(level: RunLogLine["level"], message: string) {
    this.log = [...this.log, line(level, message)].slice(-MAX_LOG);
  }

  async save(extra: Row = {}) {
    const ok = await updateRun(
      this.db,
      this.id,
      { stage: this.stage, log: this.log, counts: this.counts, cursor: this.cursor, searches: this.searches, ...extra },
      this.worker
    );
    if (!ok) throw new LeaseLost();
  }

  /** Runs `task` after every earlier one (writes from concurrent verifications stay ordered). */
  serial<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Mock mode: space pool inserts so the pool fills over ~MOCK_POOL_FILL_MS. */
  async pace() {
    if (!isMockMode()) return;
    const gap = (MOCK_POOL_FILL_MS / POOL_SIZE) * mockLatencyFactor();
    const wait = this.lastPoolInsert + gap - Date.now();
    if (wait > 0) await sleep(wait);
    this.lastPoolInsert = Date.now();
  }

  /** Lets the next step claim the run straight away. */
  async release() {
    await updateRun(this.db, this.id, { lease_expires_at: new Date(Date.now() - 1000).toISOString() }, this.worker);
  }

  async finish(status: "succeeded" | "failed", extra: Row = {}) {
    const ok = await updateRun(
      this.db,
      this.id,
      {
        status,
        stage: this.stage,
        log: this.log,
        counts: this.counts,
        cursor: this.cursor,
        searches: this.searches,
        finished_at: now(),
        lease_owner: null,
        lease_expires_at: null,
        ...extra,
      },
      this.worker
    );
    if (!ok) throw new LeaseLost();
  }

  async fail(code: DigErrorCode, message: string = DIG_ERRORS[code].message) {
    this.stage = this.kind === "refill" ? "Bench couldn't refill" : code === "nothing_verified" ? "Nothing verified" : "Research failed";
    this.note("error", message);
    await this.finish("failed", { error_code: code, error: message });
  }

  rankContext(): RankContext {
    return rankContext(readAnswers(this.input.answers), readLearned(this.input.learned), readBriefSettings(this.input.settings));
  }
}

async function gigState(job: Job): Promise<GigState> {
  const [pool, bench, reactions] = await Promise.all([
    poolRows(job.db, job.clientId, job.gigId),
    benchRows(job.db, job.clientId, job.gigId),
    gigReactions(job.db, job.clientId, job.gigId),
  ]);
  return {
    poolIds: new Set(pool.map((r) => String(r.spotify_id))),
    benchIds: new Set(bench.map((r) => String(r.spotify_id))),
    poolCount: pool.length,
    benchCount: bench.length,
    wildcards: pool.filter((r) => r.is_wildcard === true).length,
    nextPosition: pool.reduce((max, r) => Math.max(max, Number(r.position ?? 0) + 1), 0),
    removed: new Set([...reactions.removed, ...(job.input.avoid_ids ?? [])]),
  };
}

/** Writes one verification result: pool (until 50), else bench (until full), else nothing. */
async function persistOutcome(job: Job, state: GigState, outcome: VerifyOutcome, ctx: RankContext, benchLimit: number): Promise<void> {
  if (!outcome.ok) {
    job.counts.rejected++;
    job.note("warn", outcome.log);
    await job.save();
    return;
  }
  const row = outcome.row;
  const id = String(row.spotify_id);
  const name = trackLine(row);
  if (state.poolIds.has(id) || state.benchIds.has(id) || state.removed.has(id)) {
    job.note("info", `= ${name}: already in this gig, skipped`);
    await job.save();
    return;
  }
  const toPool = state.poolCount < POOL_SIZE && (!row.is_wildcard || state.wildcards < MAX_POOL_WILDCARDS);
  if (!toPool && state.benchCount >= benchLimit) return;

  const base = { client_id: job.clientId, gig_id: job.gigId, ...row };
  if (toPool) {
    await job.pace();
    const { error } = await job.db.from("gig_pool_tracks").insert({ ...base, position: state.nextPosition });
    if (error && error.code !== "23505") throw new Error(`pool insert: ${error.message}`);
    if (!error) {
      state.poolIds.add(id);
      state.poolCount++;
      state.nextPosition++;
      if (row.is_wildcard) state.wildcards++;
    }
  } else {
    const { score, reason } = scoreTrack(row, ctx);
    const { error } = await job.db.from("gig_bench_tracks").insert({
      ...base,
      position: state.benchCount,
      rank_score: score,
      rank_reason: reason,
      origin: job.kind === "refill" ? "refill" : "research",
    });
    if (error && error.code !== "23505") throw new Error(`bench insert: ${error.message}`);
    if (!error) {
      state.benchIds.add(id);
      state.benchCount++;
    }
  }
  job.counts.verified++;
  job.counts.pool = state.poolCount;
  job.counts.bench = state.benchCount;
  job.counts.wildcards = state.wildcards;
  job.note("info", `${outcome.log}${toPool ? "" : " → bench"}`);
  job.stage = `Checking BPM and key · ${state.poolCount}/${POOL_SIZE} in the pool, ${state.benchCount} on the bench`;
  await job.save();
}

/** Verifies candidates from the cursor until done, full, or out of time. Returns true when finished. */
async function verifyFromCursor(job: Job, deadline: number, benchLimit: number): Promise<boolean> {
  const state = await gigState(job);
  const ctx = job.rankContext();
  const full = () => state.poolCount >= POOL_SIZE && state.benchCount >= benchLimit;
  while (job.cursor < job.candidates.length && !full()) {
    if (Date.now() >= deadline) return false;
    const chunk = job.candidates.slice(job.cursor, job.cursor + VERIFY_CHUNK);
    await verifyCandidates(chunk, (outcome) => job.serial(() => persistOutcome(job, state, outcome, ctx, benchLimit)));
    job.cursor += chunk.length;
    await job.save();
  }
  return true;
}

/** Runs searches with heartbeats; returns each search's candidates (or its error). */
async function runSearches(job: Job, searches: ResearchSearch[]): Promise<{ search: ResearchSearch; candidates?: Candidate[]; notes?: string | null; error?: PerplexityError }[]> {
  job.searches += searches.length;
  await job.save();
  const controller = new AbortController();
  const beat = setInterval(() => {
    heartbeatRun(job.db, job.id, job.worker, LEASE_SECONDS).then(
      (held) => held || controller.abort(new LeaseLost()),
      () => undefined
    );
  }, HEARTBEAT_MS);
  try {
    const settled = await Promise.allSettled(
      searches.map((search) =>
        searchPerplexity({ system: search.system, user: search.user, schema: CANDIDATES_JSON_SCHEMA, schemaName: "dig_candidates", signal: controller.signal })
      )
    );
    if (controller.signal.aborted) throw new LeaseLost();
    return settled.map((result, i) => {
      const search = searches[i];
      if (result.status === "rejected") {
        const err = result.reason instanceof PerplexityError ? result.reason : new PerplexityError("bad_response", String(result.reason));
        return { search, error: err };
      }
      try {
        const parsed = parseCandidates(result.value.data, search.angle);
        job.note("info", `${search.label}: ${parsed.candidates.length} candidates, ${result.value.citations.length} pages cited (${Math.round(result.value.ms / 100) / 10} s).`);
        return { search, candidates: parsed.candidates, notes: parsed.notes };
      } catch {
        return { search, error: new PerplexityError("bad_response", "the answer wasn't a track list") };
      }
    });
  } finally {
    clearInterval(beat);
  }
}

const ERROR_FOR: Record<PerplexityError["code"], DigErrorCode> = {
  no_key: "no_key",
  timeout: "provider_timeout",
  rate_limited: "rate_limited",
  bad_response: "bad_response",
};

const wantedCandidates = (settings: BriefSettings): Candidate[] =>
  (settings.wanted ?? []).map((track) => ({
    artist: track.artist,
    title: track.title,
    mix: track.mix ?? null,
    label: null,
    year: null,
    genre: null,
    energy: null,
    why: "On your list for this gig.",
    wildcard: false,
    sources: [],
    readings: [],
    angles: [],
    wanted: true,
    spotify_id: track.spotify_id ?? null,
  }));

/** The dig's three searches. Returns false when the run failed. */
async function searchStep(job: Job): Promise<boolean> {
  const { input } = job;
  const searches = buildSearches({ brief: input.brief, settings: input.settings, taste: input.taste ?? [], avoid: input.avoid ?? [] });
  job.stage = "Searching the web from 3 angles";
  job.note("info", `Searching the web from 3 angles: ${searches.map((s) => s.label.toLowerCase()).join("; ")}.`);
  const results = await runSearches(job, searches);
  for (const { search, error } of results) {
    if (error) job.note("warn", `${search.label}: ${error.message}. Carrying on with the other searches.`);
  }
  const lists = results.flatMap((r) => (r.candidates ? [r.candidates] : []));
  if (lists.length === 0) {
    const codes = results.map((r) => r.error!.code);
    const code = codes.includes("no_key") ? "no_key" : codes.includes("rate_limited") ? "rate_limited" : codes.includes("timeout") ? "timeout" : "bad_response";
    await job.fail(ERROR_FOR[code]);
    return false;
  }
  const found = lists.reduce((n, list) => n + list.length, 0);
  const avoidKeys = new Set(input.avoid_keys ?? []);
  const merged = dedupeCandidates([wantedCandidates(input.settings), ...lists]).filter((c) => c.wanted || !avoidKeys.has(candidateKey(c)));
  job.candidates = orderCandidates(merged, job.rankContext());
  job.counts.candidates = job.candidates.length;
  job.note("info", `${job.candidates.length} unique candidates from ${found} found. Checking each against Spotify and MixInKey's BPM/key providers.`);
  job.stage = `Checking BPM and key · 0/${POOL_SIZE} in the pool`;
  const notes = results.flatMap((r) => (r.notes ? [r.notes] : [])).join("\n") || null;
  await job.save({ candidates: job.candidates, notes });
  return true;
}

/** Re-dig: drop the pool rows that aren't kept, and the bench, once the new research is in. */
async function clearForRedig(job: Job): Promise<void> {
  const keep = new Set(job.input.keep_ids ?? []);
  const pool = await poolRows(job.db, job.clientId, job.gigId);
  const drop = pool.filter((row) => !keep.has(String(row.id))).map((row) => String(row.id));
  if (drop.length > 0) {
    const { error } = await job.db.from("gig_pool_tracks").delete().in("id", drop).eq("client_id", job.clientId);
    if (error) throw new Error(`clear pool: ${error.message}`);
  }
  const { error } = await job.db.from("gig_bench_tracks").delete().eq("gig_id", job.gigId).eq("client_id", job.clientId);
  if (error) throw new Error(`clear bench: ${error.message}`);
  job.note("info", `Replacing ${drop.length} pool track${drop.length === 1 ? "" : "s"} and the bench; ${keep.size} kept.`);
  await job.save({ input: { ...job.input, cleared: true } });
  job.input.cleared = true;
}

async function finishDig(job: Job): Promise<void> {
  if (job.counts.verified === 0) {
    await job.fail("nothing_verified");
    return;
  }
  const bench = await rankBench(job.db, job.clientId, job.gigId, job.rankContext());
  const pool = await poolRows(job.db, job.clientId, job.gigId);
  job.stage = "Pool ready";
  job.note("info", `Done: ${pool.length}/${POOL_SIZE} in the pool, ${bench} on the bench, ${job.counts.rejected} rejected.`);
  await job.finish("succeeded");
  if (bench < BENCH_MIN && pool.length > 0) {
    await queueRefill(job.db, job.clientId, job.gigId, [], "the research left the bench short");
  }
}

async function stepDig(job: Job, deadline: number): Promise<boolean> {
  if (job.candidates.length === 0 && job.row.cached_from == null) {
    if (!(await searchStep(job))) return true;
    if (Date.now() >= deadline - 5_000) return false;
  }
  if (job.kind === "redig" && !job.input.cleared) await clearForRedig(job);
  if (!(await verifyFromCursor(job, deadline, BENCH_TARGET))) return false;
  await finishDig(job);
  return true;
}

/** Refill, first step: recommendation engine picks straight to the bench, then queue leftovers or one search. */
async function gatherRefill(job: Job, deadline: number): Promise<boolean> {
  const state = await gigState(job);
  const need = Math.min(BENCH_MAX - state.benchCount, Math.max(BENCH_TARGET - state.benchCount, 5) + (POOL_SIZE - state.poolCount));
  if (need <= 0) {
    job.stage = "Bench is full";
    job.note("info", "The bench is already full.");
    await job.finish("succeeded");
    return false;
  }
  const pool = await poolRows(job.db, job.clientId, job.gigId);
  const reactions = await gigReactions(job.db, job.clientId, job.gigId);
  const wanted = new Set(job.input.seeds ?? []);
  const isSeed = (row: Row) => wanted.has(String(row.spotify_id)) || row.locked === true || reactions.standing.get(String(row.spotify_id)) === "fire";
  const seeds = [...pool.filter((row) => wanted.has(String(row.spotify_id))), ...pool.filter((row) => !wanted.has(String(row.spotify_id)) && isSeed(row)), ...pool.filter((row) => !isSeed(row))].map((row) => ({
    spotify_id: String(row.spotify_id),
    title: String(row.title),
    artist: String(row.artist),
    album: String(row.album ?? ""),
    bpm: row.bpm == null ? null : Number(row.bpm),
    camelot: (row.camelot as string | null) ?? null,
    release_date: (row.release_date as string | null) ?? null,
  }));

  job.stage = "Asking the recommendation engine for more like your 🔥 tracks";
  const exclude = [...state.poolIds, ...state.benchIds, ...state.removed];
  const result = await getRecommendations({ seeds, exclude, count: Math.min(10, need) });
  const learned = readLearned(job.input.learned);
  const ctx = job.rankContext();
  let added = 0;
  for (const pick of result.picks) {
    if (added >= need) break;
    const artistScore = splitArtistNames(pick.artist).reduce((n, name) => n + (learned.artists[foldText(name)] ?? 0), 0);
    if (artistScore < 0) {
      job.note("info", `− ${pick.artist} — ${pick.title}: you 🧊'd this artist, skipped`);
      continue;
    }
    const row = await recommendationRow(pick);
    const { score, reason } = scoreTrack(row, ctx);
    const { error } = await job.db.from("gig_bench_tracks").insert({
      client_id: job.clientId,
      gig_id: job.gigId,
      ...row,
      position: state.benchCount,
      rank_score: score,
      rank_reason: reason,
      origin: "recs",
    });
    if (error) {
      if (error.code === "23505") continue;
      throw new Error(`bench insert: ${error.message}`);
    }
    state.benchCount++;
    added++;
    job.counts.verified++;
    job.counts.bench = state.benchCount;
    job.note("info", `+ ${pick.artist} — ${pick.title}: ${pick.bpm} BPM, ${pick.camelot} from the recommendation engine (${pick.reason})`);
  }
  for (const skipped of result.skipped.slice(0, 3)) job.note("warn", `Couldn't seed the recommendation engine with ${skipped}: no BPM or key.`);
  for (const message of result.notes.slice(0, 3)) job.note("info", `Recommendation engine: ${message}`);
  job.note("info", `Recommendation engine: ${added} new for the bench from ${Math.min(seeds.length, 3)} seed${seeds.length === 1 ? "" : "s"}.`);

  const stillNeed = need - added;
  if (stillNeed > 0) {
    const { research } = await latestRuns(job.db, job.clientId, job.gigId);
    const leftovers = research && Array.isArray(research.candidates) ? (research.candidates as Candidate[]).slice(Number(research.cursor ?? 0)) : [];
    if (leftovers.length > 0) {
      job.candidates = leftovers.slice(0, stillNeed + 4);
      job.note("info", `Checking ${job.candidates.length} unverified candidates left over from the last dig.`);
    } else if (hasPerplexityKey() && !(await checkCaps(job.db, job.clientId)) && Date.now() < deadline - 10_000) {
      const settings = readBriefSettings(job.input.settings);
      const search = buildRefillSearch({
        brief: String(job.input.brief ?? ""),
        settings,
        taste: job.input.taste ?? [],
        avoid: pool.map((row) => trackLine(row as { artist: string; title: string })),
        seeds: seeds.slice(0, 5).map((s) => `${s.artist} — ${s.title}`),
        count: Math.min(12, stillNeed + 4),
      });
      job.note("info", "Not enough from the engine; running one small web search.");
      const [found] = await runSearches(job, [search]);
      if (found.candidates) job.candidates = found.candidates;
      else job.note("warn", `Refill search failed: ${found.error?.message}`);
    } else {
      job.note("warn", "No leftovers, and research is paused or out of time, so no web search.");
    }
  }
  job.counts.candidates = job.candidates.length;
  await job.save({ candidates: job.candidates, input: { ...job.input, gathered: true } });
  job.input.gathered = true;
  return true;
}

async function stepRefill(job: Job, deadline: number): Promise<boolean> {
  if (!job.input.brief) {
    const gig = await loadGig(job.db, job.clientId, job.gigId);
    const taste = await getTaste(job.db, job.clientId);
    Object.assign(job.input, {
      brief: String(gig.brief ?? ""),
      settings: readBriefSettings(gig.brief_settings),
      taste: tasteFragments(taste.answers, taste.learned),
      answers: taste.answers,
      learned: taste.learned,
    });
  }
  if (!job.input.gathered && !(await gatherRefill(job, deadline))) return true;
  if (!(await verifyFromCursor(job, deadline, BENCH_MAX))) return false;

  const moved = await topUpPool(job.db, job.clientId, job.gigId);
  const bench = await rankBench(job.db, job.clientId, job.gigId, job.rankContext());
  if (job.counts.verified === 0 && moved === 0) {
    await job.fail("bench_stuck");
    return true;
  }
  job.stage = "Bench refilled";
  job.note("info", `Bench refilled: ${bench} on the bench${moved > 0 ? `, ${moved} moved up to keep the pool at ${POOL_SIZE}` : ""}.`);
  await job.finish("succeeded");
  return true;
}

/**
 * One worker step on a run: claim it, work until done or `budgetMs` runs
 * out, save, release. "done" = finished (or nothing to do), "continue" =
 * call again, "busy" = another worker holds it.
 */
export async function stepRun(
  db: Db,
  clientId: string,
  runId: string,
  worker: string,
  { budgetMs = STEP_BUDGET_MS }: { budgetMs?: number } = {}
): Promise<"done" | "continue" | "busy"> {
  const current = await getRun(db, clientId, runId);
  if (current.status !== "queued" && current.status !== "running") return "done";
  const row = await claimRun(db, runId, worker, LEASE_SECONDS);
  if (!row) return "busy";
  const job = new Job(db, row, worker);
  const deadline = Date.now() + budgetMs;
  try {
    if (Number(row.attempts) > MAX_ATTEMPTS) {
      await job.fail("internal", "Research kept stopping before it could finish. Re-dig to try again.");
      return "done";
    }
    if (Number(row.attempts) === 1) job.note("info", job.kind === "refill" ? "Refill started." : "Research started.");
    const done = job.kind === "refill" ? await stepRefill(job, deadline) : await stepDig(job, deadline);
    if (!done) await job.release();
    return done ? "done" : "continue";
  } catch (err) {
    if (err instanceof LeaseLost) return "busy";
    console.error("[dig] Step failed:", { runId, error: err instanceof Error ? err.message : String(err) });
    job.note("error", `Step failed: ${err instanceof Error ? err.message : String(err)}. Retrying.`);
    await job.save().catch(() => undefined);
    await job.release().catch(() => undefined);
    return "continue";
  } finally {
    // A refill that ended (any way) clears the gig's refilling flag.
    if (job.kind === "refill") {
      const latest = await getRun(db, clientId, runId).catch(() => null);
      if (latest && latest.status !== "queued" && latest.status !== "running") {
        await db.from("gigs").update({ refilling: false }).eq("id", job.gigId).eq("client_id", clientId);
      }
    }
  }
}
