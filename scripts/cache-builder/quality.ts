/**
 * Quality rules a track must pass before it goes in `tracks_cache`:
 * a real release (`rejectReason`), the canonical version (`canonicalVersion`),
 * a BPM that makes sense for its lane (`foldBpm`), and a BPM/key consensus
 * across sources that decides high or low confidence (`consensus`).
 */
import { parseMusicalKeyString, type CamelotKey } from "@/lib/camelot";
import { detectMixSegment } from "@/lib/recs/mix-segment";
import { isNonRelease, straightenQuotes, versionRank } from "@/lib/recs/normalize";
import { CLUB_BPM, LANES, type LaneName } from "./lanes";

export type RejectReason =
  | "non_release"
  | "mix_segment"
  | "mashup"
  | "karaoke"
  | "cover"
  | "sped_up"
  | "live"
  | "acapella"
  | "skit"
  | "too_short"
  | "too_long"
  | "duplicate"
  | "no_spotify"
  | "no_bpm_key"
  | "bpm_out_of_range";

export interface ReleaseInput {
  title: string;
  artist: string;
  album?: string | null;
  durationMs?: number | null;
}

const MIX_WORDS = /\b(?:dj mix|mix cut|continuous mix|megamix|medley|full album|album mix|non[- ]?stop mix)\b/i;
const MASHUP = /\bmash-?up\b|\s(?:vs\.?|x)\s.*\b(?:edit|bootleg|mashup)\b/i;
const KARAOKE = /\bkaraoke\b|\b(?:in the style of|originally performed by|made famous by|tribute to)\b|\btribute\b/i;
const TITLE_RULES: Array<[RejectReason, RegExp]> = [
  ["cover", /[([]\s*cover\s*[)\]]|\bcover version\b|\b(?:piano|acoustic|lullaby|8-?bit|string quartet|instrumental) (?:cover|tribute)\b/i],
  ["sped_up", /\b(?:sped[\s-]?up|speed up|slowed(?: down)?|nightcore|daycore|reverb(?:ed)?|8d audio|chopped (?:and|&|n) screwed)\b/i],
  ["live", /[([]\s*live\b[^)\]]*[)\]]|\s[-–—]\s*live\b|\blive (?:at|from|version|session|recording)\b/i],
  ["acapella", /\ba ?c?capp?ella\b|\bvocals? only\b/i],
  ["skit", /^\s*(?:intro|outro|interlude|skit)\s*$|\b(?:skit|interlude)\b/i],
];
const MIN_DURATION_MS = 90_000;
const MAX_DURATION_MS = 12 * 60_000;

/** Why a track isn't a release a DJ would buy and play, or null if it is. */
export function rejectReason(track: ReleaseInput): RejectReason | null {
  const title = straightenQuotes(track.title);
  const segment = detectMixSegment({ name: title, artist: track.artist, album: track.album });
  if (segment.isMixSegment || MIX_WORDS.test(title)) return "mix_segment";
  if (segment.isMashup || MASHUP.test(title)) return "mashup";
  if (KARAOKE.test(title) || KARAOKE.test(`${track.artist} ${track.album ?? ""}`)) return "karaoke";
  for (const [reason, pattern] of TITLE_RULES) if (pattern.test(title)) return reason;
  if (isNonRelease(title, track.album)) return "non_release";
  if (track.durationMs && track.durationMs < MIN_DURATION_MS) return "too_short";
  if (track.durationMs && track.durationMs > MAX_DURATION_MS) return "too_long";
  return null;
}

/** The version to keep: original/extended mix, then the plain title, then edits; most popular breaks ties. */
export function canonicalVersion<T extends { title: string; popularity?: number | null }>(versions: T[]): T {
  return versions.reduce((best, v) => {
    const order = versionRank(v.title) - versionRank(best.title);
    return order < 0 || (order === 0 && (v.popularity ?? 0) > (best.popularity ?? 0)) ? v : best;
  });
}

const within = (bpm: number, [lo, hi]: readonly [number, number]) => bpm >= lo && bpm <= hi;

/**
 * The BPM folded into the lane's range when a ×2 or ÷2 reading lands there,
 * else into the general club range; null when it fits neither (not a club
 * tempo for these genres). Crowd-pleasers keep their tempo.
 */
export function foldBpm(bpm: number, lane: LaneName): number | null {
  if (!Number.isFinite(bpm) || bpm <= 0) return null;
  const { bpm: range, bucket } = LANES[lane];
  if (bucket === "crowd") return within(bpm, range) ? bpm : null;
  const octaves = [bpm, bpm * 2, bpm / 2];
  return octaves.find((b) => within(b, range)) ?? octaves.find((b) => within(b, CLUB_BPM)) ?? null;
}

export type VoteSource = "reccobeats" | "getsongbpm" | "soundnet" | "musicbrainz" | "essentia" | "deezer";

/** One source's reading. Deezer only gives BPM. */
export interface Vote {
  source: VoteSource;
  bpm?: number | null;
  camelot?: string | null;
}

export type Confidence = "high" | "low";

export interface Consensus {
  bpm: number | null;
  camelot: CamelotKey | null;
  confidence: Confidence;
  bpmSources: VoteSource[];
  keySources: VoteSource[];
  /** Some source disagreed on BPM or key: worth a tie-breaker lookup. */
  disputed: boolean;
}

/** Tie-break order when sources split evenly. */
const PRIORITY: VoteSource[] = ["reccobeats", "soundnet", "getsongbpm", "musicbrainz", "essentia", "deezer"];
const BPM_TOLERANCE = 1;

const rank = (source: VoteSource) => PRIORITY.indexOf(source);
const distinct = (sources: VoteSource[]) => [...new Set(sources)].sort((a, b) => rank(a) - rank(b));

/** `bpm` moved to the octave closest to `reference`, so a 64 and a 128 reading can agree. */
function toOctave(bpm: number, reference: number): number {
  return [bpm, bpm * 2, bpm / 2].reduce((best, b) => (Math.abs(b - reference) < Math.abs(best - reference) ? b : best));
}

/** Biggest group of sources that agree, the higher-priority source winning ties. */
function largestAgreement<T>(items: Array<{ source: VoteSource; value: T }>, agree: (a: T, b: T) => boolean) {
  let best: { value: T; members: Array<{ source: VoteSource; value: T }> } | null = null;
  for (const item of [...items].sort((a, b) => rank(a.source) - rank(b.source))) {
    const members = items.filter((other) => agree(item.value, other.value));
    if (!best || distinct(members.map((m) => m.source)).length > distinct(best.members.map((m) => m.source)).length) {
      best = { value: item.value, members };
    }
  }
  return best;
}

/**
 * BPM and key the sources agree on. High confidence needs at least two
 * distinct sources (Essentia counts as one) that each give both the agreed
 * BPM (±1) and the agreed Camelot key; otherwise it's low, with the
 * highest-priority reading winning each split.
 */
export function consensus(votes: Vote[], lane: LaneName): Consensus {
  const bpms = votes.flatMap((v) => {
    const folded = v.bpm ? foldBpm(v.bpm, lane) : null;
    return folded ? [{ source: v.source, value: folded }] : [];
  });
  const reference = [...bpms].sort((a, b) => rank(a.source) - rank(b.source))[0]?.value;
  const aligned = bpms.map((b) => ({ ...b, value: toOctave(b.value, reference ?? b.value) }));
  const bpmGroup = largestAgreement(aligned, (a, b) => Math.abs(a - b) <= BPM_TOLERANCE);

  const keys = votes.flatMap((v) => {
    const key = v.camelot ? parseMusicalKeyString(v.camelot) : null;
    return key ? [{ source: v.source, value: key.label }] : [];
  });
  const keyGroup = largestAgreement(keys, (a, b) => a === b);

  const bpmSources = distinct(bpmGroup?.members.map((m) => m.source) ?? []);
  const keySources = distinct(keyGroup?.members.map((m) => m.source) ?? []);
  const bpmValues = bpmGroup?.members.map((m) => m.value) ?? [];
  return {
    bpm: bpmValues.length ? Math.round(bpmValues.reduce((sum, b) => sum + b, 0) / bpmValues.length) : null,
    camelot: keyGroup ? parseMusicalKeyString(keyGroup.value) : null,
    // The same two sources must agree on both: separate BPM and key majorities aren't one agreed reading.
    confidence: bpmSources.filter((source) => keySources.includes(source)).length >= 2 ? "high" : "low",
    bpmSources,
    keySources,
    disputed: bpmValues.length < aligned.length || (keyGroup?.members.length ?? 0) < keys.length,
  };
}
