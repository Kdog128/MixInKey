/**
 * Live writes: staged tracks into `tracks_cache`, re-check results onto their
 * production rows, duplicate merges, and DJ-set web research (paid, capped).
 * Never called in dry-run.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { aiConfig } from "@/lib/recs/ai/config";
import { primaryArtist } from "@/lib/recs/normalize";
import { findSetsWithSong } from "@/lib/recs/set-store";
import { researchDjSets } from "@/lib/recs/web-research";
import { insertTracks, patchTrack, readCache, hasQualityColumns } from "./db";
import { duplicateGroups, planMerge, RecordingIndex, rowScore } from "./dedupe";
import { LANES } from "./lanes";
import { QUALITY_COLUMNS, type CacheRow } from "./schema";
import { takeAiBudget, type BuilderState, type Caps, type StagedTrack } from "./state";

/** Estimated cost of one DJ-set research run (a short Claude run with 2 searches, 3 page reads). */
const RESEARCH_COST_USD = Number(process.env.CACHE_BUILDER_RESEARCH_COST_USD) || 0.1;

export async function applyStaged(db: SupabaseClient, state: BuilderState, log: (line: string) => void): Promise<void> {
  const withQuality = await hasQualityColumns(db);
  if (!withQuality) log("  quality columns not in tracks_cache yet (migration pending): writing app columns only");
  const live = await readCache(db);
  const index = new RecordingIndex<string>();
  for (const row of live) if (row.title && row.artist && !row.canonical_id) index.add({ title: row.title, artist: row.artist, isrc: row.isrc }, row.spotify_id);
  const liveById = new Map(live.map((row) => [row.spotify_id, row]));

  const pending = Object.values(state.staged).filter((t) => !t.written);
  const match = (t: StagedTrack) => liveById.get(index.find({ title: t.title!, artist: t.artist!, isrc: t.isrc }) ?? "");
  // A new recording, or a better copy of one production already has (e.g. a Spotify row with BPM/key for an
  // iTunes fallback without): insert it, and the merge below keeps it and points the other row at it.
  const fresh = pending.filter((t) => {
    if (t.recheck || liveById.has(t.spotify_id)) return false;
    const existing = match(t);
    return !existing || rowScore(t) > rowScore(existing);
  });
  const inserted = new Set(await insertTracks(db, fresh, withQuality));
  log(`  inserted ${inserted.size} new tracks`);

  let patched = 0;
  for (const track of pending) {
    if (inserted.has(track.spotify_id)) {
      track.written = true;
      continue;
    }
    const row = liveById.get(track.spotify_id) ?? match(track);
    if (!row) continue;
    const patch: Partial<CacheRow> = {};
    // BPM/key only change on a high-confidence reading that disagrees (e.g. a half-time reading), on this
    // track's own row or the better copy of the same recording that production already has.
    if (track.confidence === "high" && (row.bpm !== track.bpm || row.camelot_label !== track.camelot_label)) {
      Object.assign(patch, { bpm: track.bpm, musical_key: track.musical_key, camelot_label: track.camelot_label, source: track.source });
      log(`  fixed ${row.title} — ${row.artist}: ${row.bpm} ${row.camelot_label} → ${track.bpm} ${track.camelot_label}`);
    }
    for (const field of ["artwork_url", "release_date", "genres"] as const) {
      if ((row[field] == null || (Array.isArray(row[field]) && !row[field]!.length)) && track[field] != null) Object.assign(patch, { [field]: track[field] });
    }
    if (withQuality && row.spotify_id === track.spotify_id) {
      // Only replacement values: a missing reading leaves the production column as it is.
      for (const column of QUALITY_COLUMNS) if (column !== "canonical_id" && track[column] != null) Object.assign(patch, { [column]: track[column] });
    }
    await patchTrack(db, row.spotify_id, patch);
    track.written = true;
    patched++;
  }
  log(`  updated ${patched} existing rows`);

  const groups = duplicateGroups(await readCache(db));
  for (const group of groups) {
    const plan = planMerge(group);
    await patchTrack(db, plan.keep, plan.patch);
    if (withQuality) for (const id of plan.duplicates) await patchTrack(db, id, { canonical_id: plan.keep });
    log(`  merged ${plan.duplicates.join(", ")} → ${plan.keep}${withQuality ? "" : " (gaps filled; canonical_id waits for the migration)"}`);
  }
}

/**
 * DJ-set research (1001Tracklists, MixesDB…) for this round's most popular
 * core-genre tracks, within today's AI budget. Found sets land in `dj_sets`
 * and `recs_research_cache`; their artists join the frontier.
 */
export async function researchSets(state: BuilderState, caps: Caps, round: number, log: (line: string) => void): Promise<void> {
  if (!aiConfig().provider || !aiConfig().researchEnabled) return log("  research: no AI provider configured; skipped");
  const picks = Object.values(state.staged)
    .filter((t) => t.round === round && !t.recheck && LANES[t.lane].bucket === "core")
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
  let runs = 0;
  for (const track of picks) {
    const what = `dj sets: ${track.title} — ${track.artist}`;
    if (!takeAiBudget(state, caps, RESEARCH_COST_USD, what)) break;
    const found = await researchDjSets(track.title!, primaryArtist(track.artist!)).catch(() => null);
    runs++;
    log(`  research ($${RESEARCH_COST_USD.toFixed(2)} est.): ${what} → ${found ?? "failed"} sets`);
    for (const set of found ? await findSetsWithSong(track.title!, track.artist!) : []) {
      for (const t of set.tracks) {
        if (!state.frontier.some((s) => s.name === primaryArtist(t.artist))) {
          state.frontier.push({ name: primaryArtist(t.artist), lane: track.lane, via: `played next to ${track.title} in ${set.title}`, priority: 5 });
        }
      }
    }
  }
  log(`  research: ${runs} runs, $${state.usage.aiUsd.toFixed(2)} of $${caps.aiUsdPerDay} used today`);
}
