/**
 * The research worker's machinery, shared by digs (`research.ts`) and bench
 * refills (`refill.ts`): a claimed run held in memory (`Job`: log, counts,
 * candidates, cursor, lease-checked saves), verification from the cursor
 * into the pool and bench, the Perplexity searches with heartbeats, and the
 * mock-mode pacing that makes a dig stream in over ~20 s. Server only.
 *
 * Key exports: `Job`, `LeaseLost`, `CapReached`, `RunInput`, `verifyFromCursor`,
 * `runSearches`, `gigState`, `activeRun`, `cancelRun`, `line`,
 * `LEASE_SECONDS`, `MOCK_POOL_FILL_MS`, `BENCH_MAX`.
 */
import { overCaps } from "@/lib/dig/caps";
import { CANDIDATES_JSON_SCHEMA, parseCandidates, type Candidate } from "@/lib/dig/candidates";
import { DIG_ERRORS, type DigErrorCode } from "@/lib/dig/copy";
import { readBriefSettings, type BriefSettings } from "@/lib/dig/brief";
import { MAX_POOL_WILDCARDS, POOL_SIZE, trackLine, type RunCounts, type RunLogLine } from "@/lib/dig/model";
import { PerplexityError, searchPerplexity } from "@/lib/dig/perplexity";
import type { ResearchSearch } from "@/lib/dig/prompts";
import { rankContext, scoreTrack, type RankContext } from "@/lib/dig/rank";
import { emptyGraveyard, type GraveyardLists } from "@/lib/graveyard/model";
import { benchRows, gigReactions, heartbeatRun, latestRuns, poolRows, updateRun, type Db } from "@/lib/dig/store";
import { readAnswers, readLearned, type LearnedSignals, type QuizAnswers } from "@/lib/dig/taste";
import { verifyCandidates, VERIFY_CHUNK, type VerifyOutcome } from "@/lib/dig/verify";
import { isMockMode, mockLatencyFactor } from "@/lib/mock/env";

export const LEASE_SECONDS = 90;
/** A mock dig fills the pool over about this long at MOCK_LATENCY=1. */
export const MOCK_POOL_FILL_MS = 20_000;
const HEARTBEAT_MS = 20_000;
const MAX_LOG = 400;
/** The bench never grows past this. */
export const BENCH_MAX = 30;

type Row = Record<string, unknown>;

export interface RunInput {
  brief: string;
  settings: BriefSettings;
  taste: string[];
  answers: QuizAnswers;
  learned: LearnedSignals;
  /** The DJ's never-play / always-play lists when the run was queued (ranking reads them). */
  graveyard?: GraveyardLists;
  /** "Artist — Title" not to suggest. */
  avoid: string[];
  /** Candidate keys and Spotify ids never to add (kept tracks, iced/skipped in this gig, the never-play list). */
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

export const now = () => new Date().toISOString();
export const line = (level: RunLogLine["level"], message: string): RunLogLine => ({ at: now(), level, message });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class LeaseLost extends Error {}

/** Searching would take the visitor or the site past today's cap (see `overCaps`); nothing was spent. */
export class CapReached extends Error {
  constructor(readonly code: "cap_visitor" | "cap_global") {
    super(DIG_ERRORS[code].message);
  }
}

/** The gig's queued or running run (dig, re-dig or refill), if any. */
export async function activeRun(db: Db, clientId: string, gigId: string): Promise<Row | null> {
  const { research, refill } = await latestRuns(db, clientId, gigId);
  return [research, refill].find((row) => row && (row.status === "queued" || row.status === "running")) ?? null;
}

/** Stops a run (its worker loses the lease at its next write); a cancelled refill clears the gig's refilling flag. */
export async function cancelRun(db: Db, run: Row): Promise<void> {
  await updateRun(db, String(run.id), { status: "cancelled", finished_at: now(), lease_owner: null, lease_expires_at: null, stage: "Superseded by new research" }, null);
  if (run.kind === "refill") await db.from("gigs").update({ refilling: false }).eq("id", String(run.gig_id)).eq("client_id", String(run.client_id));
}

/** What the worker tracks about the gig while it adds tracks. */
export interface GigState {
  poolIds: Set<string>;
  benchIds: Set<string>;
  poolCount: number;
  benchCount: number;
  wildcards: number;
  nextPosition: number;
  removed: Set<string>;
}

/** A claimed run held in memory; every save checks the worker still holds the lease. */
export class Job {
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
  /**
   * Runs before a verified track (its Spotify id) would be written, until it
   * returns true: a re-dig clears the old pool here, and returns false for a
   * track it keeps, which wouldn't be added.
   */
  beforeFirstAdd: ((state: GigState, spotifyId: string) => Promise<boolean>) | null = null;
  private lastPoolInsert = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private leaseLost = false;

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

  /** Runs `task` after every earlier one (writes from concurrent verifications stay ordered); once one loses the lease, the rest don't run. */
  serial<T>(task: () => Promise<T>): Promise<T> {
    const run = async () => {
      if (this.leaseLost) throw new LeaseLost();
      try {
        return await task();
      } catch (err) {
        if (err instanceof LeaseLost) this.leaseLost = true;
        throw err;
      }
    };
    const next = this.queue.then(run, run);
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

  /**
   * Lets the next step claim the run straight away. After a step that made
   * progress, `attempts` goes back to 1 (every claim adds one), so only claims
   * in a row that get nowhere count towards giving up.
   */
  async release({ progressed = false }: { progressed?: boolean } = {}) {
    await updateRun(this.db, this.id, { lease_expires_at: new Date(Date.now() - 1000).toISOString(), ...(progressed && { attempts: 1 }) }, this.worker);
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
    return rankContext(readAnswers(this.input.answers), readLearned(this.input.learned), readBriefSettings(this.input.settings), this.input.graveyard ?? emptyGraveyard());
  }
}

/** The gig's pool/bench as the worker starts adding to it. */
export async function gigState(job: Job): Promise<GigState> {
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
  if (job.beforeFirstAdd && !state.removed.has(id) && (await job.beforeFirstAdd(state, id))) job.beforeFirstAdd = null;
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

/**
 * Verifies candidates from the cursor until done, full, or out of time —
 * always at least one chunk, so a step that started late still moves the
 * cursor. Returns true when finished.
 */
export async function verifyFromCursor(job: Job, deadline: number, benchLimit: number): Promise<boolean> {
  const state = await gigState(job);
  const ctx = job.rankContext();
  // A pending `beforeFirstAdd` may empty the pool and bench, so they aren't full yet.
  const full = () => !job.beforeFirstAdd && state.poolCount >= POOL_SIZE && state.benchCount >= benchLimit;
  for (let first = true; job.cursor < job.candidates.length && !full(); first = false) {
    if (!first && Date.now() >= deadline) return false;
    const chunk = job.candidates.slice(job.cursor, job.cursor + VERIFY_CHUNK);
    await verifyCandidates(chunk, (outcome) => job.serial(() => persistOutcome(job, state, outcome, ctx, benchLimit)));
    job.cursor += chunk.length;
    await job.save();
  }
  return true;
}

/**
 * Runs searches with heartbeats; returns each search's candidates (or its
 * error). The searches are saved on the run before they're paid for, then the
 * caps are checked with this run counted; over a cap it unsaves them and
 * throws `CapReached`.
 */
export async function runSearches(job: Job, searches: ResearchSearch[]): Promise<{ search: ResearchSearch; candidates?: Candidate[]; notes?: string | null; error?: PerplexityError }[]> {
  job.searches += searches.length;
  await job.save();
  const over = await overCaps(job.db, job.clientId);
  if (over) {
    job.searches -= searches.length;
    await job.save();
    throw new CapReached(over);
  }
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
