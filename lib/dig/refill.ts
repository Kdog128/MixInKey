/**
 * Bench refills: queued after a 🔥 ("find more like this"), when the bench
 * drops below 8, or when a dig leaves it short. One refill run per gig at a
 * time; a dig in progress fills the bench itself. Server only.
 *
 * A refill asks the recommendation engine (`lib/recs-client.ts`, seeded by
 * the gig's 🔥/locked tracks) and applies Dig's filters (no 🧊 artists,
 * nothing already in the gig) and ranking — with Spotify connected, one
 * seed slot goes to the DJ's own listening (`personalContext`); when that falls short it checks
 * unverified leftovers from the last dig, and only then runs one small
 * Perplexity search (counted against the caps). It tops the pool back up to
 * 50 from the bench. Nothing found → failed with `bench_stuck`.
 *
 * Key exports: `queueRefill`, `stepRefill`.
 */
import { rankBench, topUpPool } from "@/lib/dig/bench";
import { readBriefSettings } from "@/lib/dig/brief";
import { checkCaps } from "@/lib/dig/caps";
import type { Candidate } from "@/lib/dig/candidates";
import { BENCH_MAX, CapReached, gigState, Job, activeRun, line, runSearches, verifyFromCursor } from "@/lib/dig/job";
import { BENCH_TARGET, POOL_SIZE, toRunView, trackLine, type ResearchRunView } from "@/lib/dig/model";
import { hasPerplexityKey } from "@/lib/dig/perplexity";
import { buildRefillSearch } from "@/lib/dig/prompts";
import { scoreTrack } from "@/lib/dig/rank";
import { getTaste, gigReactions, insertRun, latestRuns, loadGig, poolRows, type Db } from "@/lib/dig/store";
import { foldText } from "@/lib/dig/text";
import { readLearned, splitArtistNames, tasteFragments } from "@/lib/dig/taste";
import { emptyGraveyard, graveyardFragments, graveyardNote } from "@/lib/graveyard/model";
import { loadGraveyard } from "@/lib/graveyard/store";
import { recommendationRow } from "@/lib/dig/verify";
import { getRecommendations } from "@/lib/recs-client";
import { personalContext } from "@/lib/spotify-user";

type Row = Record<string, unknown>;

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

/** First step: recommendation-engine picks straight to the bench, then queue leftovers or one small search. */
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
  // The DJ's Spotify listening when this step runs in their request (empty otherwise).
  const personal = await personalContext();
  const result = await getRecommendations({ seeds, exclude, count: Math.min(10, need), lists: job.input.graveyard ?? emptyGraveyard(), personal });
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
      try {
        const [found] = await runSearches(job, [search]);
        if (found.candidates) job.candidates = found.candidates;
        else job.note("warn", `Refill search failed: ${found.error?.message}`);
      } catch (err) {
        if (!(err instanceof CapReached)) throw err;
        job.note("warn", `No web search: ${err.message}`);
      }
    } else {
      job.note("warn", "No leftovers, and research is paused or out of time, so no web search.");
    }
  }
  job.counts.candidates = job.candidates.length;
  await job.save({ candidates: job.candidates, input: { ...job.input, gathered: true } });
  job.input.gathered = true;
  return true;
}

export async function stepRefill(job: Job, deadline: number): Promise<boolean> {
  if (!job.input.brief) {
    const gig = await loadGig(job.db, job.clientId, job.gigId);
    const [taste, graveyard] = await Promise.all([getTaste(job.db, job.clientId), loadGraveyard(job.db, job.clientId)]);
    Object.assign(job.input, {
      brief: String(gig.brief ?? ""),
      settings: readBriefSettings(gig.brief_settings),
      taste: [...tasteFragments(taste.answers, taste.learned), ...graveyardFragments(graveyard)],
      answers: taste.answers,
      learned: taste.learned,
      graveyard,
    });
    const note = graveyardNote(graveyard);
    if (note) job.note("info", note);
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
