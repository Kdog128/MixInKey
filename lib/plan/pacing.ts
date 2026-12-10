/**
 * Fatigue and pacing alerts for a set (Product Spec Stage 3), pure, so the
 * Set Planner shows them as quiet chips and Perform mode (Phase 5) can reuse
 * the same alerts live.
 *
 * - **Set fatigue:** more than `peakMinutes` (15) of peak-energy tracks in a
 *   row. "Peak energy" is the Energy Arc's own definition
 *   (`peakThreshold` in `lib/arc-colors.ts`: within the top quarter of the
 *   set's BPM range).
 * - **BPM fatigue:** more than `bpmMinutes` (30) inside ±`bpmWindow` (2) BPM,
 *   i.e. a run whose tempos span at most 2 × `bpmWindow`.
 * - **Key fatigue:** more than `keyMinutes` (25) in one area of the wheel: a
 *   run whose Camelot numbers sit within `keySpan` (1) step of each other
 *   (e.g. only 8A/8B/9A/9B).
 * - **Time awareness:** with the gig's start, end and peak times (venue
 *   clock, `HH:MM`, an end before the start runs past midnight), where the
 *   set's peak lands on the clock (the middle of the arc's peak phase, the set
 *   starting at the gig's start) against the planned peak hour, within
 *   `peakToleranceMinutes` (20); and whether the set runs past the end.
 *
 * Runs break at a track missing the reading they need; durations come from
 * the tracks (6 minutes when unknown, the planner's estimate). Each alert has
 * one suggested fix (`PacingFix`): move a contrasting track from elsewhere in
 * the set into the run (`move`, chosen for the smoothest transitions after the
 * move), or when the set has none, look for one in the pool/bench/recs
 * (`gap_fill` at a slot); a misplaced peak gets `reorder` (auto-build the same
 * tracks with the peak at `peakAt`, see `peakCurve` in `auto-build.ts`); an
 * overrun gets `jump` to the first track past the end.
 *
 * Thresholds are the DJ's (`parseThresholds` reads the stored JSON, clamping
 * every value to a sane range). Used by `components/plan/pacing-alerts.tsx`,
 * and live in Perform mode on the played tracks (`lib/perform/intel.ts`,
 * which passes the whole set's `peakFrom` so a warm-up isn't its own peak).
 * Key exports: `pacingAlerts`, `PacingAlert`, `PacingFix`, `PacingKind`,
 * `PacingThresholds`, `DEFAULT_THRESHOLDS`, `THRESHOLD_LIMITS`,
 * `parseThresholds`, `GigTiming`, `PacingTrack`, `clockMinutes`,
 * `formatClock`.
 */
import { arcPhases, peakThreshold } from "@/lib/arc-colors";
import { parseMusicalKeyString } from "@/lib/camelot";
import type { MixBadgeTrack } from "@/lib/mix-badges";
import { DEFAULT_TRACK_MS } from "@/lib/plan/auto-build";
import { transitionCost } from "@/lib/plan/transition";

export interface PacingTrack extends MixBadgeTrack {
  name: string;
  duration_ms?: number | null;
}

export interface PacingThresholds {
  /** Set fatigue: minutes of peak-energy tracks in a row. */
  peakMinutes: number;
  /** BPM fatigue: minutes within ±`bpmWindow`. */
  bpmMinutes: number;
  bpmWindow: number;
  /** Key fatigue: minutes within `keySpan` steps of the wheel. */
  keyMinutes: number;
  keySpan: number;
  /** Time awareness: how far (minutes) the peak may land from the planned peak hour. */
  peakToleranceMinutes: number;
}

export const DEFAULT_THRESHOLDS: PacingThresholds = {
  peakMinutes: 15,
  bpmMinutes: 30,
  bpmWindow: 2,
  keyMinutes: 25,
  keySpan: 1,
  peakToleranceMinutes: 20,
};

/** Allowed range and step for each threshold (the settings popover uses them too). */
export const THRESHOLD_LIMITS: Record<keyof PacingThresholds, { min: number; max: number; step: number }> = {
  peakMinutes: { min: 5, max: 60, step: 5 },
  bpmMinutes: { min: 10, max: 90, step: 5 },
  bpmWindow: { min: 1, max: 5, step: 1 },
  keyMinutes: { min: 10, max: 90, step: 5 },
  keySpan: { min: 0, max: 3, step: 1 },
  peakToleranceMinutes: { min: 5, max: 60, step: 5 },
};

/** Stored thresholds (any shape) as valid thresholds: unknown keys dropped, numbers clamped and stepped, gaps defaulted. */
export function parseThresholds(raw: unknown): PacingThresholds {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const result = { ...DEFAULT_THRESHOLDS };
  for (const key of Object.keys(DEFAULT_THRESHOLDS) as (keyof PacingThresholds)[]) {
    const value = source[key];
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    const { min, max, step } = THRESHOLD_LIMITS[key];
    result[key] = Math.min(max, Math.max(min, Math.round(value / step) * step));
  }
  return result;
}

export interface GigTiming {
  start_time: string | null;
  end_time: string | null;
  peak_time: string | null;
}

export type PacingKind = "set" | "bpm" | "key" | "time";

export type PacingFix =
  | { kind: "move"; label: string; from: number; to: number }
  | { kind: "gap_fill"; label: string; index: number }
  | { kind: "reorder"; label: string; peakAt: number }
  | { kind: "jump"; label: string; index: number };

export interface PacingAlert {
  id: string;
  kind: PacingKind;
  /** warn: worth fixing; ok: a reassuring reading (the peak is on time). */
  severity: "warn" | "ok";
  title: string;
  detail: string;
  /** Track indices the alert covers (inclusive). */
  from: number;
  to: number;
  fix: PacingFix | null;
  /**
   * What a track must be to break the run (a breather, a tempo change, a key
   * change): the gap-fill panel filters pool/bench/recs candidates with it
   * for a `gap_fill` fix. Null for time alerts.
   */
  contrast: ((track: MixBadgeTrack) => boolean) | null;
}

const trackMinutes = (track: PacingTrack) => (track.duration_ms && track.duration_ms > 0 ? track.duration_ms : DEFAULT_TRACK_MS) / 60_000;

/** "22:30" → minutes after midnight; null when unreadable. */
export function clockMinutes(hhmm: string | null | undefined): number | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(hhmm ?? "");
  if (!match) return null;
  const [h, m] = [Number(match[1]), Number(match[2])];
  return h < 24 && m < 60 ? h * 60 + m : null;
}

/** Minutes after midnight (any number, wraps) → "00:30". */
export function formatClock(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function keyNumber(track: MixBadgeTrack): number | null {
  const label = track.camelot_label ?? (typeof track.camelot === "string" ? track.camelot : track.camelot?.label) ?? track.musical_key ?? "";
  return parseMusicalKeyString(label)?.number ?? null;
}

/** Smallest arc of the 12-step wheel holding every number (0 when all equal). */
function wheelSpan(numbers: number[]): number {
  const unique = [...new Set(numbers)].sort((a, b) => a - b);
  if (unique.length <= 1) return 0;
  const gaps = unique.map((n, i) => ((unique[(i + 1) % unique.length] - n + 12) % 12) || 12);
  return 12 - Math.max(...gaps);
}

/**
 * Maximal runs [from, to] of consecutive tracks whose readings all pass
 * `fits(readings)`, longer than `minutes`, without overlap. A null reading
 * breaks a run. With `trailing`, the run ending at the last track is the
 * longest qualifying one, even where it overlaps an earlier run (Perform mode
 * asks "how long has what's playing now been part of a run?").
 */
function longRuns<R>(tracks: readonly PacingTrack[], read: (t: PacingTrack) => R | null, fits: (readings: R[]) => boolean, minutes: number, trailing = false) {
  const runs: { from: number; to: number; minutes: number }[] = [];
  let from = 0;
  while (from < tracks.length) {
    if (read(tracks[from]) == null) {
      from += 1;
      continue;
    }
    let to = from;
    const readings = [read(tracks[from]) as R];
    while (to + 1 < tracks.length) {
      const next = read(tracks[to + 1]);
      if (next == null || !fits([...readings, next])) break;
      readings.push(next);
      to += 1;
    }
    const length = tracks.slice(from, to + 1).reduce((sum, t) => sum + trackMinutes(t), 0);
    if (length > minutes + 1e-9) {
      runs.push({ from, to, minutes: length });
      from = to + 1;
    } else {
      from += 1;
    }
  }
  const last = tracks.length - 1;
  if (trailing && last >= 0 && read(tracks[last]) != null) {
    let start = last;
    const readings = [read(tracks[last]) as R];
    while (start > 0) {
      const previous = read(tracks[start - 1]);
      if (previous == null || !fits([previous, ...readings])) break;
      readings.unshift(previous);
      start -= 1;
    }
    const length = tracks.slice(start, last + 1).reduce((sum, t) => sum + trackMinutes(t), 0);
    // The forward scan may already end a run at the last track, but start it later (after an earlier run took the overlap).
    const existing = runs.findIndex((run) => run.to === last);
    if (length > minutes + 1e-9 && (existing === -1 || length > runs[existing].minutes + 1e-9)) {
      const run = { from: start, to: last, minutes: length };
      if (existing === -1) runs.push(run);
      else runs[existing] = run;
    }
  }
  return runs;
}

const transitionsTotal = (tracks: readonly PacingTrack[]) =>
  tracks.slice(1).reduce((sum, t, i) => sum + transitionCost(tracks[i], t), 0);

/**
 * The best track from outside `from..to` that passes `contrast`, moved into
 * the middle of the run: the one leaving the smoothest set (lowest total
 * transition cost after the move). Null when no track qualifies.
 */
function contrastMove(tracks: readonly PacingTrack[], from: number, to: number, contrast: (t: MixBadgeTrack) => boolean) {
  const mid = from + Math.ceil((to - from + 1) / 2);
  let best: { from: number; to: number; cost: number } | null = null;
  tracks.forEach((track, i) => {
    if ((i >= from && i <= to) || !contrast(track)) return;
    const target = i < mid ? mid - 1 : mid;
    const next = [...tracks];
    next.splice(target, 0, ...next.splice(i, 1));
    const cost = transitionsTotal(next);
    if (!best || cost < best.cost - 1e-9) best = { from: i, to: target, cost };
  });
  return best as { from: number; to: number; cost: number } | null;
}

function fixFor(tracks: readonly PacingTrack[], from: number, to: number, contrast: (t: MixBadgeTrack) => boolean, what: string): PacingFix {
  const move = contrastMove(tracks, from, to, contrast);
  if (move) return { kind: "move", label: `Move #${move.from + 1} ${tracks[move.from].name} in as ${what}`, from: move.from, to: move.to };
  const index = from + Math.ceil((to - from + 1) / 2);
  return { kind: "gap_fill", label: `Find ${what} in the pool`, index };
}

const range = (from: number, to: number) => (from === to ? `#${from + 1}` : `#${from + 1}–#${to + 1}`);
const mins = (n: number) => `${Math.round(n)} min`;

export function pacingAlerts(
  tracks: readonly PacingTrack[],
  {
    thresholds = DEFAULT_THRESHOLDS,
    gig = null,
    peakFrom: peakOverride,
    trailing = false,
  }: {
    thresholds?: PacingThresholds;
    gig?: GigTiming | null;
    /** The tempo from which a track counts as peak, when `tracks` is only part of the set (Perform mode's played tracks); defaults to `peakThreshold` of `tracks`. */
    peakFrom?: number | null;
    /** Also report the long run that ends at the last track where it overlaps an earlier one (Perform mode's live fatigue). */
    trailing?: boolean;
  } = {}
): PacingAlert[] {
  const alerts: PacingAlert[] = [];
  const bpms = tracks.map((t) => t.bpm ?? null);

  const peakFrom = peakOverride !== undefined ? peakOverride : peakThreshold(bpms);
  if (peakFrom != null) {
    const isPeak = (t: PacingTrack) => (t.bpm != null && t.bpm >= peakFrom ? true : null);
    const breather = (t: MixBadgeTrack) => t.bpm != null && t.bpm < peakFrom - 1;
    for (const run of longRuns(tracks, isPeak, () => true, thresholds.peakMinutes, trailing)) {
      alerts.push({
        id: `set-${run.from}`,
        kind: "set",
        severity: "warn",
        title: `${mins(run.minutes)} at peak`,
        detail: `${range(run.from, run.to)} stay at peak energy (${Math.ceil(peakFrom)}+ BPM) for ${mins(run.minutes)}, over your ${thresholds.peakMinutes}. Give the floor a breather.`,
        from: run.from,
        to: run.to,
        fix: fixFor(tracks, run.from, run.to, breather, "a breather"),
        contrast: breather,
      });
    }
  }

  const window = thresholds.bpmWindow * 2;
  for (const run of longRuns(tracks, (t) => t.bpm ?? null, (b) => Math.max(...b) - Math.min(...b) <= window, thresholds.bpmMinutes, trailing)) {
    const slice = bpms.slice(run.from, run.to + 1) as number[];
    const [lo, hi] = [Math.min(...slice), Math.max(...slice)];
    // A tempo change is a track the run couldn't hold: with it, the span would pass the same limit detection uses.
    const tempoChange = (t: MixBadgeTrack) => t.bpm != null && (t.bpm < hi - window || t.bpm > lo + window);
    alerts.push({
      id: `bpm-${run.from}`,
      kind: "bpm",
      severity: "warn",
      title: `${mins(run.minutes)} at ${lo === hi ? lo : `${lo}–${hi}`} BPM`,
      detail: `${range(run.from, run.to)} sit within ±${thresholds.bpmWindow} BPM for ${mins(run.minutes)}, over your ${thresholds.bpmMinutes}. A tempo change would wake it up.`,
      from: run.from,
      to: run.to,
      fix: fixFor(tracks, run.from, run.to, tempoChange, "a tempo change"),
      contrast: tempoChange,
    });
  }

  for (const run of longRuns(tracks, keyNumber, (keys) => wheelSpan(keys) <= thresholds.keySpan, thresholds.keyMinutes, trailing)) {
    const keys = tracks.slice(run.from, run.to + 1).map(keyNumber) as number[];
    const area = [...new Set(keys)].sort((a, b) => a - b).join("/");
    const keyChange = (t: MixBadgeTrack) => {
      const n = keyNumber(t);
      return n != null && wheelSpan([...keys, n]) > thresholds.keySpan;
    };
    alerts.push({
      id: `key-${run.from}`,
      kind: "key",
      severity: "warn",
      title: `${mins(run.minutes)} around ${area}`,
      detail: `${range(run.from, run.to)} stay around ${area} on the wheel for ${mins(run.minutes)}, over your ${thresholds.keyMinutes}. A key move would add colour.`,
      from: run.from,
      to: run.to,
      fix: fixFor(tracks, run.from, run.to, keyChange, "a key change"),
      contrast: keyChange,
    });
  }

  alerts.push(...timeAlerts(tracks, bpms, thresholds, gig));
  return alerts;
}

function timeAlerts(tracks: readonly PacingTrack[], bpms: (number | null)[], thresholds: PacingThresholds, gig: GigTiming | null): PacingAlert[] {
  const start = clockMinutes(gig?.start_time);
  if (start == null || tracks.length === 0) return [];
  const alerts: PacingAlert[] = [];
  const starts: number[] = [];
  let elapsed = 0;
  for (const track of tracks) {
    starts.push(elapsed);
    elapsed += trackMinutes(track);
  }
  const total = elapsed;

  const phases = arcPhases(bpms);
  const peaks = phases.flatMap((phase, i) => (phase === "peak" ? [i] : []));
  const plannedClock = clockMinutes(gig?.peak_time);
  if (peaks.length > 0) {
    const [first, last] = [peaks[0], peaks[peaks.length - 1]];
    const peakMinute = (starts[first] + starts[last] + trackMinutes(tracks[last])) / 2;
    const lands = formatClock(start + peakMinute);
    if (plannedClock == null) {
      alerts.push({ id: "time-peak", kind: "time", severity: "ok", title: `Peak at ${lands}`, detail: `The peak lands at ${lands}. Set the gig's peak hour to check it against the plan.`, from: first, to: last, fix: null, contrast: null });
    } else {
      const planned = (plannedClock - start + 1440) % 1440;
      const off = peakMinute - planned;
      const plannedText = formatClock(plannedClock);
      if (Math.abs(off) <= thresholds.peakToleranceMinutes) {
        alerts.push({ id: "time-peak", kind: "time", severity: "ok", title: `Peak at ${lands}, on time`, detail: `The peak lands at ${lands}, within ${thresholds.peakToleranceMinutes} min of the planned peak at ${plannedText}.`, from: first, to: last, fix: null, contrast: null });
      } else {
        const peakAt = Math.max(0, Math.min(1, planned / total));
        alerts.push({
          id: "time-peak",
          kind: "time",
          severity: "warn",
          title: `Peak ${mins(Math.abs(off))} ${off < 0 ? "early" : "late"}`,
          detail:
            planned >= total
              ? `The set ends at ${formatClock(start + total)}, before the planned peak at ${plannedText}; its peak lands at ${lands}.`
              : `The peak lands at ${lands}, ${mins(Math.abs(off))} ${off < 0 ? "before" : "after"} the planned peak at ${plannedText}.`,
          from: first,
          to: last,
          fix: { kind: "reorder", label: planned >= total ? "Reorder to peak at the end" : `Reorder to peak at ${plannedText}`, peakAt },
          contrast: null,
        });
      }
    }
  }

  const end = clockMinutes(gig?.end_time);
  if (end != null) {
    const slot = (end - start + 1440) % 1440;
    if (slot > 0 && total > slot + 1e-9) {
      // The first track that starts after the end; when none does, the last one crosses it.
      const after = starts.findIndex((s) => s >= slot);
      const first = after < 0 ? tracks.length - 1 : after;
      alerts.push({
        id: "time-end",
        kind: "time",
        severity: "warn",
        title: `${mins(total - slot)} over`,
        detail: `The set runs ${mins(total - slot)} past the end at ${formatClock(end)} (${mins(total)} in a ${mins(slot)} slot).`,
        from: first,
        to: tracks.length - 1,
        fix: { kind: "jump", label: `Show #${first + 1}, the first track past the end`, index: first },
        contrast: null,
      });
    }
  }
  return alerts;
}
