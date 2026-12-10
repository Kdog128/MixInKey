/**
 * Test fixture for `lib/plan`: the mock demo gig's pool ("Blue Light Friday",
 * `lib/mock/db/seed-dig.ts`) as plan tracks — 50 tracks, 116–138 BPM, one
 * locked and two 🔥, durations in seconds — so the auto-build and pacing tests
 * run on the same pool the e2e tests and screenshots use.
 */
import type { PlanTrack } from "@/lib/plan/auto-build";

type Row = [artist: string, bpm: number, camelot: string, energy: number, seconds: number, flag?: "locked" | "fire"];

const ROWS: Row[] = [
  ["Marlowe Vance", 121, "8A", 0.648, 372, "locked"],
  ["Marlowe Vance", 122, "9A", 0.614, 400],
  ["Marlowe Vance", 123, "3A", 0.638, 365, "fire"],
  ["Marlowe Vance", 120, "7A", 0.512, 422, "fire"],
  ["The Lantern Society", 118, "10A", 0.426, 438],
  ["The Lantern Society", 119, "11A", 0.59, 411],
  ["The Lantern Society, Nala Dube", 120, "12A", 0.562, 393],
  ["The Lantern Society", 117, "2B", 0.412, 380],
  ["Saffron Hill", 122, "8A", 0.666, 387],
  ["Saffron Hill", 123, "4A", 0.61, 404],
  ["Saffron Hill, Nadia Brightwater", 121, "5A", 0.596, 418],
  ["Odessa Kline", 124, "8B", 0.542, 375],
  ["Odessa Kline", 125, "9B", 0.656, 201],
  ["Odessa Kline", 124, "4A", 0.666, 362],
  ["Odessa Kline", 126, "12A", 0.672, 348],
  ["Nadia Brightwater", 123, "6A", 0.702, 396],
  ["Nadia Brightwater", 122, "11B", 0.618, 430],
  ["Nadia Brightwater", 120, "5B", 0.51, 408],
  ["June Halloway", 125, "7A", 0.716, 390],
  ["June Halloway", 126, "9A", 0.724, 355],
  ["June Halloway", 124, "1A", 0.7, 369],
  ["June Halloway", 124, "2A", 0.55, 374],
  ["Hollis & Grey", 122, "11B", 0.604, 424],
  ["Hollis & Grey", 123, "12B", 0.598, 386],
  ["Hollis & Grey, Nadia Brightwater", 124, "1B", 0.598, 372],
  ["Dex Carrow", 132, "7A", 0.774, 312],
  ["Dex Carrow, Kayla Strand", 131, "8A", 0.688, 288],
  ["Dex Carrow", 130, "5A", 0.684, 320],
  ["Dex Carrow", 133, "3A", 0.85, 296],
  ["Shy Margate", 130, "9A", 0.734, 303],
  ["Shy Margate", 133, "4A", 0.848, 315],
  ["Shy Margate, Rina Okoro", 131, "12A", 0.752, 277],
  ["Tiller & Rook", 134, "6A", 0.732, 326],
  ["Tiller & Rook", 135, "1A", 0.828, 331],
  ["Mo Bassington", 138, "2A", 0.95, 299],
  ["Mo Bassington", 136, "3A", 0.816, 311],
  ["Kayla Strand", 131, "11A", 0.806, 214],
  ["Kayla Strand", 130, "12A", 0.724, 344],
  ["Kayla Strand", 132, "6B", 0.828, 208],
  ["South Quay Sound", 131, "7A", 0.832, 322],
  ["South Quay Sound", 130, "8B", 0.704, 335],
  ["Rina Okoro", 130, "10A", 0.782, 301],
  ["Rina Okoro", 129, "5B", 0.732, 292],
  ["Amani Sol", 122, "8A", 0.52, 421],
  ["Amani Sol", 121, "11A", 0.606, 407],
  ["Amani Sol", 123, "12A", 0.706, 415],
  ["Zuri Nkosana", 120, "4A", 0.602, 432],
  ["Velvet Arcade", 118, "9B", 0.568, 337],
  ["Velvet Arcade", 117, "7B", 0.4, 350],
  ["Velvet Arcade", 116, "11B", 0.54, 364],
];

export interface FixtureTrack extends PlanTrack {
  title: string;
  bpm: number;
  camelot: string;
}

export const DEMO_POOL: FixtureTrack[] = ROWS.map(([artist, bpm, camelot, energy, seconds, flag], i) => ({
  id: `t${String(i + 1).padStart(2, "0")}`,
  title: `Track ${i + 1}`,
  artist,
  bpm,
  camelot,
  energy,
  duration_ms: seconds * 1000,
  locked: flag === "locked",
  fire: flag === "fire",
}));
