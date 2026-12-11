/**
 * Perform mode's set state, pure: the running order (the plan with every
 * swap, skip and off-plan pick applied), when each played track started, and
 * the perform-log events (`lib/perform/model.ts`) each step emits.
 *
 * The running order is always played tracks, then now playing, then what's
 * still to come: `order[0 .. starts.length - 1]` have been played (the last
 * of them is playing) and `order[starts.length]` is up next. Skipped tracks
 * leave the order (into `skipped`); off-plan picks go in as up next. So a
 * position never changes once a track has started, and the played sequence
 * is simply the front of the order.
 *
 * Steps (`PerformAction`):
 * - `next` — up next starts (the first `next` starts the set and the
 *   session). Logs `track_started` (+ `session_started` the first time).
 * - `back` — undoes the last advance: the previous track is playing again
 *   from when it started. Logs `back`.
 * - `swap` — up next and the track after it change places. Logs `swapped`.
 * - `play_next` — a later track becomes up next. Logs `swapped`.
 * - `skip` — up next leaves the set. Logs `skipped`.
 * - `go_to` — now playing jumps to a position (the controller's live-deck
 *   inference, or the Live sync panel's own Back/Next): a step forward is a
 *   `next`, further forward skips the tracks in between, backwards is `back`.
 * - `off_plan` — a track from outside the plan becomes up next. Logs `off_plan`.
 * - `queue` — a track joins the end of the running order (Chill mode's
 *   rolling recommendations, `lib/chill/queue.ts`). Logs `queued`.
 * - `request` — a guest request the DJ accepted goes in at a position from
 *   up next on (its best slot, `lib/requests/score.ts`). Logs
 *   `request_accepted` with the request id, its score and the guest's name.
 * - `end` — the set is over. Logs `session_ended`.
 *
 * A step that can't apply (Back on the first track, Swap with one track
 * left, anything after `end`) returns the same state and no events.
 *
 * Used by `lib/perform/use-perform-session.ts`. Key exports: `perform`,
 * `initialPerformState`, `toPerformTrack`, `requestStep`, `playingIndex`, `upNextIndex`, `runningOrderMark`,
 * `PerformState`, `PerformTrack`, `PerformAction`, `StepContext`.
 */
import { snapshotTrack, type PerformEventType, type PerformLogEvent, type PerformSource } from "@/lib/perform/model";
import type { FitSource } from "@/lib/plan/fits";
import type { SetlistTrack } from "@/lib/setlist";

export interface PerformTrack extends SetlistTrack {
  /** Unique within the session (a set can hold a track twice). */
  key: string;
  /** Where an off-plan pick came from; null for planned tracks. */
  off_plan: { source: FitSource; reason: string | null } | null;
  /** The guest request it came from (Phase 5c); absent for everything else. */
  request?: { id: string; guest: string | null } | null;
}

export interface PerformState {
  /** Played, now playing, then still to come. */
  order: PerformTrack[];
  /** Epoch ms each played track started; the last one is now playing. */
  starts: number[];
  /** Planned tracks passed over, in the order they were skipped. */
  skipped: PerformTrack[];
  /** Epoch ms the set ended, or null while it runs. */
  endedAt: number | null;
}

export type PerformAction =
  | { type: "next" }
  | { type: "back" }
  | { type: "swap" }
  | { type: "skip" }
  | { type: "play_next"; position: number }
  | { type: "go_to"; position: number }
  | { type: "off_plan"; track: PerformTrack }
  | { type: "queue"; track: PerformTrack }
  | { type: "request"; track: PerformTrack & { request: { id: string; guest: string | null } }; position: number; score: number | null }
  | { type: "end" };

export interface StepContext {
  /** Epoch ms of the step. */
  at: number;
  /** New event id (a uuid). */
  newId: () => string;
  source?: PerformSource;
  /** The controller's deck and confidence, for steps it drove. */
  deck?: number | null;
  confidence?: number | null;
}

export type StepResult = { state: PerformState; events: PerformLogEvent[] };

export const toPerformTrack = (track: SetlistTrack, key: string, off_plan: PerformTrack["off_plan"] = null): PerformTrack => ({
  ...track,
  key,
  off_plan,
});

/** The `request` step for an accepted guest request: in at its best slot (`fit` from `scoreRequest`), logged with its score. */
export function requestStep(
  request: { id: string; guest_name: string | null; track: Omit<SetlistTrack, "position"> },
  fit: { score: number; slot: { position: number } }
): Extract<PerformAction, { type: "request" }> {
  const track = { ...toPerformTrack({ ...request.track, position: 0 }, `request:${request.id}`), request: { id: request.id, guest: request.guest_name } };
  return { type: "request", track, position: fit.slot.position, score: fit.score };
}

export function initialPerformState(tracks: readonly SetlistTrack[]): PerformState {
  return { order: tracks.map((track, i) => toPerformTrack(track, `plan-${i}`)), starts: [], skipped: [], endedAt: null };
}

/** Position playing, or null before the set starts. */
export const playingIndex = (state: PerformState): number | null => (state.starts.length > 0 ? state.starts.length - 1 : null);

/** Position up next, or null when nothing is left. */
export const upNextIndex = (state: PerformState): number | null => (state.starts.length < state.order.length ? state.starts.length : null);

function logEvent(
  ctx: StepContext,
  type: PerformEventType,
  { position = null, from = null, track = null, payload = {} }: { position?: number | null; from?: number | null; track?: PerformTrack | null; payload?: Record<string, unknown> }
): PerformLogEvent {
  return {
    id: ctx.newId(),
    type,
    at: ctx.at,
    position,
    from_position: from,
    deck: ctx.deck ?? null,
    source: ctx.source ?? "manual",
    confidence: ctx.confidence ?? null,
    spotify_id: track?.spotify_id || null,
    track: track ? snapshotTrack(track) : null,
    payload: { ...payload, ...(track?.off_plan && { off_plan: track.off_plan.source }), ...(track?.request && { request_id: track.request.id }) },
  };
}

const unchanged = (state: PerformState): StepResult => ({ state, events: [] });

function next(state: PerformState, ctx: StepContext): StepResult {
  const position = upNextIndex(state);
  if (position == null) return unchanged(state);
  const track = state.order[position];
  const events = [
    ...(position === 0 ? [logEvent(ctx, "session_started", { payload: { tracks: state.order.length } })] : []),
    logEvent(ctx, "track_started", { position, from: playingIndex(state), track }),
  ];
  return { state: { ...state, starts: [...state.starts, ctx.at] }, events };
}

function backTo(state: PerformState, position: number, ctx: StepContext): StepResult {
  const playing = playingIndex(state);
  if (playing == null || position < 0 || position >= playing) return unchanged(state);
  return {
    state: { ...state, starts: state.starts.slice(0, position + 1) },
    events: [logEvent(ctx, "back", { position, from: playing, track: state.order[position] })],
  };
}

/** Moves `from` into the up-next slot; logs it as a swap with the track it displaced. */
function moveToUpNext(state: PerformState, from: number, ctx: StepContext, payload: Record<string, unknown> = {}): StepResult {
  const slot = upNextIndex(state);
  if (slot == null || from <= slot || from >= state.order.length) return unchanged(state);
  const order = [...state.order];
  const [moved] = order.splice(from, 1);
  const displaced = order[slot];
  order.splice(slot, 0, moved);
  return {
    state: { ...state, order },
    events: [logEvent(ctx, "swapped", { position: slot, from, track: moved, payload: { ...payload, displaced: snapshotTrack(displaced) } })],
  };
}

function skipUpNext(state: PerformState, ctx: StepContext): StepResult {
  const slot = upNextIndex(state);
  if (slot == null) return unchanged(state);
  const order = [...state.order];
  const [track] = order.splice(slot, 1);
  return { state: { ...state, order, skipped: [...state.skipped, track] }, events: [logEvent(ctx, "skipped", { position: slot, track })] };
}

function goTo(state: PerformState, position: number, ctx: StepContext): StepResult {
  const playing = playingIndex(state);
  if (position === playing || position < 0 || position >= state.order.length) return unchanged(state);
  if (playing != null && position < playing) return backTo(state, position, ctx);
  let current = state;
  const events: PerformLogEvent[] = [];
  // Each skip pulls the target one place closer to the up-next slot.
  for (let gap = position - state.starts.length; gap > 0; gap -= 1) {
    const skipped = skipUpNext(current, ctx);
    current = skipped.state;
    events.push(...skipped.events);
  }
  const advanced = next(current, ctx);
  return { state: advanced.state, events: [...events, ...advanced.events] };
}

function offPlan(state: PerformState, track: PerformTrack, ctx: StepContext): StepResult {
  const slot = state.starts.length;
  const order = [...state.order];
  order.splice(slot, 0, track);
  return {
    state: { ...state, order },
    events: [logEvent(ctx, "off_plan", { position: slot, track, payload: { reason: track.off_plan?.reason ?? null } })],
  };
}

function queue(state: PerformState, track: PerformTrack, ctx: StepContext): StepResult {
  const position = state.order.length;
  return {
    state: { ...state, order: [...state.order, track] },
    events: [logEvent(ctx, "queued", { position, track, payload: { reason: track.off_plan?.reason ?? null } })],
  };
}

function acceptRequest(state: PerformState, action: Extract<PerformAction, { type: "request" }>, ctx: StepContext): StepResult {
  const position = Math.min(Math.max(action.position, state.starts.length), state.order.length);
  const order = [...state.order];
  order.splice(position, 0, action.track);
  const { id, guest } = action.track.request;
  return {
    state: { ...state, order },
    events: [logEvent(ctx, "request_accepted", { position, track: action.track, payload: { request_id: id, score: action.score, guest } })],
  };
}

function end(state: PerformState, ctx: StepContext): StepResult {
  if (state.starts.length === 0) return unchanged(state);
  const payload = {
    played: state.starts.length,
    skipped: state.skipped.length,
    off_plan: state.order.slice(0, state.starts.length).filter((t) => t.off_plan).length,
    requests: state.order.slice(0, state.starts.length).filter((t) => t.request).length,
    unplayed: state.order.length - state.starts.length,
  };
  return { state: { ...state, endedAt: ctx.at }, events: [logEvent(ctx, "session_ended", { payload })] };
}

export function perform(state: PerformState, action: PerformAction, ctx: StepContext): StepResult {
  if (state.endedAt != null) return unchanged(state);
  switch (action.type) {
    case "next":
      return next(state, ctx);
    case "back": {
      const playing = playingIndex(state);
      return playing == null ? unchanged(state) : backTo(state, playing - 1, ctx);
    }
    case "swap":
      return state.starts.length + 1 < state.order.length ? moveToUpNext(state, state.starts.length + 1, ctx) : unchanged(state);
    case "play_next":
      return moveToUpNext(state, action.position, ctx);
    case "skip":
      return skipUpNext(state, ctx);
    case "go_to":
      return goTo(state, action.position, ctx);
    case "off_plan":
      return playingIndex(state) == null ? unchanged(state) : offPlan(state, action.track, ctx);
    case "queue":
      return playingIndex(state) == null ? unchanged(state) : queue(state, action.track, ctx);
    case "request":
      return playingIndex(state) == null ? unchanged(state) : acceptRequest(state, action, ctx);
    case "end":
      return end(state, ctx);
  }
}

/**
 * How the running order marks a track: "Playing" and "Next" only while the
 * set is going, "Played" for what came before the playing track (in an ended
 * set, everything up to the last track started), else nothing.
 */
export function runningOrderMark(state: PerformState, position: number): "Playing" | "Next" | "Played" | null {
  const playing = playingIndex(state);
  const going = playing != null && state.endedAt == null;
  if (going && position === playing) return "Playing";
  if (going && position === upNextIndex(state)) return "Next";
  return playing != null && (position < playing || (!going && position === playing)) ? "Played" : null;
}
