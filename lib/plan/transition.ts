/**
 * How good a transition is, as one number: the shared measure behind Plan's
 * auto-build (`auto-build.ts`), gap filling (`gap-fill.ts`), "Tracks that
 * would fit your set" (`fits.ts`) and the pacing fixes (`pacing.ts`). Pure.
 *
 * `transitionCost(a, b)` = tone of the multi-factor mix badge
 * (`lib/mix-badges.ts`: good 0, ok 0.35, caution 0.7, hard 1.5)
 * + 0.5 × the key distance ((100 − Camelot score) / 100: same key 0, a clash 0.43)
 * + 0.5 × the tempo jump (|Δ BPM| / 12, capped at 1).
 * So a same-key, same-tempo blend costs 0 and a clash with a 12 BPM jump about
 * 2.4. A pair missing a BPM or key costs `UNKNOWN_TRANSITION_COST` (0.8): an
 * unknown is riskier than a workable mix but better than a known clash.
 *
 * `isRoughTransition(a, b)` is what the planner offers to fix: a Hard
 * Transition badge (red) or keys that clash on the wheel.
 *
 * Key exports: `transitionCost`, `isRoughTransition`, `TONE_COST`,
 * `UNKNOWN_TRANSITION_COST`.
 */
import { keyCompatBetween, mixBadge, type MixBadgeTone, type MixBadgeTrack } from "@/lib/mix-badges";

export const TONE_COST: Record<MixBadgeTone, number> = { good: 0, ok: 0.35, caution: 0.7, hard: 1.5 };

export const UNKNOWN_TRANSITION_COST = 0.8;

/** BPM jump at which the tempo part of the cost is full. */
const FULL_BPM_JUMP = 12;

export function transitionCost(a: MixBadgeTrack, b: MixBadgeTrack): number {
  const badge = mixBadge(a, b);
  const key = keyCompatBetween(a, b);
  if (!badge || !key) return UNKNOWN_TRANSITION_COST;
  return TONE_COST[badge.tone] + (0.5 * (100 - key.score)) / 100 + (0.5 * Math.min(Math.abs(badge.bpmDelta), FULL_BPM_JUMP)) / FULL_BPM_JUMP;
}

/** A transition worth fixing: a Hard Transition badge or clashing keys (false when either side lacks a BPM or key). */
export function isRoughTransition(a: MixBadgeTrack, b: MixBadgeTrack): boolean {
  const badge = mixBadge(a, b);
  return badge != null && (badge.tone === "hard" || badge.keyRelation === "clash");
}
