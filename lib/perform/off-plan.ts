/**
 * Perform mode's off-plan pick, pure: the best-compatible tracks for right
 * now, from the gig's pool and bench and the recommendation engine's picks
 * (fetched through `lib/recs-client.ts` by `POST /api/plan/candidates`).
 * Not a recommendation engine: candidates come from those sources, and the
 * order is Phase 3's "Tracks that would fit your set" ranking
 * (`rankFits` in `lib/plan/fits.ts`: Perfect Match first, the multi-factor
 * mix badge's tone, 🔥 artists up, the smallest tempo change, bench before
 * pool before recs; Hard Transitions and 🧊 tracks out) from the playing
 * track.
 *
 * On top of that, because the pick goes in as up next with the plan still
 * waiting behind it, each pick carries `rejoin` — the badge from the pick
 * back into the planned up next — and picks that would leave a Hard
 * Transition (or no reading) back into the plan sink below the rest, keeping
 * their order otherwise. An optional `filter` narrows the candidates first
 * (a live fatigue alert's contrast: "a breather", "a tempo change").
 *
 * Used by Perform mode's off-plan dialog. Key exports: `rankOffPlan`,
 * `OffPlanPick`.
 */
import { mixBadge, type MixBadge, type MixBadgeTrack } from "@/lib/mix-badges";
import { rankFits, type FitCandidate, type RankedFit } from "@/lib/plan/fits";

export interface OffPlanPick<T extends FitCandidate> extends RankedFit<T> {
  /** Pick → the planned up next; null without a planned up next (or without readings). */
  rejoin: MixBadge | null;
}

export function rankOffPlan<T extends FitCandidate>(
  playing: MixBadgeTrack,
  plannedNext: MixBadgeTrack | null,
  candidates: readonly T[],
  {
    exclude = [],
    feedback = {},
    fireArtists = [],
    filter,
    limit = 6,
  }: {
    exclude?: Iterable<string>;
    feedback?: Readonly<Record<string, "fire" | "ice">>;
    fireArtists?: Iterable<string>;
    filter?: (track: T) => boolean;
    limit?: number;
  } = {}
): OffPlanPick<T>[] {
  const pool = filter ? candidates.filter(filter) : candidates;
  const ranked = rankFits(playing, pool, { exclude, feedback, fireArtists, limit: pool.length });
  const withRejoin = ranked.map((fit) => {
    const rejoin = plannedNext ? mixBadge(fit.track, plannedNext) : null;
    const strands = plannedNext != null && (!rejoin || rejoin.tone === "hard");
    return { ...fit, rejoin, strands };
  });
  // Array.prototype.sort is stable, so rankFits' order holds within each group.
  return withRejoin
    .sort((a, b) => Number(a.strands) - Number(b.strands))
    .slice(0, limit)
    .map(({ track, badge, key, direction, rejoin }) => ({ track, badge, key, direction, rejoin }));
}
