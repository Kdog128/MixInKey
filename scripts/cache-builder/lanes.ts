/**
 * Genre lanes the cache is built for (DJ KYN: house, tech house, UK garage,
 * Afro house, plus neighbours and open-format crowd-pleasers).
 *
 * Each lane has a bucket in the 60/25/15 mix, the genre tag its tracks get, a
 * BPM window used to fix half/double-time readings, and the search terms used
 * to discover artists (Deezer playlists, Last.fm tags, Spotify playlists).
 */

export type Bucket = "core" | "neighbor" | "crowd";

export interface Lane {
  bucket: Bucket;
  /** Genre tag stored on tracks found through this lane. */
  tag: string;
  /** Typical tempo range; readings outside it are folded ×2 / ÷2 into it when that lands inside. */
  bpm: readonly [number, number];
  /** Playlist / tag searches that surface the lane's artists. */
  queries: readonly string[];
  /** Tracks to keep per artist (crowd-pleaser artists have huge catalogues; keep their hits only). */
  perArtist: number;
}

export const LANES = {
  house: { bucket: "core", tag: "house", bpm: [115, 135], queries: ["house music", "deep house", "jackin house", "chicago house"], perArtist: 8 },
  "tech house": { bucket: "core", tag: "tech house", bpm: [118, 134], queries: ["tech house", "tech house bangers"], perArtist: 8 },
  "uk garage": { bucket: "core", tag: "uk garage", bpm: [126, 142], queries: ["uk garage", "speed garage", "2 step garage"], perArtist: 8 },
  "afro house": { bucket: "core", tag: "afro house", bpm: [114, 130], queries: ["afro house", "afro tech"], perArtist: 8 },
  "melodic house": { bucket: "neighbor", tag: "melodic house", bpm: [115, 132], queries: ["melodic house", "progressive house", "organic house"], perArtist: 6 },
  disco: { bucket: "neighbor", tag: "nu disco", bpm: [108, 130], queries: ["nu disco", "disco house", "french house"], perArtist: 6 },
  amapiano: { bucket: "neighbor", tag: "amapiano", bpm: [105, 120], queries: ["amapiano"], perArtist: 6 },
  "bass house": { bucket: "neighbor", tag: "bass house", bpm: [120, 134], queries: ["bass house", "bassline house"], perArtist: 6 },
  crowd: { bucket: "crowd", tag: "dance pop", bpm: [60, 180], queries: ["house remixes pop", "throwback hip hop party", "rnb party classics", "dance pop hits"], perArtist: 4 },
} as const satisfies Record<string, Lane>;

export type LaneName = keyof typeof LANES;

export const LANE_NAMES = Object.keys(LANES) as LaneName[];

/** Share of each round per bucket. */
export const BUCKET_MIX: Record<Bucket, number> = { core: 0.6, neighbor: 0.25, crowd: 0.15 };

/** Anything a club lane can't fold into this range isn't DJ-relevant for these genres. */
export const CLUB_BPM: readonly [number, number] = [100, 150];

export function isLaneName(value: string): value is LaneName {
  // Own keys only: `in` would accept "constructor" and friends.
  return Object.hasOwn(LANES, value);
}

/** Per-lane track quotas for a round of `size` tracks: the bucket mix, split evenly across each bucket's selected lanes. */
export function laneQuotas(size: number, lanes: readonly LaneName[]): Record<LaneName, number> {
  const buckets = new Set(lanes.map((lane) => LANES[lane].bucket));
  const total = [...buckets].reduce((sum, bucket) => sum + BUCKET_MIX[bucket], 0);
  const quotas = Object.fromEntries(LANE_NAMES.map((lane) => [lane, 0])) as Record<LaneName, number>;
  for (const lane of lanes) {
    const { bucket } = LANES[lane];
    const siblings = lanes.filter((other) => LANES[other].bucket === bucket).length;
    quotas[lane] = Math.round((size * BUCKET_MIX[bucket]) / total / siblings);
  }
  // A tiny round rounds every share to 0; give it to the first lane rather than adding nothing.
  if (size > 0 && lanes.length > 0 && lanes.every((lane) => quotas[lane] === 0)) quotas[lanes[0]] = size;
  return quotas;
}
