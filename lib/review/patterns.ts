/**
 * Pattern recognition across every set the visitor has played, pure: what
 * keys and key moves they favour, how they ramp the tempo, what they play
 * most, what the crowd (or the DJ) ices every time, what keeps making the
 * pool but never gets played, how often and when they leave the plan, and
 * how their best-rated sets differ from the rest. The numbers come back as
 * stats and as plain-English insight cards ("You leave the plan most in the
 * last 20 minutes.").
 *
 * Weak signals aren't overstated. Thresholds (all exported):
 * - `MIN_SETS` (2): fewer played sets → no insights at all.
 * - `STRONG_SETS` (3): a cross-set insight is `strong` from 3 sets; from 2 it
 *   is `early` and its evidence line says so.
 * - Keys: `MIN_KEYED_TRACKS` (8) played tracks with a known key before naming
 *   home keys, each named key at least `HOME_KEY_SHARE` (15 %) of them;
 *   `MIN_KEY_MOVES` (6) transitions with both keys known before naming a
 *   favourite kind of move, which must be at least `KEY_MOVE_SHARE` (40 %).
 * - Tempo ramp: `MIN_RAMP_SETS` (2) sets with 3+ BPMs and a peak (the set
 *   moves 2+ BPM, `peakThreshold` in `lib/arc-colors.ts`).
 * - Most played: a track or artist in at least `GO_TO_MIN_SETS` (2) sets; an
 *   artist also needs `GO_TO_ARTIST_PLAYS` (3) plays.
 * - Always iced: iced at least `ALWAYS_ICED_MIN` (2) times and never warm —
 *   every play the crowd's ❄️ outweighed 🔥 + 🙌 (a play with no taps says
 *   nothing either way), plus each gig where the DJ iced it in Dig. Strong
 *   from 3 ices.
 * - Never played: in `NEVER_PLAYED_MIN_POOLS` (2) pools, played in none;
 *   strong from 3 pools.
 * - Off-plan (sets with a plan only; a track counts as off-plan when it
 *   wasn't matched to the plan — off-plan picks and guest requests):
 *   when-in-the-set needs `OFF_PLAN_WHEN_MIN` (5) off-plan tracks, and the
 *   leading time bucket (first / last `EDGE_MINUTES` (20) minutes, or the
 *   middle; a third of the set when it's under an hour) must have a rate of
 *   off-plan tracks at least `BUCKET_LEAD` (1.5×) every other bucket's and
 *   hold at least 3 of them.
 * - Ratings: sets rated 4–5 against sets rated 1–3, at least
 *   `RATING_SIDE_MIN` (2) on each side (`strong` from `RATING_STRONG_SIDE`, 3),
 *   and a difference of at least `RATING_MARGINS`: 10 points of the set for
 *   where the peak lands, 15 minutes of set length, 1 request per set, 10
 *   points of off-plan rate.
 *
 * Insights are ordered strongest first (then by `INSIGHT_ORDER`), at most
 * `MAX_INSIGHTS` (8), of which up to `EARLY_SLOTS` (2) are kept for early
 * reads when there are any, so a new pattern (say the first rating
 * comparison) isn't crowded out by older strong ones.
 *
 * Used by the review routes and `/review` (cards), and by
 * `lib/review/feed.ts` (the taste profile's learned set signals). Key
 * exports: `setPatterns`, `ReviewedSet`, `SetPatterns`, `Insight`,
 * `setLengthMs`, `peakAt`, `parseCamelot`, `moveKind`, `homeKeys`,
 * `favouriteMove`, `MOVE_WORDS`, and the thresholds.
 */
import { peakThreshold } from "@/lib/arc-colors";
import { splitArtistNames } from "@/lib/dig/taste";
import { foldText } from "@/lib/dig/text";
import type { PlayedTrack, SetLog } from "@/lib/review/log";

export interface ReviewedSet {
  gig_id: string;
  name: string;
  /** Gig date YYYY-MM-DD, or null. */
  date: string | null;
  /** 1–5, or null before it's rated. */
  rating: number | null;
  log: SetLog;
  /** The gig's Dig pool, for "never played". */
  pool: { spotify_id: string; title: string; artist: string }[];
  /** spotify_ids the DJ iced (🧊) on this gig in Dig. */
  iced: string[];
}

export interface Insight {
  /** Stable, e.g. "off-plan-when", "home-keys", "rating-peak". */
  id: string;
  /** Short plain English: "You leave the plan most in the last 20 minutes." */
  title: string;
  /** One or two sentences of detail with the numbers. */
  body: string;
  /** The honest sample line: "From 4 sets, 9 off-plan tracks." / "From 2 sets so far — an early read." */
  evidence: string;
  strength: "strong" | "early";
}

export const MIN_SETS = 2;
export const STRONG_SETS = 3;
export const MIN_KEYED_TRACKS = 8;
export const HOME_KEY_SHARE = 0.15;
export const MIN_KEY_MOVES = 6;
export const KEY_MOVE_SHARE = 0.4;
export const MIN_RAMP_SETS = 2;
export const GO_TO_MIN_SETS = 2;
export const GO_TO_ARTIST_PLAYS = 3;
export const ALWAYS_ICED_MIN = 2;
export const NEVER_PLAYED_MIN_POOLS = 2;
export const EDGE_MINUTES = 20;
export const OFF_PLAN_WHEN_MIN = 5;
export const BUCKET_LEAD = 1.5;
export const RATING_SIDE_MIN = 2;
export const RATING_STRONG_SIDE = 3;
export const RATING_MARGINS = { peak: 0.1, minutes: 15, requests: 1, off_plan: 0.1 } as const;
export const MAX_INSIGHTS = 8;
export const EARLY_SLOTS = 2;

/** Tie-break order of the cards after strength. */
export const INSIGHT_ORDER = [
  "rating-peak",
  "off-plan-when",
  "bpm-ramp",
  "home-keys",
  "go-to-track",
  "always-iced",
  "never-played",
  "rating-length",
  "rating-requests",
  "rating-off-plan",
  "key-moves",
  "off-plan-rate",
  "go-to-artist",
] as const;

export interface KeyCount {
  key: string;
  count: number;
  /** Of the played tracks with a known key. */
  share: number;
}

export interface KeyMoveCount {
  from: string;
  to: string;
  count: number;
}

/** How a transition moves on the wheel: same key, one step up or down in the same letter, the relative major/minor, or anything further. */
export type KeyMoveKind = "same" | "up" | "down" | "relative" | "jump";

export interface TrackCount {
  spotify_id: string;
  title: string;
  artist: string;
  /** Sets it was played in. */
  sets: number;
  plays: number;
}

export interface ArtistCount {
  name: string;
  sets: number;
  plays: number;
}

export interface IcedTrack {
  spotify_id: string;
  title: string | null;
  artist: string | null;
  plays: number;
  /** Plays where ❄️ outweighed 🔥 + 🙌. */
  cold_plays: number;
  /** Gigs where the DJ iced it in Dig. */
  dig_ices: number;
}

export interface NeverPlayedTrack {
  spotify_id: string;
  title: string;
  artist: string;
  pools: number;
}

export type TimeBucket = "early" | "middle" | "late";

export interface BucketCount {
  played: number;
  off_plan: number;
  /** off_plan / played (0 when nothing was played there). */
  rate: number;
}

export interface OffPlanStats {
  /** Sets with a plan (the others can't leave it). */
  sets: number;
  played: number;
  /** Off-plan picks (from the pool, bench or recs). */
  picks: number;
  requests: number;
  /** Planned tracks skipped. */
  skipped: number;
  /** (picks + requests) / played. */
  rate: number;
  by_time: Record<TimeBucket, BucketCount>;
  /** By position: first, middle and last third of each set. */
  by_position: [BucketCount, BucketCount, BucketCount];
  /** Every counted set ran an hour or more, so the edge buckets are really 20 minutes. */
  edges_are_minutes: boolean;
}

export interface BpmRampStats {
  /** Sets with a ramp (3+ BPMs and a peak). */
  sets: number;
  /** Medians across those sets. */
  start: number;
  peak: number;
  end: number;
  /** Where the peak lands, 0–1 of the set. */
  peak_at: number;
}

/** One set's numbers for the rating comparisons. */
export interface SetMetrics {
  gig_id: string;
  rating: number | null;
  minutes: number;
  peak_at: number | null;
  requests: number;
  off_plan_rate: number | null;
}

export type RatingMetric = "peak" | "minutes" | "requests" | "off_plan";

export interface RatingComparison {
  metric: RatingMetric;
  /** Mean over the sets rated 4–5 and 1–3. */
  high: number;
  low: number;
  high_sets: number;
  low_sets: number;
}

export interface SetPatterns {
  /** Sets with at least one played track. */
  set_count: number;
  played_count: number;
  keys: KeyCount[];
  key_moves: KeyMoveCount[];
  move_kinds: Record<KeyMoveKind, number>;
  /** Transitions with both keys known. */
  keyed_moves: number;
  bpm_ramp: BpmRampStats | null;
  top_tracks: TrackCount[];
  top_artists: ArtistCount[];
  always_iced: IcedTrack[];
  never_played: NeverPlayedTrack[];
  off_plan: OffPlanStats;
  ratings: { rated: number; high: number; low: number; comparisons: RatingComparison[]; metrics: SetMetrics[] };
  insights: Insight[];
}

const MINUTE = 60_000;

const pct = (share: number) => `${Math.round(share * 100)}%`;
const quote = (title: string) => `“${title}”`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** "8A" → { n: 8, letter: "A" }; null for anything else. */
export function parseCamelot(label: string | null | undefined): { n: number; letter: "A" | "B" } | null {
  const match = /^(1[0-2]|[1-9])([AB])$/i.exec(label?.trim() ?? "");
  return match ? { n: Number(match[1]), letter: match[2].toUpperCase() as "A" | "B" } : null;
}

export function moveKind(from: string, to: string): KeyMoveKind | null {
  const [a, b] = [parseCamelot(from), parseCamelot(to)];
  if (!a || !b) return null;
  if (a.n === b.n) return a.letter === b.letter ? "same" : "relative";
  if (a.letter === b.letter) {
    const step = (b.n - a.n + 12) % 12;
    if (step === 1) return "up";
    if (step === 11) return "down";
  }
  return "jump";
}

const keyOf = (track: { camelot_label: string | null }) => {
  const parsed = parseCamelot(track.camelot_label);
  return parsed ? `${parsed.n}${parsed.letter}` : null;
};

/** The set's length in ms: from the first track's start to the end of the last. */
export function setLengthMs(log: SetLog): number {
  const last = log.played.at(-1);
  return last ? last.offset + last.ms : 0;
}

/** Where the peak lands, 0–1 of the set: the middle of the peak-tempo tracks' time; null without a peak. */
export function peakAt(log: SetLog): number | null {
  const length = setLengthMs(log);
  const known = log.played.filter((p) => p.track.bpm != null);
  const threshold = known.length >= 3 ? peakThreshold(log.played.map((p) => p.track.bpm)) : null;
  if (threshold == null || length <= 0) return null;
  const peaks = known.filter((p) => p.track.bpm! >= threshold);
  return mean(peaks.map((p) => p.offset + p.ms / 2)) / length;
}

const isOffPlan = (p: PlayedTrack) => p.source !== "plan";

function emptyBucket(): BucketCount {
  return { played: 0, off_plan: 0, rate: 0 };
}

function countInto(bucket: BucketCount, track: PlayedTrack) {
  bucket.played++;
  if (isOffPlan(track)) bucket.off_plan++;
}

const withRate = (bucket: BucketCount): BucketCount => ({ ...bucket, rate: bucket.played ? bucket.off_plan / bucket.played : 0 });

function timeBucket(track: PlayedTrack, lengthMs: number): TimeBucket {
  const edge = Math.min(EDGE_MINUTES * MINUTE, lengthMs / 3);
  if (track.offset < edge) return "early";
  return lengthMs - track.offset <= edge ? "late" : "middle";
}

function offPlanStats(sets: readonly ReviewedSet[]): OffPlanStats {
  const planned = sets.filter((s) => s.log.plan.length > 0);
  const byTime = { early: emptyBucket(), middle: emptyBucket(), late: emptyBucket() };
  const byPosition: [BucketCount, BucketCount, BucketCount] = [emptyBucket(), emptyBucket(), emptyBucket()];
  let picks = 0;
  let requests = 0;
  let skipped = 0;
  for (const { log } of planned) {
    const length = setLengthMs(log);
    skipped += log.skipped.filter((s) => s.source === "plan").length;
    for (const track of log.played) {
      if (track.source === "off_plan") picks++;
      if (track.source === "request") requests++;
      countInto(byTime[timeBucket(track, length)], track);
      countInto(byPosition[Math.min(2, Math.floor((track.position * 3) / log.played.length))], track);
    }
  }
  const played = byPosition.reduce((n, b) => n + b.played, 0);
  return {
    sets: planned.length,
    played,
    picks,
    requests,
    skipped,
    rate: played ? (picks + requests) / played : 0,
    by_time: { early: withRate(byTime.early), middle: withRate(byTime.middle), late: withRate(byTime.late) },
    by_position: byPosition.map(withRate) as [BucketCount, BucketCount, BucketCount],
    edges_are_minutes: planned.every(({ log }) => setLengthMs(log) >= 3 * EDGE_MINUTES * MINUTE),
  };
}

function setMetrics(set: ReviewedSet): SetMetrics {
  const { log } = set;
  const planned = log.plan.length > 0 && log.played.length > 0;
  return {
    gig_id: set.gig_id,
    rating: set.rating,
    minutes: setLengthMs(log) / MINUTE,
    peak_at: peakAt(log),
    requests: log.requests.length,
    off_plan_rate: planned ? log.played.filter(isOffPlan).length / log.played.length : null,
  };
}

function compareRatings(metrics: SetMetrics[]): RatingComparison[] {
  const high = metrics.filter((m) => m.rating != null && m.rating >= 4);
  const low = metrics.filter((m) => m.rating != null && m.rating <= 3);
  const pick: Record<RatingMetric, (m: SetMetrics) => number | null> = {
    peak: (m) => m.peak_at,
    minutes: (m) => m.minutes,
    requests: (m) => m.requests,
    off_plan: (m) => m.off_plan_rate,
  };
  return (Object.keys(pick) as RatingMetric[]).flatMap((metric) => {
    const values = (side: SetMetrics[]) => side.map(pick[metric]).filter((v): v is number => v != null);
    const [h, l] = [values(high), values(low)];
    if (h.length < RATING_SIDE_MIN || l.length < RATING_SIDE_MIN) return [];
    return [{ metric, high: mean(h), low: mean(l), high_sets: h.length, low_sets: l.length }];
  });
}

type Draft = Omit<Insight, "strength"> & { strong: boolean };

const setsEvidence = (n: number, detail: string) =>
  n >= STRONG_SETS ? `From ${n} sets, ${detail}.` : `From ${n} sets so far, ${detail} — an early read.`;

const MOVE_TITLES: Record<KeyMoveKind, string> = {
  up: "You mostly mix one step up the wheel.",
  down: "You mostly mix one step down the wheel.",
  same: "You like to stay in key.",
  relative: "You often switch between major and minor.",
  jump: "You jump around the wheel more than you step.",
};

export const MOVE_WORDS: Record<KeyMoveKind, string> = {
  up: "one step up (+1)",
  down: "one step down (−1)",
  same: "in the same key",
  relative: "to the relative major/minor",
  jump: "more than one step",
};

const RATING_WORDS: Record<RatingMetric, { more: string; less: string; value: (v: number) => string }> = {
  peak: { more: "peak later", less: "peak earlier", value: (v) => `${pct(v)} of the way in` },
  minutes: { more: "run longer", less: "are shorter", value: (v) => `${Math.round(v)} minutes` },
  requests: { more: "take more requests", less: "take fewer requests", value: (v) => plural(Math.round(v * 10) / 10, "request") },
  off_plan: { more: "leave the plan more", less: "stick closer to the plan", value: (v) => `${pct(v)} off-plan` },
};

/** Patterns across `sets` (any order; sets with nothing played are ignored). */
export function setPatterns(input: readonly ReviewedSet[]): SetPatterns {
  const sets = input.filter((s) => s.log.played.length > 0);
  const played = sets.flatMap((s) => s.log.played);

  // Keys and moves.
  const keyCounts = new Map<string, number>();
  for (const p of played) {
    const key = keyOf(p.track);
    if (key) keyCounts.set(key, (keyCounts.get(key) ?? 0) + 1);
  }
  const keyed = [...keyCounts.values()].reduce((a, b) => a + b, 0);
  const keys = [...keyCounts]
    .map(([key, count]) => ({ key, count, share: count / keyed }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key, undefined, { numeric: true }));
  const moves = new Map<string, KeyMoveCount>();
  const moveKinds: Record<KeyMoveKind, number> = { same: 0, up: 0, down: 0, relative: 0, jump: 0 };
  for (const { log } of sets) {
    log.played.slice(1).forEach((to, i) => {
      const [a, b] = [keyOf(log.played[i].track), keyOf(to.track)];
      const kind = a && b ? moveKind(a, b) : null;
      if (!kind) return;
      moveKinds[kind]++;
      if (kind === "same") return;
      const id = `${a} → ${b}`;
      moves.set(id, { from: a!, to: b!, count: (moves.get(id)?.count ?? 0) + 1 });
    });
  }
  const keyedMoves = Object.values(moveKinds).reduce((a, b) => a + b, 0);
  const keyMoves = [...moves.values()].sort((a, b) => b.count - a.count || `${a.from}${a.to}`.localeCompare(`${b.from}${b.to}`));

  // Tempo ramp.
  const ramps = sets.flatMap(({ log }) => {
    const bpms = log.played.flatMap((p) => (p.track.bpm != null ? [p.track.bpm] : []));
    const at = peakAt(log);
    return at == null ? [] : [{ start: bpms[0], peak: Math.max(...bpms), end: bpms.at(-1)!, peak_at: at }];
  });
  const bpmRamp: BpmRampStats | null = ramps.length
    ? {
        sets: ramps.length,
        start: Math.round(median(ramps.map((r) => r.start))),
        peak: Math.round(median(ramps.map((r) => r.peak))),
        end: Math.round(median(ramps.map((r) => r.end))),
        peak_at: median(ramps.map((r) => r.peak_at)),
      }
    : null;

  // Most played tracks and artists.
  const tracks = new Map<string, TrackCount & { seen: Set<string> }>();
  const artists = new Map<string, ArtistCount & { seen: Set<string> }>();
  for (const set of sets) {
    for (const { track } of set.log.played) {
      const t = tracks.get(track.spotify_id) ?? { spotify_id: track.spotify_id, title: track.name, artist: track.artist, sets: 0, plays: 0, seen: new Set() };
      t.plays++;
      t.seen.add(set.gig_id);
      tracks.set(track.spotify_id, t);
      for (const name of splitArtistNames(track.artist)) {
        const key = foldText(name);
        if (!key) continue;
        const a = artists.get(key) ?? { name, sets: 0, plays: 0, seen: new Set() };
        a.plays++;
        a.seen.add(set.gig_id);
        artists.set(key, a);
      }
    }
  }
  const counted = <T extends { seen: Set<string>; sets: number; plays: number }>(map: Map<string, T>) =>
    [...map.values()].map(({ seen, ...rest }) => ({ ...rest, sets: seen.size })).sort((a, b) => b.sets - a.sets || b.plays - a.plays);
  const topTracks = counted(tracks).sort((a, b) => b.sets - a.sets || b.plays - a.plays || a.title.localeCompare(b.title));
  const topArtists = counted(artists).sort((a, b) => b.plays - a.plays || b.sets - a.sets || a.name.localeCompare(b.name));

  // Always iced, never played.
  const names = new Map<string, { title: string; artist: string }>();
  for (const set of sets) {
    for (const t of [...set.log.plan, ...set.log.played.map((p) => p.track)]) names.set(t.spotify_id, { title: t.name, artist: t.artist });
    for (const t of set.pool) if (!names.has(t.spotify_id)) names.set(t.spotify_id, { title: t.title, artist: t.artist });
  }
  const iced = new Map<string, { plays: number; cold: number; warm: number; dig: Set<string> }>();
  const icedEntry = (id: string) => iced.get(id) ?? { plays: 0, cold: 0, warm: 0, dig: new Set<string>() };
  for (const set of sets) {
    for (const { track, reactions } of set.log.played) {
      const entry = icedEntry(track.spotify_id);
      entry.plays++;
      const warmth = reactions.fire + reactions.hands;
      if (reactions.ice > warmth) entry.cold++;
      else if (warmth > 0) entry.warm++;
      iced.set(track.spotify_id, entry);
    }
    for (const id of set.iced) {
      const entry = icedEntry(id);
      entry.dig.add(set.gig_id);
      iced.set(id, entry);
    }
  }
  const alwaysIced: IcedTrack[] = [...iced]
    .filter(([, e]) => e.warm === 0 && e.cold + e.dig.size >= ALWAYS_ICED_MIN)
    .map(([id, e]) => ({ spotify_id: id, title: names.get(id)?.title ?? null, artist: names.get(id)?.artist ?? null, plays: e.plays, cold_plays: e.cold, dig_ices: e.dig.size }))
    .sort((a, b) => b.cold_plays + b.dig_ices - (a.cold_plays + a.dig_ices) || (a.title ?? "").localeCompare(b.title ?? ""));

  const playedIds = new Set(played.map((p) => p.track.spotify_id));
  const pools = new Map<string, NeverPlayedTrack>();
  for (const set of sets) {
    for (const t of new Map(set.pool.map((t) => [t.spotify_id, t])).values()) {
      if (playedIds.has(t.spotify_id)) continue;
      const entry = pools.get(t.spotify_id) ?? { spotify_id: t.spotify_id, title: t.title, artist: t.artist, pools: 0 };
      entry.pools++;
      pools.set(t.spotify_id, entry);
    }
  }
  const neverPlayed = [...pools.values()].filter((t) => t.pools >= NEVER_PLAYED_MIN_POOLS).sort((a, b) => b.pools - a.pools || a.title.localeCompare(b.title));

  const offPlan = offPlanStats(sets);
  const metrics = sets.map(setMetrics);
  const comparisons = compareRatings(metrics);
  const rated = metrics.filter((m) => m.rating != null);

  const patterns: Omit<SetPatterns, "insights"> = {
    set_count: sets.length,
    played_count: played.length,
    keys,
    key_moves: keyMoves,
    move_kinds: moveKinds,
    keyed_moves: keyedMoves,
    bpm_ramp: bpmRamp,
    top_tracks: topTracks,
    top_artists: topArtists,
    always_iced: alwaysIced,
    never_played: neverPlayed,
    off_plan: offPlan,
    ratings: {
      rated: rated.length,
      high: rated.filter((m) => m.rating! >= 4).length,
      low: rated.filter((m) => m.rating! <= 3).length,
      comparisons,
      metrics,
    },
  };
  return { ...patterns, insights: sets.length < MIN_SETS ? [] : insights(patterns, sets) };
}

/** The keys named as home keys (at most 2), once enough keyed tracks are in. */
export function homeKeys(p: Pick<SetPatterns, "keys">): KeyCount[] {
  if (p.keys.reduce((sum, k) => sum + k.count, 0) < MIN_KEYED_TRACKS) return [];
  return p.keys.filter((k) => k.share >= HOME_KEY_SHARE).slice(0, 2);
}

/** The kind of move the DJ makes most, once there are enough keyed mixes and it clearly leads; else null. */
export function favouriteMove(p: Pick<SetPatterns, "move_kinds" | "keyed_moves">): KeyMoveKind | null {
  const [[kind, count], [, second]] = (Object.entries(p.move_kinds) as [KeyMoveKind, number][]).sort((a, b) => b[1] - a[1]);
  return p.keyed_moves >= MIN_KEY_MOVES && count / p.keyed_moves >= KEY_MOVE_SHARE && count > second ? kind : null;
}

function insights(p: Omit<SetPatterns, "insights">, sets: readonly ReviewedSet[]): Insight[] {
  const n = p.set_count;
  const drafts: Draft[] = [];

  // Home keys and favourite moves.
  const home = homeKeys(p);
  if (home.length > 0) {
    const named = home.map((k) => k.key).join(" and ");
    const share = home.reduce((s, k) => s + k.share, 0);
    const keyed = p.keys.reduce((s, k) => s + k.count, 0);
    drafts.push({
      id: "home-keys",
      title: home.length > 1 ? `Your home keys are ${named}.` : `Your home key is ${named}.`,
      body: `${named} ${home.length > 1 ? "are" : "is"} ${pct(share)} of the ${keyed} tracks you played with a known key.`,
      evidence: setsEvidence(n, `${keyed} keyed tracks`),
      strong: n >= STRONG_SETS,
    });
  }
  const topKind = favouriteMove(p);
  if (topKind) {
    const topCount = p.move_kinds[topKind];
    const favourite = p.key_moves[0] && p.key_moves[0].count >= 2 ? ` Your favourite move is ${p.key_moves[0].from} → ${p.key_moves[0].to} (${plural(p.key_moves[0].count, "time")}).` : "";
    drafts.push({
      id: "key-moves",
      title: MOVE_TITLES[topKind],
      body: `${pct(topCount / p.keyed_moves)} of your ${p.keyed_moves} mixes with both keys known go ${MOVE_WORDS[topKind]}.${favourite}`,
      evidence: setsEvidence(n, `${p.keyed_moves} keyed mixes`),
      strong: n >= STRONG_SETS,
    });
  }

  // Tempo ramp.
  const ramp = p.bpm_ramp;
  if (ramp && ramp.sets >= MIN_RAMP_SETS) {
    drafts.push({
      id: "bpm-ramp",
      title: `You build from ${ramp.start} to ${ramp.peak} BPM and peak about ${pct(ramp.peak_at)} of the way in.`,
      body: `A typical set of yours starts around ${ramp.start} BPM, peaks at ${ramp.peak} and ends near ${ramp.end}.`,
      evidence: setsEvidence(ramp.sets, "each with a tempo curve"),
      strong: ramp.sets >= STRONG_SETS,
    });
  }

  // Most played.
  const goTo = p.top_tracks.filter((t) => t.sets >= GO_TO_MIN_SETS);
  if (goTo.length > 0) {
    const [first, ...rest] = goTo;
    const also = rest.slice(0, 2).map((t) => `${quote(t.title)} (${plural(t.sets, "set")})`);
    drafts.push({
      id: "go-to-track",
      title: `${quote(first.title)} is your go-to: it was in ${first.sets} of ${n} sets.`,
      body: `${first.title} by ${first.artist}, played ${plural(first.plays, "time")}.${also.length ? ` Also on repeat: ${also.join(", ")}.` : ""}`,
      evidence: setsEvidence(n, `${plural(goTo.length, "track")} played in 2 or more`),
      strong: first.sets >= STRONG_SETS,
    });
  }
  const topArtist = p.top_artists.find((a) => a.sets >= GO_TO_MIN_SETS && a.plays >= GO_TO_ARTIST_PLAYS);
  if (topArtist && topArtist === p.top_artists[0]) {
    // Level with it: named only when they too span GO_TO_MIN_SETS sets; a one-set artist isn't a pattern.
    const level = p.top_artists.filter((a) => a !== topArtist && a.plays === topArtist.plays);
    const tied = level.filter((a) => a.sets >= GO_TO_MIN_SETS);
    const next = p.top_artists.filter((a) => a.plays < topArtist.plays).slice(0, 2).map((a) => `${a.name} (${a.plays})`);
    drafts.push({
      id: "go-to-artist",
      title: tied.length
        ? `Your most-played artists are ${[topArtist, ...tied].map((a) => a.name).join(" and ")}.`
        : level.length
          ? `${topArtist.name} is your most-played artist across sets.`
          : `You play ${topArtist.name} more than anyone.`,
      body: `${plural(topArtist.plays, "track")} across ${topArtist.sets} of ${n} sets.${next.length ? ` Next: ${next.join(", ")}.` : ""}`,
      evidence: setsEvidence(n, `${p.played_count} tracks played`),
      strong: n >= STRONG_SETS && topArtist.sets >= STRONG_SETS,
    });
  }

  // Always iced, never played.
  const named = p.always_iced.filter((t) => t.title);
  if (named.length > 0) {
    const first = named[0];
    const why = (t: IcedTrack) =>
      [t.cold_plays ? `the crowd went cold ${t.cold_plays === t.plays ? "every time" : `${t.cold_plays} times`} (${plural(t.plays, "play")})` : null, t.dig_ices ? `you iced it in Dig on ${plural(t.dig_ices, "gig")}` : null]
        .filter(Boolean)
        .join(", and ");
    const others = named.slice(1, 3).map((t) => quote(t.title!));
    drafts.push({
      id: "always-iced",
      title: named.length > 1 ? `${quote(first.title!)} and ${plural(named.length - 1, "other track")} get iced every time.` : `${quote(first.title!)} gets iced every time.`,
      body: `${quote(first.title!)}: ${why(first)}.${others.length ? ` Also: ${others.join(", ")}.` : ""}`,
      evidence: first.cold_plays + first.dig_ices >= 3 ? `Iced ${first.cold_plays + first.dig_ices} times, never warm.` : `Iced twice so far, never warm — an early read.`,
      strong: first.cold_plays + first.dig_ices >= 3,
    });
  }
  if (p.never_played.length > 0) {
    const [first, ...rest] = p.never_played;
    const others = rest.slice(0, 2).map((t) => quote(t.title));
    drafts.push({
      id: "never-played",
      title:
        p.never_played.length > 1
          ? `${plural(p.never_played.length, "track")} keep making your pool but never get played.`
          : `${quote(first.title)} keeps making your pool but never gets played.`,
      body: `${quote(first.title)} by ${first.artist} was in ${first.pools} pools.${others.length ? ` Also: ${others.join(", ")}.` : ""}`,
      evidence: first.pools >= STRONG_SETS ? `From ${n} pools against what you played.` : `In 2 pools so far — an early read.`,
      strong: first.pools >= STRONG_SETS,
    });
  }

  // Off-plan: how often, and when.
  const off = p.off_plan;
  const left = off.picks + off.requests;
  if (off.sets >= MIN_SETS && off.played > 0) {
    const detail = `${plural(off.picks, "off-plan pick")} and ${plural(off.requests, "guest request")} out of ${off.played} tracks${off.skipped ? `; ${plural(off.skipped, "planned track")} skipped` : ""}.`;
    drafts.push({
      id: "off-plan-rate",
      title:
        off.rate < 0.1
          ? "You stick to the plan."
          : off.rate < 0.25
            ? `About 1 in ${Math.round(1 / off.rate)} tracks you play wasn't in the plan.`
            : `You leave the plan a lot: ${pct(off.rate)} of what you play wasn't planned.`,
      body: `${pct(1 - off.rate)} of what you played was planned: ${detail}`,
      evidence: setsEvidence(off.sets, `${off.played} tracks played`),
      strong: off.sets >= STRONG_SETS,
    });
  }
  if (off.sets >= MIN_SETS && left >= OFF_PLAN_WHEN_MIN) {
    const buckets = Object.entries(off.by_time) as [TimeBucket, BucketCount][];
    const [lead, ...others] = [...buckets].sort((a, b) => b[1].rate - a[1].rate);
    const leads = lead[1].off_plan >= 3 && others.every(([, b]) => lead[1].rate >= BUCKET_LEAD * b.rate);
    if (leads) {
      const where: Record<TimeBucket, string> = off.edges_are_minutes
        ? { early: `in the first ${EDGE_MINUTES} minutes`, middle: "in the middle of the set", late: `in the last ${EDGE_MINUTES} minutes` }
        : { early: "early in the set", middle: "in the middle of the set", late: "near the end of the set" };
      const rest = others.reduce((acc, [, b]) => ({ played: acc.played + b.played, off: acc.off + b.off_plan }), { played: 0, off: 0 });
      drafts.push({
        id: "off-plan-when",
        title: `You leave the plan most ${where[lead[0]]}.`,
        body: `${pct(lead[1].rate)} of the tracks you play ${where[lead[0]]} weren't planned, against ${pct(rest.played ? rest.off / rest.played : 0)} the rest of the time (${lead[1].off_plan} of your ${left} off-plan tracks).`,
        evidence: setsEvidence(off.sets, `${left} off-plan tracks`),
        strong: off.sets >= STRONG_SETS,
      });
    }
  }

  // Ratings.
  const highRatings = sets.flatMap((s) => (s.rating != null && s.rating >= 4 ? [s.rating] : []));
  const best = highRatings.every((r) => r === 5) ? "5-star sets" : "best-rated sets (4–5 stars)";
  for (const c of p.ratings.comparisons) {
    const margin = RATING_MARGINS[c.metric];
    if (Math.abs(c.high - c.low) < margin) continue;
    const words = RATING_WORDS[c.metric];
    const strong = c.high_sets >= RATING_STRONG_SIDE && c.low_sets >= RATING_STRONG_SIDE;
    drafts.push({
      id: `rating-${c.metric === "off_plan" ? "off-plan" : c.metric === "minutes" ? "length" : c.metric}`,
      title: `Your ${best} ${c.high > c.low ? words.more : words.less}.`,
      body: `Sets you rated 4–5: ${words.value(c.high)} on average; sets rated 3 or less: ${words.value(c.low)}.`,
      evidence: strong
        ? `From ${c.high_sets} highly rated and ${c.low_sets} lower rated sets.`
        : `Only ${c.high_sets + c.low_sets} rated sets to compare so far — an early read.`,
      strong,
    });
  }

  const order = (id: string) => {
    const i = (INSIGHT_ORDER as readonly string[]).indexOf(id);
    return i < 0 ? INSIGHT_ORDER.length : i;
  };
  const sorted = drafts.sort((a, b) => order(a.id) - order(b.id));
  const early = sorted.filter((d) => !d.strong).slice(0, EARLY_SLOTS);
  const strong = sorted.filter((d) => d.strong).slice(0, MAX_INSIGHTS - early.length);
  const extra = sorted.filter((d) => !d.strong).slice(EARLY_SLOTS, EARLY_SLOTS + MAX_INSIGHTS - early.length - strong.length);
  return [...strong, ...early, ...extra].map(({ strong, ...insight }) => ({ ...insight, strength: strong ? "strong" : "early" }));
}
