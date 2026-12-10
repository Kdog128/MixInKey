/**
 * How well a guest request fits, pure: scored against what's playing now
 * and against the rest of the set, and the best place to slot it in.
 *
 * - `bestSlot(order, from, track)` — where in what's still to come (`order`
 *   positions `from` … `order.length`, inserting before that position) the
 *   track costs the set least: the transitions it adds (from the track
 *   before, into the track after) minus the one it replaces, each measured
 *   by Phase 3's `transitionCost` (the multi-factor mix badge's tone + key
 *   distance + tempo jump), plus `WAIT_COST` per track the guest waits.
 *   Ties go to the earliest slot. Works on any running order: Perform mode's
 *   (`from` = up next) and Chill mode's queue.
 * - `scoreRequest(order, from, track)` — 0–100 from how it mixes out of now
 *   playing (`NOW_WEIGHT`) and how cheaply it fits at its best slot, with
 *   the mix badges either side and a verdict for the DJ's queue: fits now
 *   (a good/ok badge out of now playing), fits later (its best slot adds at
 *   most `LATER_COST`), tricky, or no BPM/key.
 *
 * Not a recommendation engine: it only orders what guests asked for.
 * Used by the DJ's request queue (`components/requests/`) and Chill mode.
 * Key exports: `bestSlot`, `scoreRequest`, `RequestFit`, `SlotFit`,
 * `RequestVerdict`, `VERDICT_LABELS`, `WAIT_COST`, `LATER_COST`.
 */
import { mixBadge, type MixBadge, type MixBadgeTrack } from "@/lib/mix-badges";
import { transitionCost, UNKNOWN_TRANSITION_COST } from "@/lib/plan/transition";

/** Cost of making the guest wait one more track (a Smooth Mix two tracks later beats a Subtle Shift now only if it's clearly better). */
export const WAIT_COST = 0.08;

/** Share of the score from mixing out of now playing; the rest is the best slot's fit. */
export const NOW_WEIGHT = 0.4;

/** A best slot adding at most this much (an Energy Push plus a few tracks' wait) still "fits later". */
export const LATER_COST = 0.6;

/** Transition cost that scores 0 (a clash with a big tempo jump is about 2.4). */
const WORST_COST = 2;

export interface SlotFit {
  /** Position in the running order the track goes in at (it goes before whatever is there now). */
  position: number;
  /** How many tracks play before it (0 = up next). */
  wait: number;
  /** Track before → the request; null at the very start. */
  into: MixBadge | null;
  /** The request → the track after; null at the end. */
  out: MixBadge | null;
  /** What it adds to the set's transition cost (can be negative: it bridges a rough mix). */
  cost: number;
}

export type RequestVerdict = "fits_now" | "fits_later" | "tricky" | "unknown";

export const VERDICT_LABELS: Record<RequestVerdict, string> = {
  fits_now: "Fits now",
  fits_later: "Fits later",
  tricky: "Tricky",
  unknown: "No BPM/key",
};

export interface RequestFit {
  /** 0–100. */
  score: number;
  verdict: RequestVerdict;
  /** Now playing → the request; null before the set starts or without readings. */
  now: MixBadge | null;
  slot: SlotFit;
}

const hasReading = (track: MixBadgeTrack) => track.bpm != null && Boolean(track.camelot || track.camelot_label || track.musical_key);

export function bestSlot<T extends MixBadgeTrack>(order: readonly T[], from: number, track: MixBadgeTrack): SlotFit {
  const start = Math.max(0, Math.min(from, order.length));
  let best: SlotFit | null = null;
  for (let position = start; position <= order.length; position++) {
    const before = position > 0 ? order[position - 1] : null;
    const after = order[position] ?? null;
    const added = (before ? transitionCost(before, track) : 0) + (after ? transitionCost(track, after) : 0) - (before && after ? transitionCost(before, after) : 0);
    const cost = Math.round((added + WAIT_COST * (position - start)) * 1000) / 1000;
    if (!best || cost < best.cost) {
      best = { position, wait: position - start, into: before ? mixBadge(before, track) : null, out: after ? mixBadge(track, after) : null, cost };
    }
  }
  return best!;
}

const toScore = (cost: number) => 100 * (1 - Math.min(Math.max(cost, 0), WORST_COST) / WORST_COST);

/**
 * `order` is the running order and `from` the first position the request may
 * take (up next); now playing is `order[from - 1]` when `from > 0`.
 */
export function scoreRequest<T extends MixBadgeTrack>(order: readonly T[], from: number, track: MixBadgeTrack): RequestFit {
  const slot = bestSlot(order, from, track);
  const playing = from > 0 ? (order[from - 1] ?? null) : null;
  const now = playing ? mixBadge(playing, track) : null;
  if (!hasReading(track)) return { score: Math.round(toScore(UNKNOWN_TRANSITION_COST)), verdict: "unknown", now, slot };
  const nowCost = playing ? transitionCost(playing, track) : slot.cost;
  // The slot's cost already counts the waiting; a cheap slot that bridges a rough mix scores full marks.
  const score = Math.round(NOW_WEIGHT * toScore(nowCost) + (1 - NOW_WEIGHT) * toScore(slot.cost));
  const smooth = now != null && (now.tone === "good" || now.tone === "ok");
  const verdict: RequestVerdict = smooth || (!playing && slot.wait === 0 && slot.cost <= LATER_COST) ? "fits_now" : slot.cost <= LATER_COST ? "fits_later" : "tricky";
  return { score, verdict, now, slot };
}
