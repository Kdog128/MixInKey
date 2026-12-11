/**
 * Gap filling: find the set's rough transitions and rank tracks that would
 * bridge them. Pure; the Set Planner's panel (`components/plan/gap-fill.tsx`)
 * feeds it candidates from the linked gig's pool and bench first, then from
 * the recommendation engine (`POST /api/plan/candidates`, through
 * `lib/recs-client.ts`). This only filters and orders what it is given; it
 * finds no tracks itself.
 *
 * - `roughTransitions(set)`: every i where set[i] → set[i + 1] is a Hard
 *   Transition (red badge) or the keys clash (`isRoughTransition`).
 * - `bridgeCandidates(from, to, candidates)`: candidates that fix the gap —
 *   neither from → candidate nor candidate → to is rough — with both resulting
 *   badges and their combined `transitionCost`. Pool and bench candidates
 *   come first (cheapest first), then the engine's; tracks already in the set
 *   (`exclude`, by Spotify id) and duplicates are dropped.
 *
 * Key exports: `roughTransitions`, `bridgeCandidates`, `RoughTransition`,
 * `BridgeCandidate`, `BridgeSource`, `BRIDGE_SOURCE_LABELS`.
 */
import { mixBadge, type MixBadge, type MixBadgeTrack } from "@/lib/mix-badges";
import { isRoughTransition, transitionCost } from "@/lib/plan/transition";

export type BridgeSource = "pool" | "bench" | "recs";

export const BRIDGE_SOURCE_LABELS: Record<BridgeSource, string> = { pool: "Pool", bench: "Bench", recs: "Recs engine" };

export interface RoughTransition {
  /** The outgoing track's index: the gap sits between `index` and `index + 1`. */
  index: number;
  badge: MixBadge;
  cost: number;
}

export function roughTransitions(set: readonly MixBadgeTrack[]): RoughTransition[] {
  return set.slice(1).flatMap((to, i) => {
    const badge = mixBadge(set[i], to);
    return badge && isRoughTransition(set[i], to) ? [{ index: i, badge, cost: transitionCost(set[i], to) }] : [];
  });
}

export interface BridgeCandidate<T> {
  track: T;
  source: BridgeSource;
  /** from → this track, and this track → to. */
  into: MixBadge;
  out: MixBadge;
  cost: number;
}

const SOURCE_ORDER: Record<BridgeSource, number> = { pool: 0, bench: 0, recs: 1 };

export function bridgeCandidates<T extends MixBadgeTrack & { spotify_id?: string | null }>(
  from: MixBadgeTrack,
  to: MixBadgeTrack,
  candidates: readonly { track: T; source: BridgeSource }[],
  { exclude = [], limit = 6 }: { exclude?: Iterable<string>; limit?: number } = {}
): BridgeCandidate<T>[] {
  const seen = new Set(exclude);
  return candidates
    .flatMap(({ track, source }) => {
      const id = track.spotify_id ?? "";
      if (!id || seen.has(id)) return [];
      const [into, out] = [mixBadge(from, track), mixBadge(track, to)];
      if (!into || !out || isRoughTransition(from, track) || isRoughTransition(track, to)) return [];
      // Only a usable copy claims the id: a pool copy without BPM/key mustn't hide the recs engine's complete one.
      seen.add(id);
      return [{ track, source, into, out, cost: transitionCost(from, track) + transitionCost(track, to) }];
    })
    .sort((a, b) => SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source] || a.cost - b.cost)
    .slice(0, limit);
}
