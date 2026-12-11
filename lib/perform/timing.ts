/**
 * Perform mode's clocks, pure: the set's elapsed and remaining time and the
 * mix cue — when to start blending into up next.
 *
 * Track lengths are the planned ones: each track's `duration_ms` (what the
 * Set Planner and the auto-build plan with), or the planner's 6-minute
 * estimate (`DEFAULT_TRACK_MS`) when unknown. Played tracks count for as long
 * as they actually played (from their start to the next one's).
 *
 * The mix cue sits a blend's length before the end of the playing track. A
 * blend is a number of bars set by how hard the transition is (the mix
 * badge's tone, `lib/mix-badges.ts`): 32 bars for an easy blend, 16 for a
 * workable one, 8 when it needs planning, 4 for a hard one (a quick cut or
 * echo out), at the playing track's tempo, and never more than 40% of the
 * track. States: `wait` (start the mix in `ms`), `mix` (inside the blend
 * window; the track ends in `ms`), `over` (past the planned end by `ms`),
 * `end` (nothing up next; the track ends in `ms`).
 *
 * Used by Perform mode (`components/perform-mode/`). Key exports: `trackMs`,
 * `setClock`, `mixCue`, `blendBars`, `BLEND_BARS`, `formatDuration`,
 * `SetClock`, `MixCue`.
 */
import { mixBadge, type MixBadgeTone } from "@/lib/mix-badges";
import { DEFAULT_TRACK_MS } from "@/lib/plan/auto-build";
import type { PerformState, PerformTrack } from "@/lib/perform/state";
import type { SetlistTrack } from "@/lib/setlist";

export const trackMs = (track: { duration_ms?: number | null }) => (track.duration_ms && track.duration_ms > 0 ? track.duration_ms : DEFAULT_TRACK_MS);

export const BLEND_BARS: Record<MixBadgeTone | "unknown", number> = { good: 32, ok: 16, caution: 8, hard: 4, unknown: 16 };

/** A blend never takes more than this share of the outgoing track. */
const MAX_BLEND_SHARE = 0.4;

/** Tempo assumed for a track without one when counting bars. */
const FALLBACK_BPM = 124;

export interface SetClock {
  /** Since the first track started (0 before). */
  elapsedMs: number;
  /** Left of the playing track plus everything still to come (planned lengths). */
  remainingMs: number;
  /** `elapsedMs + remainingMs`. */
  totalMs: number;
  /** Share of the set behind us, 0–1. */
  progress: number;
  /** Into the playing track (0 before the set starts). */
  trackElapsedMs: number;
}

export function setClock(state: PerformState, at: number): SetClock {
  const { order, starts, endedAt } = state;
  const now = endedAt ?? at;
  const upcoming = order.slice(starts.length).reduce((sum, t) => sum + trackMs(t), 0);
  if (starts.length === 0) return { elapsedMs: 0, remainingMs: upcoming, totalMs: upcoming, progress: 0, trackElapsedMs: 0 };
  const elapsedMs = Math.max(0, now - starts[0]);
  const trackElapsedMs = Math.max(0, now - starts[starts.length - 1]);
  const remainingMs = endedAt != null ? 0 : Math.max(0, trackMs(order[starts.length - 1]) - trackElapsedMs) + upcoming;
  const totalMs = elapsedMs + remainingMs;
  return { elapsedMs, remainingMs, totalMs, progress: totalMs > 0 ? elapsedMs / totalMs : 1, trackElapsedMs };
}

export function blendBars(from: SetlistTrack, to: SetlistTrack | null): number {
  if (!to) return 0;
  return BLEND_BARS[mixBadge(from, to)?.tone ?? "unknown"];
}

export interface MixCue {
  state: "wait" | "mix" | "over" | "end";
  /** To the cue (`wait`), to the track's end (`mix`, `end`), or past it (`over`). */
  ms: number;
  /** Where the cue sits in the playing track, and the track's planned length. */
  cueAtMs: number;
  durationMs: number;
  /** Whole bars in the blend: the mix badge's count, or fewer when a short track caps the blend. */
  bars: number;
}

export function mixCue(playing: PerformTrack, upNext: PerformTrack | null, elapsedMs: number): MixCue {
  const durationMs = trackMs(playing);
  const barMs = (4 * 60_000) / (playing.bpm && playing.bpm > 0 ? playing.bpm : FALLBACK_BPM);
  const planned = blendBars(playing, upNext);
  const blendMs = Math.min(planned * barMs, durationMs * MAX_BLEND_SHARE);
  const bars = blendMs < planned * barMs ? Math.floor(blendMs / barMs) : planned;
  const cueAtMs = durationMs - blendMs;
  const base = { cueAtMs, durationMs, bars };
  if (elapsedMs > durationMs) return { state: "over", ms: elapsedMs - durationMs, ...base };
  if (!upNext) return { state: "end", ms: durationMs - elapsedMs, ...base };
  if (elapsedMs < cueAtMs) return { state: "wait", ms: cueAtMs - elapsedMs, ...base };
  return { state: "mix", ms: durationMs - elapsedMs, ...base };
}

/** "4:05", "1:02:03" (whole seconds, never negative). */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const [h, m, s] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
