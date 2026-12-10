/**
 * Live set intelligence for Perform mode, pure: the set laid out in time for
 * the colour-language arc (with "you are here"), how far the set's own peak
 * is, and live fatigue alerts.
 *
 * - `setTimeline`: each track's span in the set — played tracks as they
 *   actually played, the playing one at least to its planned end, the rest at
 *   their planned lengths (`lib/perform/timing.ts`) — its phase in the night
 *   (`arcPhases`, the planner's colour language: blue building, red peak,
 *   purple comedown, from `lib/arc-colors.ts`) and where "now" falls, 0–1.
 * - `setPeak`: the playing track's phase and the time until the set's first
 *   peak track still ahead (0 while one plays, null when none is left).
 * - `liveFatigue`: Phase 3's pacing alerts (`lib/plan/pacing.ts`) on the
 *   *played* sequence, each track counted for as long as it actually played,
 *   with peak energy judged against the whole set (so a warm-up is never its
 *   own peak). Only runs still going — ending at the playing track — are
 *   live; time alerts are left to the peak-hour countdown (`peak.ts`).
 *
 * Key exports: `setTimeline`, `setPeak`, `liveFatigue`, `TimelineTrack`,
 * `SetTimeline`.
 */
import { arcPhases, peakThreshold, PHASE_COLORS, type ArcPhase } from "@/lib/arc-colors";
import { pacingAlerts, type PacingAlert, type PacingThresholds } from "@/lib/plan/pacing";
import { playingIndex, type PerformState } from "@/lib/perform/state";
import { trackMs } from "@/lib/perform/timing";

export interface TimelineTrack {
  /** Ms from the set's start. */
  startMs: number;
  endMs: number;
  bpm: number | null;
  phase: ArcPhase;
  color: string;
}

export interface SetTimeline {
  tracks: TimelineTrack[];
  totalMs: number;
  /** Ms from the set's start to now (0 before it starts). */
  nowMs: number;
  /** `nowMs / totalMs`. */
  here: number;
}

export function setTimeline(state: PerformState, at: number): SetTimeline {
  const { order, starts } = state;
  const now = state.endedAt ?? at;
  const playing = playingIndex(state);
  const phases = arcPhases(order.map((t) => t.bpm));
  const origin = starts[0] ?? now;
  const nowMs = playing == null ? 0 : now - origin;
  let cursor = 0;
  const tracks = order.map((track, i): TimelineTrack => {
    let [startMs, endMs] = [cursor, cursor + trackMs(track)];
    if (playing != null && i < playing) [startMs, endMs] = [starts[i] - origin, starts[i + 1] - origin];
    else if (i === playing) [startMs, endMs] = [starts[i] - origin, Math.max(starts[i] - origin + trackMs(track), nowMs)];
    // Once the set has ended, the last played track ends now and nothing else is coming.
    if (state.endedAt != null && i === playing) endMs = nowMs;
    cursor = endMs;
    return { startMs, endMs, bpm: track.bpm, phase: phases[i], color: PHASE_COLORS[phases[i]] };
  });
  const totalMs = state.endedAt != null ? nowMs : Math.max(cursor, nowMs);
  return { tracks, totalMs, nowMs, here: totalMs > 0 ? Math.min(1, nowMs / totalMs) : 0 };
}

export function setPeak(state: PerformState, at: number): { phase: ArcPhase | null; peakInMs: number | null } {
  const playing = playingIndex(state);
  const timeline = setTimeline(state, at);
  const phase = playing != null ? timeline.tracks[playing].phase : null;
  const ahead = timeline.tracks.findIndex((t, i) => i >= (playing ?? 0) && t.phase === "peak");
  if (ahead < 0) return { phase, peakInMs: null };
  return { phase, peakInMs: ahead === playing ? 0 : Math.max(0, timeline.tracks[ahead].startMs - timeline.nowMs) };
}

export function liveFatigue(state: PerformState, at: number, thresholds: PacingThresholds): PacingAlert[] {
  const playing = playingIndex(state);
  if (playing == null) return [];
  const now = state.endedAt ?? at;
  const played = state.order.slice(0, playing + 1).map((track, i) => ({
    ...track,
    // At least 1 ms: pacing counts a missing (0) length as the 6-minute estimate.
    duration_ms: Math.max(1, (i < playing ? state.starts[i + 1] : now) - state.starts[i]),
  }));
  const peakFrom = peakThreshold(state.order.map((t) => t.bpm));
  return pacingAlerts(played, { thresholds, peakFrom, trailing: true }).filter((alert) => alert.kind !== "time" && alert.to === playing);
}
