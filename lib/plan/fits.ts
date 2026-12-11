/**
 * "Tracks that would fit your set": rank candidates for the slot after the
 * set's last track. Pure. The candidates come from the linked gig's bench and
 * pool and from the recommendation engine (the cache and Last.fm similar
 * tracks, through `lib/recs-client.ts` and `POST /api/plan/candidates`); this
 * only scores, filters and orders them — no discovery here.
 *
 * For each candidate: the multi-factor mix badge from the last track
 * (`lib/mix-badges.ts`), the Camelot relation (`getKeyCompatibility`), and
 * the BPM direction — building (≥ +1 BPM), winding down (≤ −1) or holding.
 * Hard Transitions and tracks without a BPM/key don't "fit" and are dropped,
 * as are tracks in the set (`exclude`) and 🧊'd ones (`feedback`).
 *
 * Order: **Perfect Match first** (Camelot score, high to low), then the
 * badge's tone (good → caution), then a 🔥'd artist, then the smallest tempo
 * change, then source (bench, pool, recs engine), then input order.
 *
 * Used by `components/plan/fit-recommendations.tsx`. Key exports:
 * `rankFits`, `bpmDirection`, `FitCandidate`, `RankedFit`, `FitSource`,
 * `BpmDirection`, `DIRECTION_LABELS`, `FIT_SOURCE_LABELS`.
 */
import { type KeyCompatibility } from "@/lib/camelot";
import { keyCompatBetween, mixBadge, type MixBadge, type MixBadgeTone, type MixBadgeTrack } from "@/lib/mix-badges";

export type FitSource = "bench" | "pool" | "recs";

export const FIT_SOURCE_LABELS: Record<FitSource, string> = { bench: "Bench", pool: "Pool", recs: "Recs engine" };

export interface FitCandidate extends MixBadgeTrack {
  spotify_id: string;
  title: string;
  artist: string;
  camelot: string | null;
  artwork_url: string | null;
  popularity?: number | null;
  duration_ms?: number | null;
  source: FitSource;
  /** Why the source suggested it (the engine's line, or Dig's reason). */
  reason?: string | null;
}

export type BpmDirection = "building" | "winding_down" | "holding";

export const DIRECTION_LABELS: Record<BpmDirection, string> = { building: "Building", winding_down: "Winding down", holding: "Holding" };

export interface RankedFit<T extends FitCandidate> {
  track: T;
  badge: MixBadge;
  key: KeyCompatibility;
  direction: BpmDirection;
}

/** A tempo change of at least this many BPM reads as a direction. */
const DIRECTION_BPM = 1;

export function bpmDirection(delta: number): BpmDirection {
  return delta >= DIRECTION_BPM ? "building" : delta <= -DIRECTION_BPM ? "winding_down" : "holding";
}

const TONE_RANK: Record<MixBadgeTone, number> = { good: 0, ok: 1, caution: 2, hard: 3 };
const SOURCE_RANK: Record<FitSource, number> = { bench: 0, pool: 1, recs: 2 };

export function rankFits<T extends FitCandidate>(
  last: MixBadgeTrack,
  candidates: readonly T[],
  {
    exclude = [],
    feedback = {},
    fireArtists = [],
    limit = 8,
  }: {
    exclude?: Iterable<string>;
    /** 🔥/🧊 by Spotify id (`lib/set-feedback.ts`): 🧊 tracks are dropped. */
    feedback?: Readonly<Record<string, "fire" | "ice">>;
    /** Artists of 🔥'd tracks, lifted within their tier. */
    fireArtists?: Iterable<string>;
    limit?: number;
  } = {}
): RankedFit<T>[] {
  const seen = new Set(exclude);
  const fire = new Set([...fireArtists].map((a) => a.toLowerCase()));
  const ranked = candidates.flatMap((track, index) => {
    if (!track.spotify_id || seen.has(track.spotify_id) || feedback[track.spotify_id] === "ice") return [];
    const badge = mixBadge(last, track);
    const key = keyCompatBetween(last, track);
    if (!badge || !key || badge.tone === "hard") return [];
    // Only a usable copy claims the id: a bench copy without BPM/key mustn't hide the recs engine's complete one.
    seen.add(track.spotify_id);
    return [{ track, badge, key, direction: bpmDirection(badge.bpmDelta), index, fire: fire.has(track.artist.toLowerCase()) ? 0 : 1 }];
  });
  return ranked
    .sort(
      (a, b) =>
        b.key.score - a.key.score ||
        TONE_RANK[a.badge.tone] - TONE_RANK[b.badge.tone] ||
        a.fire - b.fire ||
        Math.abs(a.badge.bpmDelta) - Math.abs(b.badge.bpmDelta) ||
        SOURCE_RANK[a.track.source] - SOURCE_RANK[b.track.source] ||
        a.index - b.index
    )
    .slice(0, limit)
    .map(({ track, badge, key, direction }) => ({ track, badge, key, direction }));
}
