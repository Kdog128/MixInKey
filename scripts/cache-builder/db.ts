/**
 * Database access for the builder, limited to the cache tables. Every write
 * goes through `table()`, which refuses anything outside `WRITABLE_TABLES`,
 * and nothing here deletes.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { QUALITY_COLUMNS, type CacheRow } from "./schema";
import type { StagedTrack } from "./state";

export const WRITABLE_TABLES = [
  "tracks_cache",
  "dj_sets",
  "recs_research_cache",
  "playlist_scan_cache",
  "bridge_cache",
  "next_track_cache",
] as const;

export type WritableTable = (typeof WRITABLE_TABLES)[number];

export function table(db: SupabaseClient, name: string) {
  if (!(WRITABLE_TABLES as readonly string[]).includes(name)) {
    throw new Error(`cache-builder may only touch ${WRITABLE_TABLES.join(", ")}; refused "${name}"`);
  }
  return db.from(name as WritableTable);
}

export function connect(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  return url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
}

const PAGE = 1000;

/** Every `tracks_cache` row (PostgREST caps responses at 1,000 rows, so page through). */
export async function readCache(db: SupabaseClient): Promise<CacheRow[]> {
  const rows: CacheRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await table(db, "tracks_cache").select("*").order("spotify_id").range(from, from + PAGE - 1);
    if (error) throw new Error(`tracks_cache read failed: ${error.message}`);
    rows.push(...((data ?? []) as CacheRow[]));
    if (!data || data.length < PAGE) return rows;
  }
}

/** True once the quality-columns migration has been applied. */
export async function hasQualityColumns(db: SupabaseClient): Promise<boolean> {
  const { error } = await table(db, "tracks_cache").select("confidence, canonical_id").limit(1);
  return !error;
}

const APP_COLUMNS = [
  "spotify_id",
  "artist",
  "title",
  "bpm",
  "musical_key",
  "camelot_label",
  "source",
  "popularity",
  "genres",
  "artwork_url",
  "release_date",
  "cached_at",
  "lookup_attempted_at",
  "essentia_attempted_at",
] as const;

function columnsOf(track: StagedTrack, withQuality: boolean): Record<string, unknown> {
  const columns: readonly string[] = withQuality ? [...APP_COLUMNS, ...QUALITY_COLUMNS] : APP_COLUMNS;
  return Object.fromEntries(columns.map((c) => [c, (track as unknown as Record<string, unknown>)[c] ?? null]));
}

/** Insert new tracks; an id that appeared meanwhile is left alone (never overwritten). */
export async function insertTracks(db: SupabaseClient, tracks: StagedTrack[], withQuality: boolean): Promise<string[]> {
  const written: string[] = [];
  for (let i = 0; i < tracks.length; i += 200) {
    const batch = tracks.slice(i, i + 200);
    const { data, error } = await table(db, "tracks_cache")
      .upsert(batch.map((t) => columnsOf(t, withQuality)), { onConflict: "spotify_id", ignoreDuplicates: true })
      .select("spotify_id");
    if (error) throw new Error(`tracks_cache insert failed: ${error.message}`);
    written.push(...(data ?? []).map((row: { spotify_id: string }) => row.spotify_id));
  }
  return written;
}

/** Update one existing row with a patch (re-check results, merge fill-ins, canonical pointers). */
export async function patchTrack(db: SupabaseClient, spotifyId: string, patch: Partial<CacheRow>): Promise<void> {
  if (Object.keys(patch).length === 0) return;
  const { error } = await table(db, "tracks_cache").update(patch).eq("spotify_id", spotifyId);
  if (error) throw new Error(`tracks_cache update ${spotifyId} failed: ${error.message}`);
}
