/**
 * `tracks_cache` row shape for the builder: the app's columns plus the
 * quality columns added by `supabase/migrations/20261210030000_tracks_cache_quality.sql`.
 * Until that migration is applied the quality columns live only in the
 * builder's state file and are left out of writes.
 */
import type { TracksCacheRow } from "@/lib/tracks-cache";
import type { Confidence, VoteSource } from "./quality";

export type SourceReadings = Partial<Record<VoteSource, { bpm?: number | null; camelot?: string | null }>>;

export interface QualityColumns {
  isrc: string | null;
  duration_ms: number | null;
  energy: number | null;
  danceability: number | null;
  instrumental: boolean | null;
  label: string | null;
  deezer_id: string | null;
  confidence: Confidence | null;
  sources: SourceReadings | null;
  /** Set on a duplicate: the row it was merged into. */
  canonical_id: string | null;
  checked_at: string | null;
}

export const QUALITY_COLUMNS = [
  "isrc",
  "duration_ms",
  "energy",
  "danceability",
  "instrumental",
  "label",
  "deezer_id",
  "confidence",
  "sources",
  "canonical_id",
  "checked_at",
] as const satisfies ReadonlyArray<keyof QualityColumns>;

export type CacheRow = TracksCacheRow & Partial<QualityColumns>;

/** Spotify track ids are 22 base-62 characters; iTunes fallbacks are numeric. */
export const isSpotifyId = (id: string) => /^[0-9A-Za-z]{22}$/.test(id);

export const hasBpmKey = (row: Pick<CacheRow, "bpm" | "musical_key" | "camelot_label">) =>
  row.bpm != null && Boolean(row.musical_key || row.camelot_label);
