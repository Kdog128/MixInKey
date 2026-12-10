/**
 * What reviewed gigs teach about a venue (pure): the time of night energy
 * peaked, the BPM range at the peak, the genres and tracks that landed, and
 * what got iced. Computed from each gig's perform log (`track_started` and
 * `crowd_reaction` events) and review reactions, every time a venue is read,
 * so a newly reviewed gig counts at once.
 *
 * The peak of a gig is the hour of its set with the most 🔥/🙌 crowd taps;
 * without crowd taps it's the hour around the gig's planned peak time.
 * Across gigs: the median peak time and the median low/high BPM.
 *
 * Used by `lib/venues/store.ts`. Key exports: `learnVenueProfile`,
 * `GigLog`, `CROWD_SCORE`, `REVIEW_SCORE`.
 */
import type { LearnedProfile, ProfileTrack } from "@/lib/venues/model";

export type CrowdReaction = "fire" | "hands" | "ice";

export interface GigLog {
  gig: { id: string; timezone: string | null; peak_time: string | null };
  /** `track_started` events, in any order. */
  plays: { at: string; title: string; artist: string; spotify_id: string | null; bpm: number | null; camelot: string | null; genres: string[] }[];
  /** `crowd_reaction` taps; each counts for the track playing at that moment. `count` taps of one kind (Phase 5 logs a guest's batch as one event); 1 when absent. */
  crowd: { at: string; reaction: CrowdReaction; count?: number }[];
  /** Review reactions on tracks of this gig (`track_reactions`). */
  reviews: { title: string; artist: string; reaction: string }[];
}

export const CROWD_SCORE: Record<CrowdReaction, number> = { fire: 2, hands: 1.5, ice: -2 };
export const REVIEW_SCORE: Record<string, number> = { fire: 3, always: 3, up: 1, keep: 1, skip: -1, down: -2, ice: -3, never: -3 };

const HOUR = 60 * 60 * 1000;
const TOP = 5;
const key = (title: string, artist: string) => `${title.trim().toLowerCase()}\u0000${artist.trim().toLowerCase()}`;

const DAY = 1440;
const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const hhmm = (minutes: number) => {
  const total = ((Math.round(minutes) % DAY) + DAY) % DAY;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
};
/** Minutes between two times of day, either way round the clock. */
const clockDistance = (a: number, b: number) => Math.min(Math.abs(a - b), DAY - Math.abs(a - b));

/**
 * The median of times of day (minutes), read round the clock from the widest
 * gap between them, so 23:50 and 00:10 give 00:00 and 11:55 and 12:05 give
 * 12:00, whether a venue's sets run at night or by day.
 */
function medianTimeOfDay(minutes: number[]): number {
  const sorted = [...minutes].sort((a, b) => a - b);
  let cut = 0;
  let widest = sorted[0] + DAY - sorted.at(-1)!;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] - sorted[i - 1] > widest) [widest, cut] = [sorted[i] - sorted[i - 1], i];
  }
  const unwrapped = [...sorted.slice(cut), ...sorted.slice(0, cut).map((m) => m + DAY)];
  return median(unwrapped) % DAY;
}

function localTime(ms: number, timeZone: string | null): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: timeZone ?? "UTC", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ms);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** The plays of one gig with their crowd score, and its peak window. */
function analyseGig(log: GigLog) {
  const plays = log.plays.map((p) => ({ ...p, ms: Date.parse(p.at), crowd: 0, positive: 0 })).sort((a, b) => a.ms - b.ms);
  for (const tap of log.crowd) {
    const ms = Date.parse(tap.at);
    const play = plays.findLast((p) => p.ms <= ms);
    if (!play) continue;
    const score = CROWD_SCORE[tap.reaction] * (tap.count ?? 1);
    play.crowd += score;
    if (tap.reaction !== "ice") play.positive += score;
  }

  let window: typeof plays = [];
  let best = 0;
  for (const start of plays) {
    const inHour = plays.filter((p) => p.ms >= start.ms && p.ms < start.ms + HOUR);
    const energy = inHour.reduce((sum, p) => sum + p.positive, 0);
    if (energy > best) [best, window] = [energy, inHour];
  }
  if (window.length === 0 && log.gig.peak_time) {
    const peak = minutesOf(log.gig.peak_time);
    window = plays.filter((p) => clockDistance(minutesOf(localTime(p.ms, log.gig.timezone)), peak) <= 30);
  }

  // The window spans at most an hour, so the median of its instants is its middle, whatever the clock says.
  const peakTime = window.length ? localTime(Math.round(median(window.map((p) => p.ms)) / 60_000) * 60_000, log.gig.timezone) : null;
  const bpms = window.map((p) => p.bpm).filter((b): b is number => b != null);
  return { plays, peakTime, peakBpm: bpms.length ? { min: Math.min(...bpms), max: Math.max(...bpms) } : null };
}

export function learnVenueProfile(logs: GigLog[]): LearnedProfile {
  const tracks = new Map<string, ProfileTrack>();
  const genres = new Map<string, number>();
  const peakTimes: number[] = [];
  const peakMins: number[] = [];
  const peakMaxes: number[] = [];
  let gigs = 0;

  for (const log of logs) {
    if (log.plays.length === 0 && log.reviews.length === 0) continue;
    gigs += 1;
    const { plays, peakTime, peakBpm } = analyseGig(log);
    if (peakTime) peakTimes.push(minutesOf(peakTime));
    if (peakBpm) {
      peakMins.push(peakBpm.min);
      peakMaxes.push(peakBpm.max);
    }

    const scores = new Map<string, number>();
    for (const play of plays) {
      const k = key(play.title, play.artist);
      scores.set(k, (scores.get(k) ?? 0) + play.crowd);
      const seen = tracks.get(k);
      if (!seen) tracks.set(k, { title: play.title, artist: play.artist, spotify_id: play.spotify_id, bpm: play.bpm, camelot: play.camelot, score: 0 });
      else {
        // First seen in a review (no metadata): a play of it, in any gig, fills in what's missing.
        seen.spotify_id ??= play.spotify_id;
        seen.bpm ??= play.bpm;
        seen.camelot ??= play.camelot;
      }
    }
    for (const review of log.reviews) {
      const k = key(review.title, review.artist);
      scores.set(k, (scores.get(k) ?? 0) + (REVIEW_SCORE[review.reaction] ?? 0));
      if (!tracks.has(k)) tracks.set(k, { title: review.title, artist: review.artist, spotify_id: null, bpm: null, camelot: null, score: 0 });
    }
    for (const [k, score] of scores) {
      tracks.get(k)!.score += score;
      if (score <= 0) continue;
      for (const genre of plays.find((p) => key(p.title, p.artist) === k)?.genres ?? []) {
        genres.set(genre, (genres.get(genre) ?? 0) + score);
      }
    }
  }

  const all = [...tracks.values()];
  return {
    gigs,
    peak_time: peakTimes.length ? hhmm(medianTimeOfDay(peakTimes)) : null,
    peak_bpm: peakMins.length ? { min: Math.round(median(peakMins)), max: Math.round(median(peakMaxes)) } : null,
    genres: [...genres].map(([name, score]) => ({ name, score })).sort((a, b) => b.score - a.score).slice(0, TOP),
    best_tracks: all.filter((t) => t.score > 0).sort((a, b) => b.score - a.score).slice(0, TOP),
    iced: all.filter((t) => t.score < 0).sort((a, b) => a.score - b.score).slice(0, TOP * 2),
  };
}
