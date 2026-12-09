/**
 * The peak-hour countdown for Perform mode, pure: where the night is on the
 * venue's clock against the gig's start, peak and end times (`HH:MM`, venue
 * wall clock; an end before the start runs past midnight).
 *
 * `venueClock` reads the clock. On the gig's night (its date in its time
 * zone, or the small hours after it for a gig that runs past midnight, or any
 * day for a gig without a date) it is the real wall clock — `live`. On any
 * other day Perform mode is a rehearsal, so the clock is the gig's start time
 * plus the set's elapsed time: the countdown then shows where the set would
 * be on the night.
 *
 * `gigMoment` places that clock in the night: `before_start`, `before_peak`,
 * `peak` (the peak hour is the `PEAK_HOUR_MINUTES` from the gig's peak time),
 * `after_peak`, `after_end`, or `open` (no peak time), each with the minutes
 * to the next mark (or since the end).
 *
 * Used by Perform mode's live set intelligence chips. Key exports:
 * `venueClock`, `gigMoment`, `PEAK_HOUR_MINUTES`, `GigClockInput`,
 * `VenueClock`, `GigMoment`, `formatMinutes`.
 */
import { clockMinutes } from "@/lib/plan/pacing";

export const PEAK_HOUR_MINUTES = 60;

/** Outside a gig without an end time, this long before the start still counts as "before the start". */
const LEAD_IN_MINUTES = 180;

export interface GigClockInput {
  gig_date: string | null;
  start_time: string | null;
  end_time: string | null;
  peak_time: string | null;
  timezone: string | null;
}

export interface VenueClock {
  /** Minutes after midnight on the venue's clock. */
  minutes: number;
  /** The real wall clock on the gig's night; false for a rehearsal clock. */
  live: boolean;
}

function wallClock(at: number, timeZone: string | null): { date: string; minutes: number } {
  const options: Intl.DateTimeFormatOptions = { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-CA", { ...options, timeZone: timeZone ?? undefined }).formatToParts(at);
  } catch {
    parts = new Intl.DateTimeFormat("en-CA", options).formatToParts(at);
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "0";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

const dayBefore = (date: string) => new Date(Date.parse(`${date}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

export function venueClock(gig: GigClockInput, at: number, setStartedAt: number | null): VenueClock | null {
  const start = clockMinutes(gig.start_time);
  const end = clockMinutes(gig.end_time);
  const wall = wallClock(at, gig.timezone);
  const pastMidnight = start != null && end != null && end < start && wall.minutes <= end && gig.gig_date === dayBefore(wall.date);
  if (!gig.gig_date || gig.gig_date === wall.date || pastMidnight) return { minutes: wall.minutes, live: true };
  if (start == null) return null;
  const elapsed = setStartedAt != null ? Math.max(0, at - setStartedAt) / 60_000 : 0;
  return { minutes: (start + Math.floor(elapsed)) % 1440, live: false };
}

export type GigMoment =
  | { phase: "before_start"; minutes: number }
  | { phase: "before_peak"; minutes: number }
  | { phase: "peak"; minutes: number }
  | { phase: "after_peak"; minutes: number | null }
  | { phase: "after_end"; minutes: number }
  | { phase: "open"; minutes: number | null };

/** Where `clock` (minutes after midnight) falls in the gig's night; null without a start time. */
export function gigMoment(gig: Pick<GigClockInput, "start_time" | "end_time" | "peak_time">, clock: number): GigMoment | null {
  const start = clockMinutes(gig.start_time);
  if (start == null) return null;
  const sinceStart = (x: number) => (((x - start) % 1440) + 1440) % 1440;
  const now = sinceStart(clock);
  const endTime = clockMinutes(gig.end_time);
  const end = endTime != null ? sinceStart(endTime) || 1440 : null;
  const peakTime = clockMinutes(gig.peak_time);
  const peak = peakTime != null ? sinceStart(peakTime) : null;

  if (end != null && now >= end) {
    // Outside the night: before the next start or after the last end, whichever is nearer.
    return 1440 - now < now - end ? { phase: "before_start", minutes: 1440 - now } : { phase: "after_end", minutes: now - end };
  }
  if (end == null && 1440 - now <= LEAD_IN_MINUTES) return { phase: "before_start", minutes: 1440 - now };

  const toEnd = end != null ? end - now : null;
  if (peak == null) return { phase: "open", minutes: toEnd };
  if (now < peak) return { phase: "before_peak", minutes: peak - now };
  if (now < peak + PEAK_HOUR_MINUTES) return { phase: "peak", minutes: peak + PEAK_HOUR_MINUTES - now };
  return { phase: "after_peak", minutes: toEnd };
}

/** "45 min", "2 h", "1 h 05 min". */
export function formatMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const rest = m % 60;
  return rest === 0 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 60)} h ${String(rest).padStart(2, "0")} min`;
}
