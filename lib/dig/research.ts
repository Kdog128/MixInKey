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
 * keeps the tracks locked or 🔥 when it clears, and clears the rest only once
 * its first replacement has verified. Zero verified → failed,
 * `nothing_verified`, with the old pool untouched.
 *
 * Refill: the recommendation engine (`lib/recs-client.ts`) seeded by the
 * gig's 🔥/locked tracks, Dig's filters (no 🧊 artists, nothing already in
 * the gig) and ranking; then unverified leftovers from the last dig; then,
 * only if still short, one small Perplexity search (counts against the
 * caps). Tops the pool back up to 50 from the bench. Nothing found →
 * `bench_stuck`.
 *
 * Mock mode paces pool inserts (`MOCK_LATENCY`-aware) so a mock dig streams
 * into the pool over about 20 s. The shared machinery (claimed-run state,
 * verification into pool/bench, searches with heartbeats) is in `job.ts`;
 * refills are in `refill.ts`.
 *
 * Key exports: `startResearch`, `stepRun`, `isStalled`, `STEP_BUDGET_MS`
 * (and, re-exported, `queueRefill`, `LEASE_SECONDS`, `MOCK_POOL_FILL_MS`).
 */
import { rankBench } from "@/lib/dig/bench";
import { canResearch, readBriefSettings, type BriefSettings } from "@/lib/dig/brief";
import { briefHash, checkCaps, findCachedRun } from "@/lib/dig/caps";
import { candidateKey, dedupeCandidates, type Candidate } from "@/lib/dig/candidates";
import type { DigErrorCode } from "@/lib/dig/copy";
import { activeRun, cancelRun, CapReached, gigState, Job, LeaseLost, LEASE_SECONDS, line, runSearches, verifyFromCursor, type GigState, type RunInput } from "@/lib/dig/job";
import { BENCH_MIN, BENCH_TARGET, POOL_SIZE, toRunView, trackLine, type ResearchRunView } from "@/lib/dig/model";
import { hasPerplexityKey, type PerplexityError } from "@/lib/dig/perplexity";
import { buildSearches } from "@/lib/dig/prompts";
import { orderCandidates } from "@/lib/dig/rank";
import { queueRefill, stepRefill } from "@/lib/dig/refill";
import { claimRun, createResearchRun, DigError, getRun, getTaste, gigReactions, loadGig, poolRows, type Db } from "@/lib/dig/store";
import { tasteFingerprint, tasteFragments } from "@/lib/dig/taste";
import { graveyardFingerprint, graveyardFragments, graveyardNote } from "@/lib/graveyard/model";
import { loadGraveyard } from "@/lib/graveyard/store";

export { queueRefill } from "@/lib/dig/refill";
export { LEASE_SECONDS, MOCK_POOL_FILL_MS } from "@/lib/dig/job";

export const STEP_BUDGET_MS = 40_000;
/** A run whose worker keeps dying is failed after this many claims. */
const MAX_ATTEMPTS = 6;

type Row = Record<string, unknown>;

// ─── Starting runs ───────────────────────────────────────────────────────────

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
  if (!canResearch(brief, settings)) throw new DigError("no_brief");

  const [taste, pool, reactions, graveyard] = await Promise.all([
    getTaste(db, clientId),
    poolRows(db, clientId, gigId),
    gigReactions(db, clientId, gigId),
    loadGraveyard(db, clientId),
  ]);
  const kind = pool.length > 0 ? "redig" : "dig";
  const kept = pool.filter((row) => row.locked === true || reactions.standing.get(String(row.spotify_id)) === "fire");
  const keptNames = kept.map((row) => trackLine(row as { artist: string; title: string }));
  const input: RunInput = {
    brief,
    settings,
    taste: [...tasteFragments(taste.answers, taste.learned), ...graveyardFragments(graveyard)],
    answers: taste.answers,
    learned: taste.learned,
    graveyard,
    avoid: [...keptNames, ...reactions.removedNames, ...graveyard.never.map(trackLine)],
    avoid_keys: [...kept.map((row) => candidateKey({ artist: String(row.artist), title: String(row.title), mix: (row.mix as string | null) ?? null })), ...graveyard.never.map((mark) => mark.track_key)],
    avoid_ids: [...kept.map((row) => String(row.spotify_id)), ...reactions.removed, ...graveyard.never.flatMap((mark) => (mark.spotify_id ? [mark.spotify_id] : []))],
    ...(kind === "redig" && { keep_ids: kept.map((row) => String(row.id)) }),
  };
  const hash = briefHash(brief, settings, tasteFingerprint(taste.answers, taste.learned) + graveyardFingerprint(graveyard));
  const listsNote = graveyardNote(graveyard);
  const listsLog = listsNote ? [line("info", listsNote)] : [];
  const base = { client_id: clientId, gig_id: gigId, kind, status: "queued", input, brief_hash: hash };

  if (kind === "dig") {
    const cached = await findCachedRun(db, hash, at);
    if (cached) {
      const candidates = (cached.candidates as Candidate[]).filter((c) => !input.avoid_keys.includes(candidateKey(c)));
      const { row, created } = await createResearchRun(db, {
        ...base,
        candidates,
        cached_from: cached.id,
        notes: cached.notes ?? null,
        stage: "Reusing research from an identical brief",
        counts: { candidates: candidates.length },
        log: [line("info", `Same brief, settings and taste as a dig from ${String(cached.created_at).slice(0, 16).replace("T", " ")} UTC: reusing its ${candidates.length} candidates. No web searches spent.`), ...listsLog],
      });
      if (!created) return { run: toRunView(row), created: false, cached: false };
      if (active) await cancelRun(db, active);
      return { run: toRunView(row), created: true, cached: true };
    }
  }

  if (!hasPerplexityKey()) throw new DigError("no_key");
  const cap = await checkCaps(db, clientId, at);
  if (cap) throw new DigError(cap);

  const { row, created } = await createResearchRun(db, {
    ...base,
    stage: "Queued",
    log: [line("info", kind === "redig" ? `Re-dig queued. Keeping ${kept.length} locked/🔥 track${kept.length === 1 ? "" : "s"}.` : "Research queued."), ...listsLog],
  });
  // Another start got there first (a double submit, another tab): that dig is the one.
  if (!created) return { run: toRunView(row), created: false, cached: false };
  // A refill in flight would race the new research for the bench; the dig fills it anyway.
  if (active) await cancelRun(db, active);
  return { run: toRunView(row), created: true, cached: false };
}

/** Queued, or running with an expired lease: nobody is working on it. */
export function isStalled(run: { status: string; lease_expires_at?: unknown } | ResearchRunView | Row, at = Date.now()): boolean {
  const row = run as Row;
  if (row.status === "queued") return true;
  if (row.status !== "running") return false;
  const expires = Date.parse(String(row.lease_expires_at ?? ""));
  return !Number.isFinite(expires) || expires < at;
}

// ─── Dig steps ───────────────────────────────────────────────────────────────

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
  let results: Awaited<ReturnType<typeof runSearches>>;
  try {
    results = await runSearches(job, searches);
  } catch (err) {
    if (!(err instanceof CapReached)) throw err;
    await job.fail(err.code);
    return false;
  }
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
  const notes = results.flatMap((r) => (r.notes ? [r.notes] : [])).join("\n") || null;
  if (job.candidates.length === 0) {
    await job.save({ notes });
    await job.fail("nothing_verified", "The web searches found no tracks for this brief. Try a broader brief, then re-dig.");
    return false;
  }
  job.note("info", `${job.candidates.length} unique candidates from ${found} found. Checking each against Spotify and MixInKey's BPM/key providers.`);
  job.stage = `Checking BPM and key · 0/${POOL_SIZE} in the pool`;
  await job.save({ candidates: job.candidates, notes });
  return true;
}

/**
 * Re-dig: drop the pool rows that aren't kept, and the bench, just before the
 * first replacement is written (so a re-dig that adds nothing leaves the gig
 * as it was). Kept = locked or 🔥 now, or when the re-dig was queued. Returns
 * false, clearing nothing, when `spotifyId` is a kept track (it stays where it
 * is) or one the DJ has iced or skipped since (it won't be added): neither is a
 * replacement.
 */
async function clearForRedig(job: Job, state: GigState, spotifyId: string): Promise<boolean> {
  const [pool, reactions] = await Promise.all([poolRows(job.db, job.clientId, job.gigId), gigReactions(job.db, job.clientId, job.gigId)]);
  const queued = new Set(job.input.keep_ids ?? []);
  const kept = (row: Record<string, unknown>) => queued.has(String(row.id)) || row.locked === true || reactions.standing.get(String(row.spotify_id)) === "fire";
  const keep = pool.filter(kept);
  if (keep.some((row) => String(row.spotify_id) === spotifyId) || reactions.removed.has(spotifyId)) return false;
  const drop = pool.filter((row) => !kept(row)).map((row) => String(row.id));
  // Only while this worker still holds the run: a lapsed lease must not delete anything.
  await job.save();
  if (drop.length > 0) {
    const { error } = await job.db.from("gig_pool_tracks").delete().in("id", drop).eq("client_id", job.clientId);
    if (error) throw new Error(`clear pool: ${error.message}`);
  }
  const { error } = await job.db.from("gig_bench_tracks").delete().eq("gig_id", job.gigId).eq("client_id", job.clientId);
  if (error) throw new Error(`clear bench: ${error.message}`);
  job.note("info", `Replacing ${drop.length} pool track${drop.length === 1 ? "" : "s"} and the bench; ${keep.length} kept.`);
  await job.save({ input: { ...job.input, cleared: true } });
  job.input.cleared = true;
  Object.assign(state, await gigState(job));
  return true;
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
    // Searches are paid and a run buys them once: saved searches with no candidates mean a step died mid-search.
    if (job.searches > 0) {
      await job.fail("internal", "Research stopped during its web searches. Re-dig to try again.");
      return true;
    }
    if (!(await searchStep(job))) return true;
    if (Date.now() >= deadline - 5_000) return false;
  }
  if (job.kind === "redig" && !job.input.cleared) job.beforeFirstAdd = (state, spotifyId) => clearForRedig(job, state, spotifyId);
  if (!(await verifyFromCursor(job, deadline, BENCH_TARGET))) return false;
  await finishDig(job);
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
  if (row.gig_id == null) {
    // Its gig was deleted (the run outlives it so the spend caps count it), perhaps after deleteGig cancelled the
    // gig's runs but before this one was queued: nothing to research for, so stop before any paid search.
    await db
      .from("research_runs")
      .update({ status: "cancelled", finished_at: new Date().toISOString(), lease_owner: null, lease_expires_at: null, stage: "Gig deleted" })
      .eq("id", runId);
    return "done";
  }
  const job = new Job(db, row, worker);
  const deadline = Date.now() + budgetMs;
  try {
    if (Number(row.attempts) > MAX_ATTEMPTS) {
      await job.fail("internal", "Research kept stopping before it could finish. Re-dig to try again.");
      return "done";
    }
    if (Number(row.attempts) === 1) job.note("info", job.kind === "refill" ? "Refill started." : "Research started.");
    const done = job.kind === "refill" ? await stepRefill(job, deadline) : await stepDig(job, deadline);
    // A step that returns unfinished has saved progress (searches, or at least one verified chunk).
    if (!done) await job.release({ progressed: true });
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
