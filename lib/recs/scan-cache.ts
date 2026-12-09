/**
 * Two-level cache for playlist scans: per-instance memory in front of the
 * `playlist_scan_cache` Supabase table (migration
 * `supabase/migrations/20261209010000_playlist_scan_cache.sql`).
 *
 * The table is optional: if it doesn't exist yet, or Supabase isn't
 * configured, or `MOCK_APIS=1`, scans are only memoized in memory. Failed
 * computations (null) are never cached.
 */
import { isMockMode } from "@/lib/recs/mock/providers";
import { createSupabaseServerClient } from "@/lib/supabase";

export type ScanKind = "playlist_search" | "playlist_tracks";

const TABLE = "playlist_scan_cache";
const MEMORY_MAX = 500;

const memory = new Map<string, { value: unknown; expires: number }>();
let tableMissing = false;

export function resetScanCache(): void {
  memory.clear();
  tableMissing = false;
}

function remember(key: string, value: unknown, ttlMs: number): void {
  if (memory.size >= MEMORY_MAX) memory.delete(memory.keys().next().value!);
  memory.set(key, { value, expires: Date.now() + ttlMs });
}

function table() {
  if (tableMissing || isMockMode()) return null;
  return createSupabaseServerClient()?.from(TABLE) ?? null;
}

function noteError(message: string): void {
  if (/does not exist|schema cache|relation/i.test(message)) {
    tableMissing = true;
    console.warn(`[recs/scan-cache] ${TABLE} is missing; caching in memory only until the migration is applied`);
  } else {
    console.warn("[recs/scan-cache] Supabase error:", message);
  }
}

async function readStored<T>(key: string): Promise<{ value: T; expires: number } | null> {
  const rows = table();
  if (!rows) return null;
  try {
    const { data, error } = await rows.select("result, expires_at").eq("cache_key", key).maybeSingle();
    if (error) {
      noteError(error.message);
      return null;
    }
    const expires = data ? Date.parse(data.expires_at as string) : Number.NaN;
    return Number.isFinite(expires) && expires > Date.now() ? { value: data!.result as T, expires } : null;
  } catch (err) {
    console.warn("[recs/scan-cache] Read error:", err);
    return null;
  }
}

async function writeStored(kind: ScanKind, source: string, key: string, value: unknown, ttlMs: number): Promise<void> {
  const rows = table();
  if (!rows) return;
  try {
    const now = Date.now();
    const { error } = await rows.upsert(
      {
        cache_key: key,
        kind,
        source,
        result: value,
        created_at: new Date(now).toISOString(),
        expires_at: new Date(now + ttlMs).toISOString(),
      },
      { onConflict: "cache_key" }
    );
    if (error) noteError(error.message);
  } catch (err) {
    console.warn("[recs/scan-cache] Write error:", err);
  }
}

/** `compute()` once per `key` per `ttlMs`; empty results use `emptyTtlMs` so they're retried sooner. */
export async function cachedScan<T>(
  kind: ScanKind,
  source: string,
  key: string,
  { ttlMs, emptyTtlMs = ttlMs }: { ttlMs: number; emptyTtlMs?: number },
  compute: () => Promise<T | null>
): Promise<T | null> {
  const hit = memory.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;

  const stored = await readStored<T>(key);
  if (stored) {
    remember(key, stored.value, stored.expires - Date.now());
    return stored.value;
  }

  const value = await compute();
  if (value == null) return null;
  const ttl = Array.isArray(value) && value.length === 0 ? emptyTtlMs : ttlMs;
  remember(key, value, ttl);
  await writeStored(kind, source, key, value, ttl);
  return value;
}
