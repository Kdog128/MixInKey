/**
 * Where Chill mode's rolling recommendations come from (browser glue): the
 * gig's bench and pool when the set has a gig, and the recommendation
 * engine's picks after now playing and after the queue's last track
 * (`POST /api/plan/candidates`, which goes through `lib/recs-client.ts` —
 * the single adapter to the recs agent's engine). Ranking and picking is
 * `lib/chill/queue.ts`'s job.
 *
 * - `chillSeeds(state)` — now playing and the queue's last track (distinct,
 *   at most two), the seeds the engine is asked about.
 * - `loadChillCandidates(input, deps)` — the candidates, bench first, then
 *   pool, then the engine's picks; either source failing just leaves it
 *   out. `deps` defaults to the real fetchers (tests pass fakes).
 *
 * Key exports: `chillSeeds`, `loadChillCandidates`, `ChillCandidates`,
 * `CandidateSources`.
 */
import { fetchGigDig } from "@/lib/dig/client";
import type { DigView } from "@/lib/dig/model";
import { playingIndex, type PerformState } from "@/lib/perform/state";
import { fetchRecsCandidates, fitFromDig, fitFromRecs, seedFromRow, type CandidateSeed } from "@/lib/plan/client";
import type { FitCandidate } from "@/lib/plan/fits";
import type { Recommendation } from "@/lib/recs-client";

/** How many picks the engine is asked for per load. */
const RECS_COUNT = 8;

export interface CandidateSources {
  dig: (gigId: string) => Promise<{ dig: Pick<DigView, "pool" | "bench"> | null } | null>;
  recs: (seeds: CandidateSeed[], exclude: string[], count: number) => Promise<Recommendation[]>;
}

export interface ChillCandidates {
  tracks: FitCandidate[];
  /** Why there are fewer sources than usual, for a quiet line; null when all answered. */
  note: string | null;
}

const realSources: CandidateSources = {
  dig: (gigId) => fetchGigDig(gigId),
  recs: (seeds, exclude, count) => fetchRecsCandidates(seeds, exclude, count),
};

export function chillSeeds(state: PerformState): CandidateSeed[] {
  const playing = playingIndex(state);
  if (playing == null) return [];
  const tail = state.order[state.order.length - 1];
  const rows = [state.order[playing], ...(tail && tail.key !== state.order[playing].key ? [tail] : [])];
  return rows.map(seedFromRow);
}

export async function loadChillCandidates(
  { gigId, seeds, exclude }: { gigId: string | null; seeds: CandidateSeed[]; exclude: string[] },
  sources: CandidateSources = realSources
): Promise<ChillCandidates> {
  const [dig, recs] = await Promise.all([
    gigId ? sources.dig(gigId).catch(() => null) : Promise.resolve(null),
    seeds.length > 0 ? sources.recs(seeds, exclude, RECS_COUNT).catch(() => []) : Promise.resolve([]),
  ]);
  const view = dig?.dig ?? null;
  const tracks = [...(view?.bench ?? []).map((t) => fitFromDig(t, "bench")), ...(view?.pool ?? []).map((t) => fitFromDig(t, "pool")), ...recs.map(fitFromRecs)];
  const note = gigId && !view ? "The gig’s pool didn’t load, so picks come from the recs engine only." : null;
  return { tracks, note };
}
