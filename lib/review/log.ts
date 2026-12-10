/**
 * Reads a perform log back into what happened at the decks, pure: the plan,
 * the played sequence with when each track started and how long it ran, where
 * each played track came from (the plan, an off-plan pick or a guest
 * request), the skips and swaps, the requests taken and the crowd's taps per
 * track. Everything in `lib/review/` starts from a `SetLog`.
 *
 * The played sequence follows Perform mode's state machine
 * (`lib/perform/state.ts`): a track's running-order position never changes
 * once it has started, `track_started` at position p makes p now playing,
 * and `back` to position q un-starts everything after q (q keeps its first
 * start). So replaying the `track_started` / `back` events in time order
 * leaves exactly the tracks that were played, in order.
 *
 * Plan matching: a played track with an `off_plan` or `request_id` payload
 * came from outside the plan; any other is matched to the first unused plan
 * entry with the same `spotify_id` (a set can hold a track twice). One that
 * matches nothing (an older log, Chill mode's queue) counts as off-plan.
 * Skips and swaps carry the same payload, so a skipped request or off-plan
 * pick is never mistaken for a skipped plan entry.
 *
 * Works on stored events (ISO `at`) and on the browser's outbox (epoch ms),
 * so the review can be built from a log that never reached the server.
 *
 * Used by `lib/review/review.ts`, `lib/review/patterns.ts` and the review
 * routes. Key exports: `readSetLog`, `SetLog`, `PlayedTrack`, `PlayedSource`,
 * `LogEvent`, `TakenRequest`, `MovedTrack`.
 */
import type { TrackSnapshot } from "@/lib/perform/model";
import { trackMs } from "@/lib/perform/timing";
import { EMPTY_COUNTS, type ReactionCounts } from "@/lib/requests/model";
import { tallyReactions } from "@/lib/requests/reactions";

/** A perform-log event as stored (ISO `at`) or as the outbox keeps it (epoch ms). */
export interface LogEvent {
  type: string;
  at: string | number;
  position: number | null;
  from_position?: number | null;
  source?: string | null;
  spotify_id: string | null;
  track: TrackSnapshot | null;
  payload: Record<string, unknown> | null;
}

export type PlayedSource = "plan" | "off_plan" | "request";

export interface PlayedTrack {
  /** Running-order position (0-based) — also its place in the played sequence. */
  position: number;
  track: TrackSnapshot;
  /** Epoch ms it started. */
  at: number;
  /** Ms from the set's first track. */
  offset: number;
  /** How long it ran: until the next track started or the set ended; the last track of an open log gets its planned length. */
  ms: number;
  source: PlayedSource;
  /** The plan entry it was matched to; null for off-plan picks and requests. */
  plan_index: number | null;
  /** Where an off-plan pick came from (`pool`, `bench`, `recs`), when logged. */
  picked_from: string | null;
  /** The guest request it answered. */
  request: { id: string; guest: string | null } | null;
  /** Crowd taps while it played. */
  reactions: ReactionCounts;
}

export interface TakenRequest {
  id: string | null;
  guest: string | null;
  score: number | null;
  track: TrackSnapshot | null;
  /** Epoch ms the DJ accepted it. */
  at: number;
  /** Whether it got played before the set ended. */
  played: boolean;
}

export interface MovedTrack {
  track: TrackSnapshot | null;
  at: number;
  position: number | null;
  /** Where the track came from; a log without the payload says "plan". */
  source: PlayedSource;
}

export interface SetLog {
  plan: TrackSnapshot[];
  played: PlayedTrack[];
  /** Epoch ms of the first track, or null when nothing was played. */
  started_at: number | null;
  /** Epoch ms the set ended (its `session_ended`, else the session's end), or null while it's open. */
  ended_at: number | null;
  skipped: MovedTrack[];
  swapped: MovedTrack[];
  requests: TakenRequest[];
  /** Crowd taps over the whole set. */
  reactions: ReactionCounts;
}

const ms = (at: string | number | null | undefined): number | null => {
  if (at == null) return null;
  const value = typeof at === "number" ? at : Date.parse(at);
  return Number.isFinite(value) ? value : null;
};

const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/**
 * A logged track as a `TrackSnapshot`. Perform mode writes snapshots; other
 * writers of `perform_events` (e.g. the phases 10–18 track's venue seed) use
 * `title` / `camelot`, so those are read as aliases. Null when there's no id.
 */
export function readSnapshot(raw: unknown): TrackSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  const spotifyId = text(t.spotify_id);
  if (!spotifyId) return null;
  return {
    spotify_id: spotifyId,
    name: text(t.name) ?? text(t.title) ?? "",
    artist: text(t.artist) ?? "",
    image: text(t.image) ?? text(t.artwork_url),
    bpm: num(t.bpm),
    camelot_label: text(t.camelot_label) ?? text(t.camelot),
    duration_ms: num(t.duration_ms),
  };
}

/** Where a skipped or swapped track came from, by the payload Perform mode logs on every event. */
const movedFrom = (payload: Record<string, unknown> | null): PlayedSource =>
  text(payload?.request_id) ? "request" : text(payload?.off_plan) ? "off_plan" : "plan";

/** The set as it was played, from the session's plan snapshot and its events (any order). */
export function readSetLog(
  session: { plan?: readonly TrackSnapshot[] | null; ended_at?: string | number | null },
  rawEvents: readonly LogEvent[]
): SetLog {
  // A stored plan that isn't a list (an old or hand-edited row) reads as no plan rather than breaking the review.
  const plan = (Array.isArray(session.plan) ? session.plan : []).map(readSnapshot).filter((t): t is TrackSnapshot => t != null);
  const events = rawEvents.map((event) => (event.track ? { ...event, track: readSnapshot(event.track) } : event));
  const timed = events
    .map((event, i) => ({ event, at: ms(event.at), i }))
    .filter((e): e is { event: LogEvent; at: number; i: number } => e.at != null)
    .sort((a, b) => a.at - b.at || a.i - b.i);

  let starts: { event: LogEvent; at: number }[] = [];
  let endedAt: number | null = null;
  const skipped: MovedTrack[] = [];
  const swapped: MovedTrack[] = [];
  const accepted: Omit<TakenRequest, "played">[] = [];
  for (const { event, at } of timed) {
    switch (event.type) {
      case "track_started":
        if (event.track && event.position != null) starts = [...starts.slice(0, event.position), { event, at }];
        break;
      case "back":
        if (event.position != null) starts = starts.slice(0, event.position + 1);
        break;
      case "skipped":
        skipped.push({ track: event.track, at, position: event.position, source: movedFrom(event.payload) });
        break;
      case "swapped":
        swapped.push({ track: event.track, at, position: event.position, source: movedFrom(event.payload) });
        break;
      case "request_accepted": {
        const payload = event.payload ?? {};
        accepted.push({
          id: text(payload.request_id),
          guest: text(payload.guest),
          score: typeof payload.score === "number" ? payload.score : null,
          track: event.track,
          at,
        });
        break;
      }
      case "session_ended":
        endedAt ??= at;
        break;
    }
  }
  endedAt ??= ms(session.ended_at);

  const used = new Set<number>();
  const reactions = new Map(tallyReactions(events.map((e) => ({ ...e, payload: e.payload }))).map((r) => [r.position, r.counts]));
  const first = starts[0]?.at ?? null;
  const played: PlayedTrack[] = starts.map(({ event, at }, position) => {
    const payload = event.payload ?? {};
    const track = event.track!;
    const requestId = text(payload.request_id);
    const pickedFrom = text(payload.off_plan);
    let planIndex: number | null = null;
    if (!requestId && !pickedFrom) {
      const index = plan.findIndex((p, i) => !used.has(i) && p.spotify_id === track.spotify_id);
      if (index >= 0) {
        used.add(index);
        planIndex = index;
      }
    }
    const next = starts[position + 1]?.at ?? (endedAt != null && endedAt >= at ? endedAt : null);
    const request = requestId ? { id: requestId, guest: accepted.find((r) => r.id === requestId)?.guest ?? null } : null;
    return {
      position,
      track,
      at,
      offset: at - first!,
      ms: next != null ? next - at : trackMs(track),
      source: request ? "request" : planIndex == null ? "off_plan" : "plan",
      plan_index: planIndex,
      picked_from: pickedFrom,
      request,
      reactions: reactions.get(position) ?? { ...EMPTY_COUNTS },
    };
  });

  const playedRequests = new Set(played.flatMap((p) => (p.request ? [p.request.id] : [])));
  const total = played.reduce((sum, p) => ({ fire: sum.fire + p.reactions.fire, ice: sum.ice + p.reactions.ice, hands: sum.hands + p.reactions.hands }), { ...EMPTY_COUNTS });
  return {
    plan,
    played,
    started_at: first,
    ended_at: endedAt,
    skipped,
    swapped,
    requests: accepted.map((r) => ({ ...r, played: r.id != null && playedRequests.has(r.id) })),
    reactions: total,
  };
}
