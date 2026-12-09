/**
 * Chill mode's queue, pure: the running order of `lib/perform/state.ts`
 * (played, now playing, then what's queued) with rolling recommendations
 * that keep it harmonically compatible while nobody is mixing.
 *
 * - `queuedCount(state)` — tracks still to come after now playing.
 * - `fitsNow(state, candidates)` — the best candidates to follow what's
 *   playing (Phase 3's `rankFits`: Perfect Match first, the mix badge's
 *   tone, the smallest tempo change; Hard Transitions, 🧊'd tracks and
 *   anything already played, queued or skipped left out). Shown with their
 *   badges; "Play next" puts one in as up next (the `off_plan` step).
 * - `refill(state, candidates, ctx)` — while fewer than `ROLLING_AHEAD`
 *   tracks are queued, appends the best fit after the queue's last track
 *   (the `queue` step, logged `queued`), each pick ranked from the one
 *   before it, so every queued blend stays compatible with what will be
 *   playing then. Stops when nothing fits.
 * - `chillTrack(fit)` — a candidate as a queue entry (`PerformTrack`), with
 *   where it came from and why.
 * - `acceptRequestStep(state, request)` — an accepted guest request as the
 *   `request` step: in at its best slot in the queue (`scoreRequest` from
 *   `lib/requests/score.ts`, against now playing and what's queued), with its
 *   score; logged `request_accepted`.
 *
 * Not a recommendation engine: candidates come from the gig's pool and
 * bench and the recs engine (`lib/chill/candidates.ts`); this only orders
 * and picks among them. Used by `lib/chill/use-chill-session.ts` and Chill
 * mode (`components/chill-mode/`). Key exports: `ROLLING_AHEAD`,
 * `queuedCount`, `fitsNow`, `refill`, `chillTrack`, `acceptRequestStep`,
 * `playedIds`.
 */
import { perform, playingIndex, toPerformTrack, type PerformAction, type PerformState, type PerformTrack, type StepContext, type StepResult } from "@/lib/perform/state";
import { rowFromFit } from "@/lib/plan/client";
import { rankFits, type FitCandidate, type RankedFit } from "@/lib/plan/fits";
import type { GuestRequest } from "@/lib/requests/model";
import { scoreRequest } from "@/lib/requests/score";

/** Tracks kept queued after now playing (about a minute and a half of previews). */
export const ROLLING_AHEAD = 3;

type Feedback = Readonly<Record<string, "fire" | "ice">>;

export function queuedCount(state: PerformState): number {
  return Math.max(0, state.order.length - state.starts.length);
}

/** Every Spotify id the session has played, queued or skipped: a party never hears a track twice. */
export function playedIds(state: PerformState): string[] {
  return [...state.order, ...state.skipped].map((t) => t.spotify_id).filter(Boolean);
}

export function chillTrack(fit: FitCandidate): PerformTrack {
  return toPerformTrack(rowFromFit(fit), `rec:${fit.spotify_id}`, { source: fit.source, reason: fit.reason ?? null });
}

/** The best candidates to follow now playing, or [] before anything plays. */
export function fitsNow<T extends FitCandidate>(state: PerformState, candidates: readonly T[], { feedback = {}, limit = 4 }: { feedback?: Feedback; limit?: number } = {}): RankedFit<T>[] {
  const playing = playingIndex(state);
  if (playing == null || state.endedAt != null) return [];
  return rankFits(state.order[playing], candidates, { exclude: playedIds(state), feedback, limit });
}

export function refill(
  state: PerformState,
  candidates: readonly FitCandidate[],
  ctx: StepContext,
  { ahead = ROLLING_AHEAD, feedback = {} }: { ahead?: number; feedback?: Feedback } = {}
): StepResult {
  let current = state;
  const events: StepResult["events"] = [];
  while (playingIndex(current) != null && current.endedAt == null && queuedCount(current) < ahead) {
    const [best] = rankFits(current.order[current.order.length - 1], candidates, { exclude: playedIds(current), feedback, limit: 1 });
    if (!best) break;
    const step = perform(current, { type: "queue", track: chillTrack(best.track) }, { ...ctx, source: "auto" });
    current = step.state;
    events.push(...step.events);
  }
  return { state: current, events };
}

/** The `request` step for an accepted guest request: its best slot from up next on, and its score. */
export function acceptRequestStep(state: PerformState, request: Pick<GuestRequest, "id" | "guest_name" | "track">): Extract<PerformAction, { type: "request" }> {
  const fit = scoreRequest(state.order, state.starts.length, request.track);
  const track = { ...toPerformTrack({ ...request.track, position: 0 }, `request:${request.id}`), request: { id: request.id, guest: request.guest_name } };
  return { type: "request", track, position: fit.slot.position, score: fit.score };
}
