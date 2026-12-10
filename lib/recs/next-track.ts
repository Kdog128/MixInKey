/**
 * "What's Next" recommendations: tracks that mix well out of a seed.
 *
 * Every source gathers candidates in parallel, and the engine waits at most
 * `budgetMs` for them (a slow source is left out, never waited on). The seed's
 * style profile is bounded the same way, and finding a mashup's original songs,
 * which comes first, gets a quarter of the budget:
 *   1. DJ sets: tracks played next to the seed in real tracklists (strongest signal)
 *   2. Beatport charts (DJ and genre) that include the seed
 *   3. The signed-in DJ's own Spotify playlists (co-occurrence with the seed)
 *   4. User-made public playlists (co-occurrence; Spotify if allowed, else Deezer)
 *   5. Last.fm track.getSimilar (on the original songs for DJ-mix segments and mashups)
 *   6. Last.fm artist.getSimilar → those artists' top tracks
 *   7. The `tracks_cache` pool
 * A track found by several sources is verified once, with a bonus. Candidates
 * are verified round-robin across sources (strongest source first in each
 * round) until there are twice `count` passing, and the best `count` by
 * blended score (`blendScore`) are returned.
 * A track sharing a Beatport chart with the seed gets a boost whatever its
 * source, and every pick is matched to its canonical Beatport release (title
 * with mix, label, BPM, key, link) when one is known for that recording, and
 * regraded with Beatport's BPM and key; a pick that then no longer mixes or
 * clears the bar gives way to the next best.
 * A candidate is only returned once it exists on Spotify, is a real release
 * (not a radio rip, stream upload or DJ-mix cut), isn't either track of the
 * pair or part of a mashup in it, has a known BPM and Camelot key that mix
 * from the seed, and matches the seed's style (`style.ts`). Picks rank by
 * the blended score (style first, then key, then BPM fit, then the sources'
 * own evidence, plus the popularity slider when set) and must clear a minimum
 * score: fewer picks beat filler. When nothing
 * passes, `empty` says why, so the UI never shows a bare "no suggestions".
 *
 * `gradeTracks` holds tracks found elsewhere (the Claude agent's verified
 * picks) to the same bar and, with a vibe, the same energy fit, and `styleTags` reads a track's style tags the way
 * grading does.
 */
import {
  getBpmCompatibility,
  getKeyCompatibility,
  parseMusicalKeyString,
  type CamelotKey,
  type KeyCompatibility,
} from "@/lib/camelot";
import { keysClash } from "@/lib/key-shift";
import type { LastFmSimilarTrack } from "@/lib/lastfm";
import { rankNextTracksFromCacheRows } from "@/lib/next-track-cache";
import { detectMixSegment, type MixSegmentInfo } from "@/lib/recs/mix-segment";
import {
  playlistQueries,
  rankCooccurrence,
  type CooccurringTrack,
  type ScannedPlaylist,
} from "@/lib/recs/playlists";
import {
  cleanTitle,
  displayTitle,
  foldText,
  isNonRelease,
  primaryArtist,
  splitArtists,
  titleVariants,
  trackKey,
} from "@/lib/recs/normalize";
import { personalLift, type PersonalSignals } from "@/lib/recs/personal";
import {
  beatportKey,
  chartLabel,
  chartReason,
  rankChartNeighbours,
  releaseTitle,
  type BeatportRelease,
  type ChartNeighbour,
} from "@/lib/recs/beatport";
import type { Defer, RecsProviders, TrackAnalysis } from "@/lib/recs/providers";
import { rankSetCooccurrence, setReason, type DjSet, type SetTrack } from "@/lib/recs/sets";
import { styleMatch, type StyleMatch, type StyleProfile } from "@/lib/recs/style";
import type { SpotifyTrackResult } from "@/lib/spotify-track";

export type NextTrackSource =
  | "sets"
  | "beatport_chart"
  | "own_playlists"
  | "playlists"
  | "lastfm_track"
  | "lastfm_artist"
  | "cache"
  | "agent"
  | "label_graph"
  | "new_releases";

export interface NextTrackSeed {
  spotify_id: string;
  camelot: string;
  bpm: number;
  name?: string;
  artist?: string;
  album?: string | null;
  release_date?: string | null;
}

export interface NextTrackPick {
  spotify_id: string;
  name: string;
  artist: string;
  image: string | null;
  bpm: number;
  camelot: string;
  compatibility: KeyCompatibility;
  source: NextTrackSource;
  /** One line on why this track was picked. */
  reason: string;
  /** BPM/key may describe a DJ-mix edit rather than the original. */
  low_confidence?: true;
  /** Source tracklist (Played in sets) and Beatport page (buy list). */
  links?: { tracklist?: string; beatport?: string };
  /** Record label, from Beatport. */
  label?: string | null;
  /** Blended score, 0–1 (`blendScore`). */
  score?: number;
  /** Released in the last `NEW_THIS_WEEK_DAYS` days (Spotify's release date). */
  new_this_week?: boolean;
  /** Every source that found it, strongest first; `source` is the first. */
  sources?: NextTrackSource[];
}

/** What the DJ asked for: an energy move and the popularity slider (0 = deep cuts, 100 = big records). */
export interface BlendContext {
  energy?: "up" | "down" | "steady";
  popularity?: number;
}

export type EmptyReasonCode =
  | "low_quality"
  | "new_release"
  | "no_similar_data"
  | "no_compatible"
  | "rate_limited"
  | "missing_metadata";

export interface NextTrackOutcome {
  tracks: NextTrackPick[];
  sources_used: NextTrackSource[];
  empty: { code: EmptyReasonCode; message: string } | null;
  seed: {
    mix_segment: boolean;
    mashup: boolean;
    low_confidence: boolean;
    /** Original songs looked up instead of the segment, as "Title — Artist". */
    originals: string[];
  };
  /** Things the DJ can do to get better results, e.g. reconnect Spotify. */
  notes: string[];
}

/** The other track of the pair being compared: never suggested, nor any song mashed into it. */
export interface PairedTrack {
  spotify_id: string;
  name?: string;
  artist?: string;
  album?: string | null;
}

export interface NextTrackOptions {
  providers: RecsProviders;
  pairedWith?: PairedTrack | null;
  count?: number;
  /** Spotify ids not to suggest (already shown, already in the set). */
  exclude?: Iterable<string>;
  /** Songs not to suggest in any release (the set so far): left out by title and artist, like the pair. */
  excludeSongs?: ReadonlyArray<{ name: string; artist: string }>;
  /** At most one pick per artist (any credited artist): verification goes on until there are enough artists. */
  onePerArtist?: boolean;
  /** Re-roll: more Last.fm breadth, looser BPM, and cache picks outside the seed's genres. */
  widen?: boolean;
  /** Signed-in DJ's Spotify token, to use their own playlists. */
  userToken?: string | null;
  /** Runs slow web research after the response (the route passes `after`). */
  defer?: Defer;
  now?: number;
  context?: BlendContext;
  /** Bridge mode: picks must also mix into this track, and its neighbours are candidates too. */
  target?: NextTrackSeed | null;
  /** How long sources may take to gather candidates (ms); slower ones are left out. */
  budgetMs?: number;
  /** Only these sources (default: all). */
  sources?: readonly NextTrackSource[];
  /** The DJ's 🔥/🧊 (`personal.ts`): lifts or drops verified picks after the bar. */
  personal?: PersonalSignals | null;
  /** Return up to this many of the verified picks (default `count`), so the caller can choose among them (variety). */
  pool?: number;
}

/**
 * Quality score weights (sum 1): style first, then key, then BPM, then the
 * source's own signal (co-occurrence strength, Last.fm match).
 */
export const QUALITY_WEIGHTS = { style: 0.45, key: 0.25, bpm: 0.15, signal: 0.15 } as const;
/**
 * DJ sets and the DJ's own playlists rank by their own signal first: "played
 * right after it in real sets" outranks a slightly better key match.
 */
const SIGNAL_LED = { style: 0.25, key: 0.2, bpm: 0.1, signal: 0.45 } as const;
const SOURCE_WEIGHTS: Partial<Record<NextTrackSource, typeof QUALITY_WEIGHTS | typeof SIGNAL_LED>> = {
  sets: SIGNAL_LED,
  own_playlists: SIGNAL_LED,
};
/** Below this a pick is filler and isn't shown. */
export const MIN_QUALITY = 0.55;
/** Minimum style evidence for any pick. */
export const MIN_STYLE = 0.4;
/**
 * Co-occurrence by people who chose the tracks counts as style evidence:
 * DJ's own playlists and Last.fm listeners. Public playlists and the cache
 * need real genre or artist evidence.
 */
const STYLE_FLOOR: Partial<Record<NextTrackSource, number>> = {
  sets: 0.7,
  beatport_chart: 0.7,
  own_playlists: 0.7,
  lastfm_track: 0.6,
  // A shared label or remix credit says something about the sound, if less than a shared set.
  label_graph: 0.5,
};
/** Extra source signal for sharing a Beatport chart with the seed. */
const CHART_BOOST = 0.25;
/** Extra source signal per additional source that found the same track. */
const MULTI_SOURCE_BONUS = 0.05;
/** With the popularity slider set, this share of the score is closeness to it. */
export const POPULARITY_WEIGHT = 0.1;
/**
 * Ranking lift after the bar, so the DJ's own playlists come first and what
 * DJs played in real sets next (`score` includes it; the bar doesn't).
 */
export const SOURCE_LIFT: Partial<Record<NextTrackSource, number>> = { own_playlists: 0.1, sets: 0.05 };
/** Sources gather in parallel for at most this long by default. */
export const SOURCE_BUDGET_MS = 8_000;
/** Share of the budget for finding a mashup's original songs, which comes before gathering. */
const ORIGINALS_SHARE = 0.25;
/** Verify up to this many times `count` passing picks, so the blend chooses across sources. */
const OVERFETCH = 2;
/** Strongest first: order of each verification round, and the primary source of a track found twice. */
export const SOURCE_PRIORITY: NextTrackSource[] = [
  "sets",
  "beatport_chart",
  "own_playlists",
  "playlists",
  "lastfm_track",
  "label_graph",
  "new_releases",
  "agent",
  "lastfm_artist",
  "cache",
];

export interface BlendSignals {
  /** Genre overlap or similar artists (`styleMatch`), floored by the source. */
  style: number;
  /** Camelot relation, 0–1 (the weaker of the two relations in bridge mode). */
  key: number;
  /** Tempo fit (`bpmFit`). */
  bpm: number;
  /** The sources' own evidence: co-occurrence strength, Last.fm similarity, chart strength, AI confidence, plus bonuses. */
  evidence: number;
  /** Closeness to the popularity slider, or null when it isn't set. */
  popularity: number | null;
}

/**
 * The blended score, 0–1: the source's weights (`QUALITY_WEIGHTS`, or
 * evidence-led for DJ sets and own playlists) over style, key, BPM fit and
 * evidence, with `POPULARITY_WEIGHT` given to the popularity slider when the
 * DJ set one.
 */
export function blendScore(signals: BlendSignals, source: NextTrackSource): number {
  const w = SOURCE_WEIGHTS[source] ?? QUALITY_WEIGHTS;
  const core = w.style * signals.style + w.key * signals.key + w.bpm * signals.bpm + w.signal * signals.evidence;
  return signals.popularity == null ? core : (1 - POPULARITY_WEIGHT) * core + POPULARITY_WEIGHT * signals.popularity;
}

/**
 * Tempo fit, 0–1: how close the tempos are (half/double time counts), and
 * with an energy direction, half of it is whether the track moves that way
 * (a faster tempo or an energy-boost key to build; the reverse to cool down;
 * the same tempo and key family to hold steady).
 */
export function bpmFit(
  seedBpm: number,
  bpm: number,
  keyType: KeyCompatibility["type"],
  energy?: BlendContext["energy"],
  /** `energyFit` of the two tracks' audio energy, when both are known: the direction, instead of tempo and key. */
  vibe?: number | null
): number {
  const closeness = seedBpm > 0 ? getBpmCompatibility(seedBpm, bpm) / 100 : 0.5;
  if (energy && vibe != null) return 0.5 * closeness + 0.5 * vibe;
  if (!energy || seedBpm <= 0) return closeness;
  const ratio = bpm / seedBpm;
  const delta = (ratio > 1.5 ? bpm / 2 : ratio < 0.75 ? bpm * 2 : bpm) - seedBpm;
  const rises = delta > 0.5 || keyType === "energy_boost";
  const falls = delta < -0.5 || keyType === "energy_drop";
  let direction: number;
  if (energy === "steady") {
    direction = Math.abs(delta) <= 1 && (keyType === "perfect" || keyType === "relative") ? 1 : Math.abs(delta) <= 2 ? 0.6 : 0.3;
  } else {
    const toward = energy === "up" ? rises && !falls : falls && !rises;
    const away = energy === "up" ? falls && !rises : rises && !falls;
    direction = toward ? 1 : away ? 0 : 0.5;
  }
  return 0.5 * closeness + 0.5 * direction;
}
/**
 * How well a change in audio energy (0–1) fits the vibe, 0–1. Same energy:
 * within ±0.15, best when equal. Build: a lift of 0.03–0.2 is ideal; flat is
 * 0.6, a bigger jump fades to 0.5, a drop to 0 by −0.1. Cool down mirrors it.
 */
export function energyFit(seed: number, track: number, energy: NonNullable<BlendContext["energy"]>): number {
  const delta = track - seed;
  if (energy === "steady") return Math.max(0, 1 - Math.abs(delta) / 0.15);
  const toward = energy === "up" ? delta : -delta;
  if (toward < 0) return Math.max(0, 0.6 + (toward / 0.1) * 0.6);
  if (toward < 0.03) return 0.6 + (toward / 0.03) * 0.4;
  return toward <= 0.2 ? 1 : Math.max(0.5, 1 - (toward - 0.2) / 0.3);
}

/**
 * A vibe is an explicit request, so after the bar its fit also moves the
 * score by up to ± half this: (energyFit − 0.5) × VIBE_WEIGHT.
 */
export const VIBE_WEIGHT = 0.3;
/** A pick's note when it moves the energy the way the DJ asked (`energyFit` ≥ this). */
const VIBE_NOTE_AT = 0.8;
const VIBE_NOTE: Record<NonNullable<BlendContext["energy"]>, string> = {
  steady: "Same energy",
  up: "Lifts the energy",
  down: "Brings the energy down",
};

/** Fewer public playlists than this from song searches → also search by artist + genre. */
const MIN_SONG_PLAYLISTS = 3;

/** Upper bound on Spotify searches one request may spend. */
export const MAX_SEARCHES_PER_REQUEST = 30;
/** Pitch range a DJ can cover: ±10% (±16% on a re-roll), or half/double time. */
export const MAX_BPM_GAP = 0.1;
const MAX_BPM_GAP_WIDE = 0.16;
/**
 * Pitch range for a key move that isn't clean (diagonal, two steps): ±6%
 * (±10% on a re-roll). A big tempo change and a loose key move are each
 * workable, but together they make a hard mix.
 */
export const MAX_BPM_GAP_LOOSE_KEY = 0.06;
/** The tempo window out of the seed for a pick in `key`: the full range for a clean key move, narrower otherwise. */
const seedGap = (run: Run, key: CamelotKey) =>
  keysClash(run.seedKey, key) ? (run.widen ? MAX_BPM_GAP : MAX_BPM_GAP_LOOSE_KEY) : run.widen ? MAX_BPM_GAP_WIDE : MAX_BPM_GAP;
/** Spotify searches per verification round. */
const SEARCH_CHUNK = 8;
const ANALYSIS_BATCH = 3;
const NEW_RELEASE_DAYS = 365;
/** "New this week": released this many days ago or less; such picks get `NEW_LIFT` after the bar. */
export const NEW_THIS_WEEK_DAYS = 7;
export const NEW_LIFT = 0.05;

interface Candidate {
  source: NextTrackSource;
  /** Other sources that found the same track. */
  alsoFrom?: NextTrackSource[];
  name: string;
  artist: string;
  /** Why the source suggested it (co-occurrence, similarity); style evidence is added on top. */
  reason: string;
  links?: NextTrackPick["links"];
  /** Known up front for cache rows, so no lookups are needed. */
  analysis?: TrackAnalysis;
  genres?: string[];
  /** The source's own signal, 0–1 (co-occurrence strength, Last.fm match). */
  weight?: number;
  /** Already resolved on Spotify (Spotify playlists), so no search is needed. */
  track?: SpotifyTrackResult;
}

interface Run {
  providers: RecsProviders;
  seedKey: CamelotKey;
  seedBpm: number;
  count: number;
  /** Keep one pick per artist while verifying and choosing (`NextTrackOptions.onePerArtist`). */
  onePerArtist: boolean;
  widen: boolean;
  seenIds: Set<string>;
  seenKeys: Set<string>;
  /** Verified picks so far, unranked. */
  passing: Graded[];
  picks: NextTrackPick[];
  searchesLeft: number;
  /** Similar tracks Last.fm returned, before verification. */
  similarFound: number;
  profile: StyleProfile;
  /** Songs never to suggest: the pair and the parts of any mashup in it. */
  blocked: Array<{ title: string; artists: string[] }>;
  /** Candidates that mixed but failed the style or quality bar. */
  rejected: number;
  /** Tracks sharing a Beatport chart with the seed → the chart they share. */
  chartBoost: Map<string, string>;
  context: BlendContext;
  /** Bridge mode: the track picks must also mix into. */
  target: { key: CamelotKey; bpm: number } | null;
  personal: PersonalSignals | null;
  /** With an energy direction: the seed's audio energy and the candidates' as they're looked up. */
  vibe: { seed: number | null; tracks: Map<string, number> } | null;
  /** Verification stops here (epoch ms), keeping what passed. */
  deadline: number;
  /** "Now" for release-date checks (epoch ms). */
  now: number;
  /** Picks the caller wants back (`NextTrackOptions.pool`, default `count`). */
  pool: number;
}

/**
 * How far apart two tempos are as a fraction, counting half/double time as a
 * match. (`getBpmCompatibility` scores every ratio under 2.1 as half-time, so
 * it can't be used as a filter.)
 */
export function bpmGap(a: number, b: number): number {
  const ratio = Math.max(a, b) / Math.min(a, b);
  return Math.min(ratio - 1, Math.abs(ratio / 2 - 1));
}

function isRecent(releaseDate: string | null | undefined, now: number, days = NEW_RELEASE_DAYS): boolean {
  const released = releaseDate ? Date.parse(releaseDate) : Number.NaN;
  return Number.isFinite(released) && released <= now && now - released < days * 86_400_000;
}

const songTitle = (title: string) => foldText(cleanTitle(title, { dropRemix: true }));

/** A song kept out of the picks, by title and credited artists. */
export interface BlockedSong {
  title: string;
  artists: string[];
}

/** The song a track is, plus the songs inside it when it's a mashup ("A / B"). */
export function songsIn(track: { name: string; artist: string; album?: string | null }): BlockedSong[] {
  const info = detectMixSegment(track);
  const artists = splitArtists(track.artist);
  return [track.name, ...info.originals.map((o) => o.title)].map((title) => ({ title: songTitle(title), artists }));
}

/** Whether a track is one of `blocked`, in any release, by a shared credited artist. */
export function inBlocked(blocked: readonly BlockedSong[], name: string, artist: string): boolean {
  const title = songTitle(name);
  const credits = new Set(splitArtists(artist).map(foldText));
  return blocked.some((b) => b.title === title && b.artists.some((a) => credits.has(foldText(a))));
}

/** The pair's tracks and the songs inside their mashups. */
const isBlocked = (run: Run, name: string, artist: string) => inBlocked(run.blocked, name, artist);

/** Why it fits: the source's own evidence, or style evidence where the source has none to offer. */
function fitReason(source: NextTrackSource, candidate: Candidate, style: StyleMatch): string {
  if (source === "cache" || source === "lastfm_artist") return style.evidence ?? candidate.reason;
  if (source === "playlists" && style.label) return `${candidate.reason} · ${style.label}`;
  return candidate.reason;
}

/** A track's style tags: its own genres (`genres` when the source had them), else its lead artist's. */
export async function styleTags(providers: RecsProviders, track: { id: string; artist: string }, genres?: string[]): Promise<string[]> {
  const own = genres ?? (await providers.trackGenres([track.id])).get(track.id) ?? [];
  return own.length > 0 ? own : providers.artistGenres(primaryArtist(track.artist)).catch(() => []);
}

interface Graded extends NextTrackPick {
  /** The ranking order: the blend plus the source's lift. */
  quality: number;
  /** `quality` at another key and BPM (Beatport's), or null when that falls under the bar. */
  regrade(key: CamelotKey, bpm: number): number | null;
}

/** The ranking fields of a graded pick: what's left is the pick itself. */
const shown = ({ quality: _quality, regrade: _regrade, ...pick }: Graded): NextTrackPick => pick;

/** Camelot relation, 0–1: from the seed, and in bridge mode the weaker of that and into the target. */
function keyScore(run: Run, key: CamelotKey): number {
  const from = getKeyCompatibility(run.seedKey, key).score / 100;
  return run.target ? Math.min(from, getKeyCompatibility(key, run.target.key).score / 100) : from;
}

type TrackRef = Pick<SpotifyTrackResult, "id" | "name" | "artist" | "image"> & {
  album: string | null;
  popularity?: number;
  release_date?: string | null;
};

/**
 * Why a key and BPM don't mix out of the seed within `seedGap` (and, in
 * bridge mode, cleanly into the target), or null when they do.
 */
function mixProblem(run: Run, key: CamelotKey, bpm: number): string | null {
  if (getKeyCompatibility(run.seedKey, key).type === "incompatible") return `key ${key.label} clashes with ${run.seedKey.label}`;
  if (run.seedBpm > 0 && bpmGap(run.seedBpm, bpm) > seedGap(run, key)) {
    return keysClash(run.seedKey, key)
      ? `${bpm} BPM is too far from ${run.seedBpm} for a ${run.seedKey.label} → ${key.label} key move`
      : `${bpm} BPM is too far from ${run.seedBpm}`;
  }
  if (!run.target) return null;
  // A bridge only helps if both hops mix cleanly (same key, relative, or ±1 energy step).
  if (keysClash(run.seedKey, key) || keysClash(key, run.target.key)) {
    return `key ${key.label} isn't a clean step from ${run.seedKey.label} to ${run.target.key.label}`;
  }
  if (run.target.bpm > 0 && bpmGap(bpm, run.target.bpm) > MAX_BPM_GAP) return `${bpm} BPM is too far from ${run.target.bpm}`;
  return null;
}

/** A pick with its quality score, or why it was dropped: it doesn't mix, isn't a release, or doesn't fit the style. */
/** A real release: not a radio rip, stream upload or DJ-mix cut. */
const isRelease = (track: TrackRef) => !isNonRelease(track.name, track.album) && !detectMixSegment(track).lowConfidence;

async function grade(run: Run, candidate: Candidate, track: TrackRef, analysis: TrackAnalysis): Promise<Graded | string> {
  const { source } = candidate;
  if (!analysis.camelot || analysis.bpm == null) return "no BPM and key";
  if (!isRelease(track)) {
    return "not a release (radio rip, stream upload or DJ-mix cut)";
  }
  const problem = mixProblem(run, analysis.camelot, analysis.bpm);
  if (problem) return problem;

  const trackEnergy = run.vibe?.tracks.get(track.id);
  const vibe = run.context.energy && run.vibe?.seed != null && trackEnergy != null ? energyFit(run.vibe.seed, trackEnergy, run.context.energy) : null;
  const tags = await styleTags(run.providers, track, candidate.genres);
  const match = styleMatch(run.profile, { artist: track.artist, genres: tags });
  const style = Math.max(match.score, STYLE_FLOOR[source] ?? 0);
  const chart = source === "beatport_chart" ? undefined : run.chartBoost.get(trackKey(track.name, track.artist));
  const alsoFrom = candidate.alsoFrom ?? [];
  // Chart and multi-source bonuses share one cap, so they can't outweigh the source's own evidence.
  const evidence = Math.min(1, (candidate.weight ?? 0) + Math.min(CHART_BOOST, (chart ? CHART_BOOST : 0) + MULTI_SOURCE_BONUS * alsoFrom.length));
  const popularity = run.context.popularity == null ? null : 1 - Math.abs((track.popularity ?? 50) - run.context.popularity) / 100;
  const blend = (key: CamelotKey, bpm: number) =>
    blendScore(
      {
        style,
        key: keyScore(run, key),
        bpm: bpmFit(run.seedBpm, bpm, getKeyCompatibility(run.seedKey, key).type, run.context.energy, vibe),
        evidence,
        popularity,
      },
      source
    );
  const quality = blend(analysis.camelot, analysis.bpm);
  if (style < MIN_STYLE || quality < MIN_QUALITY) {
    run.rejected++;
    return style < MIN_STYLE ? "doesn't match the seed's style" : "below the quality bar";
  }
  // Taste reorders what passed the bar; it never lets a weaker pick in.
  const personal = personalLift(run.personal, { id: track.id, name: track.name, artist: track.artist, genres: tags });
  if (personal === "iced") return "you 🧊'd it";
  // The vibe the DJ asked for comes first, so a long reason can't truncate it away.
  const fit = [
    vibe != null && vibe >= VIBE_NOTE_AT && run.context.energy && VIBE_NOTE[run.context.energy],
    fitReason(source, candidate, match),
    chart && `on ${chart}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const fresh = isRecent(track.release_date, run.now, NEW_THIS_WEEK_DAYS);
  const lift = (SOURCE_LIFT[source] ?? 0) + personal.lift + (vibe != null ? (vibe - 0.5) * VIBE_WEIGHT : 0) + (fresh ? NEW_LIFT : 0);
  const compatibility = getKeyCompatibility(run.seedKey, analysis.camelot);

  return {
    spotify_id: track.id,
    name: displayTitle(track.name),
    artist: track.artist,
    image: track.image,
    bpm: analysis.bpm,
    camelot: analysis.camelot.label,
    compatibility,
    source,
    reason: personal.reason ? `${fit} · ${personal.reason}` : fit,
    ...(candidate.links ? { links: candidate.links } : {}),
    score: Math.round(Math.max(0, Math.min(1, quality + lift)) * 1000) / 1000,
    sources: [source, ...alsoFrom],
    ...(fresh ? { new_this_week: true } : {}),
    quality: quality + lift,
    regrade: (key, bpm) => {
      const q = blend(key, bpm);
      return q < MIN_QUALITY ? null : q + lift;
    },
  };
}

function claim(run: Run, id: string, name: string, artist: string): boolean {
  const key = trackKey(name, artist);
  if (run.seenIds.has(id) || run.seenKeys.has(key) || isBlocked(run, name, artist)) return false;
  run.seenIds.add(id);
  run.seenKeys.add(key);
  return true;
}

/**
 * Search and verify BPM/key in the given order, in chunks, until there are
 * `count × OVERFETCH` passing picks or the deadline passes. Once the search
 * budget is spent, only candidates that already have their Spotify track
 * (cache, playlists) are left to check. Passing picks collect in `run.passing`.
 */
async function verify(run: Run, candidates: Candidate[]): Promise<void> {
  // A caller that chooses among the picks (variety: `pool`) needs that many plus `count` to choose from.
  const wanted = Math.max(run.count * OVERFETCH, run.pool + run.count);
  // With one pick per artist, a run of tracks by one artist doesn't count towards the picks wanted.
  const passed = () => (run.onePerArtist ? byDistinctArtists(run.passing).length : run.passing.length);
  const queue = candidates.filter((c) => !run.seenKeys.has(trackKey(c.name, c.artist)));
  const done = () => passed() >= wanted || Date.now() > run.deadline;
  const consider = async (items: Array<{ candidate: Candidate; track: TrackRef; analysis: TrackAnalysis }>) => {
    const graded = await Promise.all(items.map((i) => grade(run, i.candidate, i.track, i.analysis)));
    run.passing.push(...graded.filter((g): g is Graded => typeof g !== "string"));
  };

  for (let i = 0; i < queue.length && !done(); ) {
    // Once the search budget is spent, candidates that come with their Spotify track are still checked.
    const searching = run.searchesLeft > 0;
    const slice = queue.slice(i, i + (searching ? Math.min(SEARCH_CHUNK, run.searchesLeft) : SEARCH_CHUNK));
    i += slice.length;
    const chunk = searching ? slice : slice.filter((c) => c.track);
    if (chunk.length === 0) continue;
    run.searchesLeft -= chunk.filter((c) => !c.track).length;

    const found = await Promise.all(chunk.map((c) => c.track ?? run.providers.searchTrack(c.name, c.artist)));
    const resolved = chunk.flatMap((candidate, j) => {
      const track = found[j];
      // A remix the evidence names is that remix: a search that only found the song's original doesn't stand in for it.
      // (Search already checked the artist, so only the title is compared.)
      const wrongRecording = track && !candidate.track && namesRecording(candidate.name) && !sameRecording(track.name, candidate.name);
      return track && !wrongRecording && claim(run, track.id, track.name, track.artist) ? [{ candidate, track }] : [];
    });

    // Analyse in rank order and stop once there are enough picks, so a cached
    // lower-ranked track can't crowd out a stronger one that needs a lookup.
    const cached = await run.providers.cachedAnalysis(resolved.filter((r) => !r.candidate.analysis).map((r) => r.track.id));
    for (let k = 0; k < resolved.length && !done(); ) {
      const batch = resolved.slice(k, k + ANALYSIS_BATCH);
      k += batch.length;
      const [analyses] = await Promise.all([
        Promise.all(
          batch.map((r) => {
            const known = r.candidate.analysis ?? cached.get(r.track.id);
            return known?.camelot ? known : run.providers.lookupAnalysis(r.track.id);
          })
        ),
        // A vibe needs each candidate's energy; one lookup per batch, alongside the analyses, never past
        // the deadline (without it, the pick is scored on tempo and key).
        run.vibe?.seed != null &&
          inTime("energies", Math.max(0, run.deadline - Date.now()), run.providers.energies(batch.map((r) => r.track.id)), new Map()).then(
            (energies) => energies.forEach((e, id) => run.vibe!.tracks.set(id, e))
          ),
      ]);
      await consider(batch.map((r, j) => ({ ...r, analysis: analyses[j] })));
    }
  }
}

/** A recording's key: the song with its remix credit kept (versions like "Extended Mix" still dropped), and the lead artist. */
const recordingKey = (name: string, artist: string) => `${foldText(cleanTitle(name))}::${foldText(primaryArtist(artist))}`;

/** Whether a candidate names a particular recording (a remix, rework or edit credit), not just the song. */
const namesRecording = (name: string) => foldText(cleanTitle(name)) !== foldText(cleanTitle(name, { dropRemix: true }));

/**
 * One list per source, merged: a recording found twice is verified once,
 * under its strongest source. Different recordings of a song (the original
 * and a remix) stay separate candidates, each with its own source and
 * evidence; the run still returns at most one of them (`claim`).
 */
function mergeCandidates(lists: Candidate[][]): Candidate[][] {
  const byKey = new Map<string, Candidate>();
  const merged = lists.map((list) =>
    list.filter((candidate) => {
      const key = recordingKey(candidate.name, candidate.artist);
      const first = byKey.get(key);
      if (!first) {
        byKey.set(key, candidate);
        return true;
      }
      if (first.source !== candidate.source && !first.alsoFrom?.includes(candidate.source)) {
        first.alsoFrom = [...(first.alsoFrom ?? []), candidate.source];
      }
      // A track and its analysis travel together: another release's BPM and key would mislabel it.
      // Only a real release is adopted (the key ignores edits, so it may be a "- Mixed" cut), and
      // it replaces one that isn't, which grading would reject.
      if (candidate.track && isRelease(candidate.track) && (!first.track || !isRelease(first.track))) {
        Object.assign(first, { track: candidate.track, analysis: candidate.analysis });
      } else if (first.track && first.track.id === candidate.track?.id) first.analysis ??= candidate.analysis;
      first.genres ??= candidate.genres;
      return false;
    })
  );
  return merged;
}

/** First non-empty getSimilar across title variants (as credited, then without the remix). */
async function similarFor(run: Run, title: string, artist: string): Promise<LastFmSimilarTrack[]> {
  for (const variant of titleVariants(title)) {
    const similar = await run.providers.similarTracks(variant, artist, run.widen ? 50 : 30);
    if (similar.length > 0) return similar;
  }
  return [];
}

/** Spotify versions of a mashup's original songs, trying the named remixer first; no search starts after `until` (epoch ms). */
async function resolveOriginals(run: Run, segment: MixSegmentInfo, until: number): Promise<SpotifyTrackResult[]> {
  const found = await Promise.all(
    segment.originals.map(async ({ title, remixer }) => {
      const credits = [...new Set([remixer, ...segment.artists].filter((a): a is string => Boolean(a)))];
      for (const artist of credits.slice(0, 4)) {
        if (run.searchesLeft <= 0 || Date.now() > until) break;
        run.searchesLeft--;
        const track = await run.providers.searchTrack(title, artist);
        if (track) return track;
      }
      return null;
    })
  );
  return found.filter((t): t is NonNullable<typeof t> => t !== null);
}

function interleave<T>(lists: T[][]): T[] {
  const out: T[] = [];
  for (let i = 0; lists.some((list) => i < list.length); i++) {
    for (const list of lists) if (i < list.length) out.push(list[i]);
  }
  return out;
}

/** Candidates per verification round: evidence-led sources go twice as deep, so adding sources can't starve them. */
const VERIFY_SHARE: Partial<Record<NextTrackSource, number>> = { sets: 2, own_playlists: 2 };

/** Round-robin across source lists for verification, `VERIFY_SHARE` (default 1) from each per round. */
function byRound(lists: Candidate[][]): Candidate[] {
  const out: Candidate[] = [];
  const at = lists.map(() => 0);
  while (lists.some((list, i) => at[i] < list.length)) {
    lists.forEach((list, i) => {
      const share = list.length > 0 ? (VERIFY_SHARE[list[0].source] ?? 1) : 1;
      out.push(...list.slice(at[i], at[i] + share));
      at[i] += share;
    });
  }
  return out;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function playlistReason(track: CooccurringTrack, seedTitle: string, own: boolean, artist: string): string {
  if (own) {
    return track.playlists === 1
      ? `Next to “${seedTitle}” in your playlist “${track.example}”`
      : `Next to “${seedTitle}” in ${track.playlists} of your playlists`;
  }
  if (track.anchor === "artist") return `In ${plural(track.playlists, "public playlist")} alongside ${artist}`;
  return track.after > 0
    ? `Played right after “${seedTitle}” in ${plural(track.after, "public playlist")}`
    : `Next to “${seedTitle}” in ${plural(track.playlists, "public playlist")}`;
}

/** Pasted text has no page to link back to. */
const linkTo = (url: string | undefined) => (url ? { links: { tracklist: url } } : {});

function fromSets(run: Run, sets: DjSet[], seeds: SetTrack[], now: number): Candidate[] {
  const ranked = rankSetCooccurrence(sets, seeds, now);
  run.similarFound += ranked.length;
  return ranked.slice(0, 30).map((n) => ({
    source: "sets",
    name: n.title,
    artist: n.artist,
    weight: n.strength,
    reason: setReason(n),
    ...linkTo(n.sets.find((set) => /^https?:\/\//.test(set.url))?.url),
  }));
}

/** Words that name a version, not a remixer: "(Radio Edit)" is no one's remix. */
const VERSION_NAME = /^(?:radio|extended|club|original|single|album|short|clean|explicit|vip|dub|re)$/i;

/**
 * The remixer named in a title, "Witch Doctor (Hot Since 82 Remix)" or
 * "Witch Doctor - Hot Since 82 Remix" → "Hot Since 82"; null when there's
 * none, or the credit is a version ("Radio Edit").
 */
function remixerIn(title: string): string | null {
  const credit =
    title.match(/[([]\s*([^)\]]+?)\s+(?:remix|rework|re-?edit|edit)\b[^)\]]*[)\]]/i) ??
    title.match(/\s[-–—]\s+([^-–—()[\]]+?)\s+(?:remix|rework|re-?edit|edit)\b/i);
  const remixer = credit?.[1]?.trim();
  return remixer && !VERSION_NAME.test(remixer) ? remixer : null;
}

/**
 * The label & remixer graph around the seed: remixes its artists made for
 * others, the remixer's own tracks when the seed is a remix, and other
 * tracks on its label (from its Beatport release, when that release is the
 * seed's own recording).
 */
async function fromLabelGraph(run: Run, title: string, artist: string, found: BeatportRelease | null): Promise<Candidate[]> {
  const artists = splitArtists(artist).slice(0, 2);
  // Releases are found by song, so this may be another mix: its remixer and label aren't the seed's.
  const release = found && sameRecording(title, releaseTitle(found)) ? found : null;
  const remixer = (release?.mix ? remixerIn(`(${release.mix})`) : null) ?? remixerIn(title);
  const [remixes, byRemixer, onLabel] = await Promise.all([
    Promise.all(artists.map((a) => run.providers.remixesBy(a).catch(() => []))),
    remixer ? run.providers.artistTopTracks(remixer, 10).catch(() => []) : [],
    release?.label ? run.providers.labelTracks(release.label).catch(() => []) : [],
  ]);
  const candidates: Candidate[] = [
    ...interleave(remixes.map((list, i) => list.map((t): Candidate => ({ source: "label_graph", name: t.name, artist: t.artist, track: t, weight: 0.5, reason: `A ${artists[i]} remix` })))),
    ...byRemixer.map((t): Candidate => ({ source: "label_graph", name: t.name, artist: t.artist, weight: 0.4, reason: `By ${remixer}, who remixed it` })),
    ...onLabel.map((t): Candidate => ({ source: "label_graph", name: t.name, artist: t.artist, track: t, weight: 0.4, reason: `Also on ${release!.label}` })),
  ];
  run.similarFound += candidates.length;
  return candidates.slice(0, 30);
}

/** This week's releases by the seed's artists and their Last.fm-similar artists (Spotify's new-releases feed). */
async function fromNewReleases(run: Run, artists: string[], profile: Promise<StyleProfile>): Promise<Candidate[]> {
  const similar = (await profile).similar.slice(0, 15).map((s) => s.name);
  const fresh = (await run.providers.newReleases([...artists, ...similar])).filter((t) => isRecent(t.release_date, run.now, NEW_THIS_WEEK_DAYS));
  run.similarFound += fresh.length;
  return fresh
    .slice(0, 20)
    .map((t) => ({ source: "new_releases", name: t.name, artist: t.artist, track: t, weight: 0.4, reason: `New from ${primaryArtist(t.artist)} this week` }));
}

function fromCharts(run: Run, neighbours: ChartNeighbour[]): Candidate[] {
  run.similarFound += neighbours.length;
  return neighbours
    .slice(0, 30)
    .map((n) => ({ source: "beatport_chart", name: n.title, artist: n.artist, weight: n.strength, reason: chartReason(n) }));
}

/** Same recording: same song and the same remix (or none), whatever the edit ("Extended Mix", "Radio Edit"). */
/** Same recording: the same song and remix (or none), whatever the edit ("Extended Mix"). */
export const sameRecording = (a: string, b: string) => foldText(cleanTitle(a)) === foldText(cleanTitle(b));

/**
 * `pick` as its canonical Beatport release: title with mix, label, link, and
 * Beatport's BPM/key, regraded. Null, with a note, when Beatport's key or BPM
 * no longer mixes (in bridge mode, cleanly on both hops) or under the bar.
 */
function asRelease(run: Run, pick: Graded, release: BeatportRelease, notes: string[]): Graded | null {
  const key = beatportKey(release.key) ?? parseMusicalKeyString(pick.camelot);
  const bpm = release.bpm ?? pick.bpm;
  const quality = key && !mixProblem(run, key, bpm) ? pick.regrade(key, bpm) : null;
  if (!key || quality == null) {
    notes.push(`Left out “${pick.name}”: Beatport lists it at ${bpm} BPM in ${key?.label ?? pick.camelot}.`);
    return null;
  }
  return {
    ...pick,
    name: releaseTitle(release),
    artist: release.artists.join(", "),
    bpm,
    camelot: key.label,
    compatibility: getKeyCompatibility(run.seedKey, key),
    label: release.label,
    links: { ...pick.links, beatport: release.url },
    score: Math.round(Math.max(0, Math.min(1, quality)) * 1000) / 1000,
    quality,
  };
}

const artistsOf = (track: { artist: string }) => splitArtists(track.artist).map(foldText);

/** Whether `track` shares a credited artist with any of `picks` (case and accents folded). */
function sharesArtist(track: { artist: string }, picks: ReadonlyArray<{ artist: string }>): boolean {
  const taken = new Set(picks.flatMap(artistsOf));
  return artistsOf(track).some((a) => taken.has(a));
}

/** The best pick per artist, best first: a track sharing an artist with a better one is left out. */
function byDistinctArtists<T extends { artist: string; quality?: number }>(picks: readonly T[]): T[] {
  const kept: T[] = [];
  for (const pick of [...picks].sort((a, b) => (b.quality ?? 0) - (a.quality ?? 0))) if (!sharesArtist(pick, kept)) kept.push(pick);
  return kept;
}

/**
 * The best `want` passing picks (one per artist when the run asks), each as
 * its Beatport release when one is known for that recording (`asRelease`).
 * Every passing pick is regraded with its cached release before choosing, so
 * a correction that raises or sinks a pick decides its place; one Beatport
 * rules out gives way to the next best. Paid research for releases not
 * cached yet is scheduled only for the picks shown.
 */
async function releasedPicks(run: Run, want: number, notes: string[], defer?: Defer): Promise<NextTrackPick[]> {
  const tracks = (picks: readonly Graded[]) => picks.map((p) => ({ title: p.name, artist: p.artist }));
  const cached = await run.providers
    .beatportReleases(tracks(run.passing), { defer, research: false })
    .catch(() => new Map<string, BeatportRelease>());
  const releaseOf = (pick: Graded) => {
    const release = cached.get(trackKey(pick.name, pick.artist));
    return release && sameRecording(pick.name, releaseTitle(release)) ? release : null;
  };
  const left: Array<{ pick: Graded; why: string[] }> = [];
  const looked = run.passing.flatMap((pick) => {
    const release = releaseOf(pick);
    if (!release) return [pick];
    const why: string[] = [];
    const swapped = asRelease(run, pick, release, why);
    if (!swapped) left.push({ pick, why });
    return swapped ? [swapped] : [];
  });
  const best = looked.sort((a, b) => b.quality - a.quality);
  const chosen = (run.onePerArtist ? byDistinctArtists(best) : best).slice(0, want);
  // Say why a pick is missing only when it would otherwise have been shown.
  const cut = chosen.length < want ? -Infinity : chosen[chosen.length - 1].quality;
  for (const { pick, why } of left) if (pick.quality > cut) notes.push(...why);
  const unresearched = chosen.filter((pick) => !cached.has(trackKey(pick.name, pick.artist)));
  if (unresearched.length > 0) void run.providers.beatportReleases(tracks(unresearched), { defer }).catch(() => undefined);
  return chosen.map(shown);
}

function fromPlaylists(
  run: Run,
  playlists: ScannedPlaylist[],
  seeds: Array<{ title: string; artist: string; spotify_id?: string }>,
  seedTitle: string,
  source: "own_playlists" | "playlists",
  anchorArtists: string[]
): Candidate[] {
  const unique = [...new Map(playlists.map((p) => [`${p.source}:${p.id}`, p])).values()];
  const ranked = rankCooccurrence(unique, seeds, { anchorArtists });
  run.similarFound += ranked.length;
  const own = source === "own_playlists";
  return ranked.slice(0, 40).map((t) => ({
    source,
    name: t.title,
    artist: t.artist,
    track: t.spotify,
    weight: t.strength,
    reason: playlistReason(t, seedTitle, own, primaryArtist(anchorArtists[0] ?? t.artist)),
  }));
}

async function fromPublicPlaylists(
  run: Run,
  seeds: Array<{ title: string; artist: string; spotify_id?: string }>,
  lookups: Array<{ title: string; artist: string }>,
  artists: string[],
  seedTitle: string
): Promise<Candidate[]> {
  const queries = playlistQueries(lookups.map((l) => ({ title: cleanTitle(l.title, { dropRemix: true }), artist: l.artist })), null);
  const playlists = (await Promise.all(queries.songs.map((q) => run.providers.publicPlaylists(q)))).flat();
  if (playlists.length < MIN_SONG_PLAYLISTS && artists[0]) {
    const genre = (await run.providers.artistGenres(artists[0]).catch(() => []))[0] ?? null;
    const { artist: artistQuery } = playlistQueries(lookups, genre);
    if (artistQuery) playlists.push(...(await run.providers.publicPlaylists(artistQuery)));
  }
  return fromPlaylists(run, playlists, seeds, seedTitle, "playlists", artists);
}

async function fromSimilarTracks(
  run: Run,
  lookups: Array<{ title: string; artist: string }>,
  seedTitle: string
): Promise<Candidate[]> {
  const lists = await Promise.all(lookups.map(({ title, artist }) => similarFor(run, title, artist)));
  const similar = interleave(lists);
  run.similarFound += similar.length;
  return similar.map((t) => ({
    source: "lastfm_track",
    name: t.name,
    artist: t.artist,
    weight: t.match,
    reason: `Last.fm listeners pair it with “${seedTitle}”`,
  }));
}

async function fromSimilarArtists(run: Run, artists: string[]): Promise<Candidate[]> {
  const perSeedArtist = await Promise.all(
    artists.slice(0, 2).map(async (artist) =>
      (await run.providers.similarArtists(artist, 10)).map((similar) => ({ ...similar, seed: artist }))
    )
  );
  const similarArtists = [...new Map(interleave(perSeedArtist).map((a) => [a.name.toLowerCase(), a])).values()]
    .filter((a) => !artists.some((seed) => seed.toLowerCase() === a.name.toLowerCase()))
    .slice(0, run.widen ? 10 : 6);

  const topTracks = await Promise.all(
    similarArtists.map(async (similar) =>
      (await run.providers.artistTopTracks(similar.name, 3)).map(
        (t): Candidate => ({
          source: "lastfm_artist",
          name: t.name,
          artist: t.artist,
          reason: `${similar.name} is similar to ${similar.seed} on Last.fm`,
        })
      )
    )
  );
  const candidates = interleave(topTracks);
  run.similarFound += candidates.length;
  return candidates;
}

/** Cache rows that mix from the seed, held to the same style and quality bar as every other source. */
async function fromCachePool(run: Run, seed: NextTrackSeed): Promise<Candidate[]> {
  const rows = await run.providers.cachePool();
  const byId = new Map(rows.map((row) => [row.spotify_id, row]));
  const ranked = rankNextTracksFromCacheRows(
    { spotify_id: seed.spotify_id, camelot: run.seedKey.label, bpm: run.seedBpm },
    run.seedKey,
    rows,
    run.seenIds,
    rows.length,
    { relaxGenres: true }
  );
  return ranked.flatMap((t): Candidate[] => {
    const key = parseMusicalKeyString(t.camelot);
    if (t.bpm == null || !key) return [];
    return [
      {
        source: "cache",
        name: t.name,
        artist: t.artist,
        reason: "Already analysed in MixInKey",
        track: { id: t.spotify_id, name: t.name, artist: t.artist, image: t.image, album: "" } as SpotifyTrackResult,
        analysis: { bpm: t.bpm, camelot: key },
        genres: byId.get(t.spotify_id)?.genres ?? [],
      },
    ];
  });
}

function emptyReason(
  run: Run,
  seedTitle: string,
  releaseDate: string | null | undefined,
  now: number
): NonNullable<NextTrackOutcome["empty"]> {
  const cacheNote = `nothing in the cache mixes from ${run.seedKey.label}`;
  if (seedTitle && run.rejected > 0) {
    return {
      code: "low_quality",
      message: `Nothing that mixes from ${run.seedKey.label} matched the style of “${cleanTitle(seedTitle)}” closely enough, so there are no filler picks. Roll the dice to look wider.`,
    };
  }
  if (!seedTitle) {
    return {
      code: "missing_metadata",
      message: `Couldn’t read this track’s title and artist, and ${cacheNote}.`,
    };
  }
  if (run.providers.rateLimited()) {
    return {
      code: "rate_limited",
      message: "Spotify is rate-limiting lookups right now. Try again in a minute.",
    };
  }
  if (run.similarFound > 0) {
    return {
      code: "no_compatible",
      message: `Found ${run.similarFound} similar tracks, but none with a verified BPM and key that mix from ${run.seedKey.label}.`,
    };
  }
  if (isRecent(releaseDate, now)) {
    return {
      code: "new_release",
      message: `Not enough data for this new release yet. Last.fm has no listening history for it, and ${cacheNote}.`,
    };
  }
  return {
    code: "no_similar_data",
    message: `Last.fm has no similar tracks or artists for this one, and ${cacheNote}.`,
  };
}

/**
 * The seed's genres (cache + every credited artist's tags) and Last.fm's similar artists. With `ms`,
 * a lookup that takes longer is left out, so a slow Last.fm can't hold up verification.
 */
async function styleProfile(
  providers: RecsProviders,
  spotifyId: string,
  title: string,
  artists: string[],
  ms?: number
): Promise<StyleProfile> {
  const timely = <T>(label: string, work: Promise<T>, fallback: T) => (ms == null ? work.catch(() => fallback) : inTime(label, ms, work, fallback));
  const [cached, tags, similar] = await Promise.all([
    timely("seed genres", providers.trackGenres([spotifyId]).then((m) => m.get(spotifyId) ?? []), []),
    Promise.all(artists.slice(0, 3).map((a) => timely(`genres for ${a}`, providers.artistGenres(a), []))),
    Promise.all(
      artists.slice(0, 2).map(async (a) => (await timely(`artists like ${a}`, providers.similarArtists(a, 15), [])).map((s) => ({ ...s, seed: a })))
    ),
  ]);
  return { title, artists, genres: [...cached, ...tags.flat()], similar: similar.flat() };
}

/** Picks without cover art get it from track metadata (at most one lookup per pick). */
async function fillArtwork(run: Run): Promise<void> {
  await Promise.all(
    run.picks.map(async (pick, i) => {
      if (pick.image) return;
      const meta = await run.providers.trackMetadata(pick.spotify_id).catch(() => null);
      if (meta?.image) run.picks[i] = { ...pick, image: meta.image };
    })
  );
}

/** The seed as the engine sees it (names from metadata, mix-segment info) and an empty run for it. */
async function newRun(
  seed: NextTrackSeed,
  {
    providers,
    pairedWith = null,
    count = 3,
    exclude = [],
    excludeSongs = [],
    widen = false,
    onePerArtist = false,
    context = {},
    target = null,
    budgetMs = SOURCE_BUDGET_MS,
    personal = null,
    now = Date.now(),
    pool,
  }: NextTrackOptions
) {
  const seedKey = parseMusicalKeyString(seed.camelot);
  if (!seedKey) throw new Error(`Invalid Camelot key: ${seed.camelot}`);
  const targetKey = target ? parseMusicalKeyString(target.camelot) : null;
  if (target && !targetKey) throw new Error(`Invalid Camelot key: ${target.camelot}`);

  const needsMeta = !seed.name || !seed.artist || seed.album == null || seed.release_date == null;
  // Another release of the pair is the same track, so it's left out by song too: look up its name if the caller
  // didn't send it. It only sharpens what's left out, so it gets a quarter of the budget, alongside the seed's.
  const pairedMeta =
    pairedWith && !(pairedWith.name && pairedWith.artist)
      ? inTime("paired metadata", budgetMs / 4, providers.trackMetadata(pairedWith.spotify_id), null)
      : Promise.resolve(null);
  const meta = needsMeta ? await providers.trackMetadata(seed.spotify_id).catch(() => null) : null;
  const name = seed.name || meta?.name || "";
  const artist = seed.artist || meta?.artist || "";
  const album = seed.album ?? meta?.album ?? null;
  const releaseDate = seed.release_date ?? meta?.release_date ?? null;
  const segment = detectMixSegment({ name, artist, album });
  const paired = pairedWith ? { ...pairedWith, ...(await pairedMeta) } : null;

  const run: Run = {
    providers,
    seedKey,
    seedBpm: seed.bpm,
    count,
    onePerArtist,
    widen,
    seenIds: new Set([seed.spotify_id, ...(pairedWith ? [pairedWith.spotify_id] : []), ...exclude]),
    seenKeys: new Set(name && artist ? [trackKey(name, artist)] : []),
    passing: [],
    picks: [],
    searchesLeft: MAX_SEARCHES_PER_REQUEST,
    similarFound: 0,
    profile: { title: cleanTitle(name), artists: [], genres: [], similar: [] },
    blocked: [
      ...(name && artist ? songsIn({ name, artist, album }) : []),
      ...(paired?.name && paired.artist ? songsIn({ name: paired.name, artist: paired.artist, album: paired.album }) : []),
      ...excludeSongs.flatMap((song) => songsIn(song)),
    ],
    rejected: 0,
    chartBoost: new Map(),
    context,
    target: targetKey && target ? { key: targetKey, bpm: target.bpm } : null,
    personal,
    vibe: context.energy ? { seed: null, tracks: new Map() } : null,
    // Verification gets the rest of a generous window after gathering.
    deadline: Date.now() + budgetMs * 2.5,
    now,
    pool: Math.max(count, pool ?? count),
  };
  if (target) {
    run.seenIds.add(target.spotify_id);
    if (target.name && target.artist) {
      run.seenKeys.add(trackKey(target.name, target.artist));
      run.blocked.push(...songsIn({ name: target.name, artist: target.artist, album: target.album }));
    }
  }
  return { run, name, artist, album, releaseDate, segment };
}

/** `work`'s result, or `fallback` if it fails or takes longer than `ms` (late work carries on, unused). */
async function inTime<T>(label: string, ms: number, work: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => {
      console.warn(`[recs] ${label} took longer than ${ms} ms; continuing without it`);
      resolve(fallback);
    }, ms);
  });
  try {
    return await Promise.race([work.catch(() => fallback), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** A source's results, or none (`[]`) if it fails or takes longer than `ms`. */
const within = <T>(source: NextTrackSource, ms: number, work: () => Promise<T[]>): Promise<T[]> =>
  inTime(source, ms, Promise.resolve().then(work), []);

export async function recommendNextTracks(seed: NextTrackSeed, options: NextTrackOptions): Promise<NextTrackOutcome> {
  const { providers, count = 3, userToken = null, defer, now = Date.now(), target = null, budgetMs = SOURCE_BUDGET_MS } = options;
  const started = Date.now();
  const allowed = (source: NextTrackSource) => !options.sources || options.sources.includes(source);
  /** A gatherer for an allowed source, bounded by what's left of the budget. */
  const ask = <T>(source: NextTrackSource, work: () => Promise<T[]>): Promise<T[]> =>
    allowed(source) ? within(source, left(), work) : Promise.resolve([]);
  const { run, name, artist, releaseDate, segment } = await newRun(seed, options);
  // A vibe compares audio energy: the seed's is read while the sources gather, within the same budget
  // (unknown, the vibe falls back to tempo and key).
  const seedEnergy = run.vibe
    ? inTime("seed energy", budgetMs, providers.energies([seed.spotify_id]), new Map<string, number>()).then(
        (energies) => (run.vibe!.seed = energies.get(seed.spotify_id) ?? null)
      )
    : null;
  const notes: string[] = [];
  const left = () => Math.max(0, budgetMs - (Date.now() - started));

  let originals: Array<{ title: string; artist: string }> = [];
  const lists: Candidate[][] = [];
  if (name && artist) {
    if (segment.lowConfidence) {
      // Gathering waits on these, so they get a share of the budget; without them, the titles stand in.
      const ms = budgetMs * ORIGINALS_SHARE;
      const found = await inTime("originals", ms, resolveOriginals(run, segment, Date.now() + ms), []);
      for (const t of found) {
        run.seenIds.add(t.id);
        run.seenKeys.add(trackKey(t.name, t.artist));
      }
      originals = found.map((t) => ({ title: t.name, artist: t.artist }));
    }
    const lookups = segment.lowConfidence
      ? originals.length > 0
        ? [...originals]
        : segment.originals.map((o) => ({ title: o.title, artist: o.remixer ?? primaryArtist(artist) }))
      : [{ title: name, artist }];
    // Bridge mode: what's played around the target counts too.
    if (target?.name && target.artist) lookups.push({ title: target.name, artist: target.artist });
    const seedTitle = segment.lowConfidence ? lookups.map((l) => cleanTitle(l.title)).join(" / ") : cleanTitle(name);
    const seedArtists = segment.lowConfidence ? segment.artists : splitArtists(artist);
    // A bridge's target helps find candidates (its artists, sets and playlists), but picks keep Track 1's style.
    const artists = [...new Set([...seedArtists, ...(target?.artist ? splitArtists(target.artist) : [])])];
    const seeds = [{ title: name, artist, spotify_id: seed.spotify_id }, ...lookups];
    const own = userToken
      ? ask("own_playlists", async () => {
          const playlists = await providers.ownPlaylists(userToken).catch(() => null);
          if (!playlists) {
            notes.push("Reconnect Spotify so What’s Next can use your own playlists.");
            return [];
          }
          return fromPlaylists(run, playlists, seeds, seedTitle, "own_playlists", []);
        })
      : Promise.resolve([]);
    // Every source starts at once under the same budget, so a slow one can't starve the rest.
    const profileP = styleProfile(providers, seed.spotify_id, seedTitle, seedArtists, left());
    const [profile, sets, beatport, ...gathered] = await Promise.all([
      profileP,
      ask("sets", async () =>
        (await Promise.all(lookups.map((l) => providers.djSets(l.title, l.artist, { defer }).catch(() => [])))).flat()
      ),
      // Charts also boost picks from other sources, so they're read even when not a source themselves.
      within("beatport_chart", left(), () =>
        Promise.all(lookups.map((l) => providers.beatportCharts(l.title, l.artist, { defer }).catch(() => null)))
      ),
      own,
      ask("playlists", () => fromPublicPlaylists(run, seeds, lookups, artists, seedTitle)),
      ask("lastfm_track", () => fromSimilarTracks(run, lookups, seedTitle)),
      ask("label_graph", async () => {
        const releases = await providers.beatportReleases([{ title: name, artist }], { defer }).catch(() => new Map<string, BeatportRelease>());
        return fromLabelGraph(run, name, artist, releases.get(trackKey(name, artist)) ?? null);
      }),
      ask("new_releases", () => fromNewReleases(run, artists, profileP)),
      ask("lastfm_artist", () => fromSimilarArtists(run, artists)),
      ask("cache", () => fromCachePool(run, seed)),
    ]);
    run.profile = profile;
    const chartNeighbours = rankChartNeighbours(beatport.flatMap((b) => b?.charts ?? []), seeds);
    for (const n of chartNeighbours) run.chartBoost.set(trackKey(n.title, n.artist), chartLabel(n.charts[0]));
    lists.push(fromSets(run, sets, seeds, now), allowed("beatport_chart") ? fromCharts(run, chartNeighbours) : [], ...gathered);
  } else {
    lists.push(await ask("cache", () => fromCachePool(run, seed)));
  }

  await seedEnergy;
  await verify(run, byRound(mergeCandidates(lists)));
  run.picks = await releasedPicks(run, Math.max(count, options.pool ?? count), notes, defer);
  await fillArtwork(run);
  if (run.picks.length > 0 && run.picks.length < count && run.rejected > 0) {
    notes.push(`Only ${run.picks.length} track${run.picks.length === 1 ? "" : "s"} met the bar for style, key and BPM.`);
  }
  const used = new Set(run.picks.map((p) => p.source));

  return {
    tracks: run.picks,
    sources_used: SOURCE_PRIORITY.filter((s) => used.has(s)),
    empty: run.picks.length > 0 ? null : emptyReason(run, name, releaseDate, now),
    seed: {
      mix_segment: segment.isMixSegment,
      mashup: segment.isMashup,
      low_confidence: segment.lowConfidence,
      originals: originals.map((o) => `${cleanTitle(o.title)} — ${primaryArtist(o.artist)}`),
    },
    notes,
  };
}

/** A track found outside the engine, already resolved on Spotify with its BPM and key. */
export interface FoundTrack {
  track: TrackRef;
  analysis: TrackAnalysis;
  /** Why the finder picked it, shown as the reason line. */
  reason: string;
  /** The finder's confidence, 0–1; counts as the source signal. */
  weight?: number;
}

/**
 * Holds tracks found elsewhere (the Claude agent) to the engine's bar: a real
 * release, not either track of the pair or a song inside a mashup, mixing from
 * the seed, and matching its style. Returns the passing picks best first and
 * why each of the others was dropped.
 */
export async function gradeTracks(
  seed: NextTrackSeed,
  found: FoundTrack[],
  options: NextTrackOptions & { source: NextTrackSource }
): Promise<{ picks: NextTrackPick[]; dropped: Array<{ spotify_id: string; why: string }> }> {
  const { run, name, artist, segment } = await newRun(seed, options);
  const artists = segment.lowConfidence ? segment.artists : splitArtists(artist);
  // A vibe scores these as it scores the engine's picks: the seed's and every track's energy, in one bounded lookup.
  const ids = [seed.spotify_id, ...found.map((f) => f.track.id)];
  const [profile, energies] = await Promise.all([
    styleProfile(options.providers, seed.spotify_id, cleanTitle(name), artists),
    run.vibe ? inTime("energies", options.budgetMs ?? SOURCE_BUDGET_MS, options.providers.energies(ids), new Map<string, number>()) : null,
  ]);
  run.profile = profile;
  if (run.vibe && energies) {
    run.vibe.seed = energies.get(seed.spotify_id) ?? null;
    for (const [id, energy] of energies) if (id !== seed.spotify_id) run.vibe.tracks.set(id, energy);
  }

  const dropped: Array<{ spotify_id: string; why: string }> = [];
  const graded: Graded[] = [];
  for (const item of found) {
    const { track } = item;
    if (!claim(run, track.id, track.name, track.artist)) {
      dropped.push({ spotify_id: track.id, why: "the seed, the other track of the pair, a duplicate, or excluded" });
      continue;
    }
    const candidate: Candidate = { source: options.source, name: track.name, artist: track.artist, reason: item.reason, weight: item.weight };
    const result = await grade(run, candidate, track, item.analysis);
    if (typeof result === "string") dropped.push({ spotify_id: track.id, why: result });
    else graded.push(result);
  }
  const picks = graded
    .sort((a, b) => b.quality - a.quality)
    .slice(0, run.count)
    .map(shown);
  return { picks, dropped };
}
