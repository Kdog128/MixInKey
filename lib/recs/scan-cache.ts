/**
 * Two-level cache for scans and web research: per-instance memory in front of
 * a Supabase table — `playlist_scan_cache` for playlist scans (migration
 * `20261209010000_playlist_scan_cache.sql`) and `recs_research_cache` for
 * DJ-set and Beatport research (`20261209030000_recs_research.sql`).
 *
 * The tables are optional: if one doesn't exist yet, or Supabase isn't
 * configured, or `MOCK_APIS=1`, results are only memoized in memory. Failed
 * computations (null) are never cached. Concurrent misses for one key on an
 * instance share a single computation, so two requests about the same song
 * don't each pay for a research run.
 */
import { isMockMode } from "@/lib/recs/mock/providers";
import { createSupabaseServerClient } from "@/lib/supabase";

export type ScanKind = "playlist_search" | "playlist_tracks";
export type ResearchKind = "set_research" | "beatport_charts" | "beatport_release";

const TABLES = { scan: "playlist_scan_cache", research: "recs_research_cache" } as const;
type CacheTable = (typeof TABLES)[keyof typeof TABLES];
const MEMORY_MAX = 500;

const memory = new Map<string, { value: unknown; expires: number }>();
const inFlight = new Map<string, Promise<unknown>>();
const missingTables = new Set<CacheTable>();

export function resetScanCache(): void {
  memory.clear();
  inFlight.clear();
  missingTables.clear();
}

function remember(key: string, value: unknown, ttlMs: number): void {
  if (memory.size >= MEMORY_MAX) memory.delete(memory.keys().next().value!);
  memory.set(key, { value, expires: Date.now() + ttlMs });
}

function table(name: CacheTable) {
  if (missingTables.has(name) || isMockMode()) return null;
  return createSupabaseServerClient()?.from(name) ?? null;
}

function noteError(name: CacheTable, message: string): void {
  if (/does not exist|schema cache|relation/i.test(message)) {
    missingTables.add(name);
    console.warn(`[recs/scan-cache] ${name} is missing; caching in memory only until the migration is applied`);
  } else {
    console.warn("[recs/scan-cache] Supabase error:", message);
  }
}

async function readStored<T>(name: CacheTable, key: string): Promise<{ value: T; expires: number } | null> {
  const rows = table(name);
  if (!rows) return null;
  try {
    const { data, error } = await rows.select("result, expires_at").eq("cache_key", key).maybeSingle();
    if (error) {
      noteError(name, error.message);
      return null;
    }
    const expires = data ? Date.parse(data.expires_at as string) : Number.NaN;
    return Number.isFinite(expires) && expires > Date.now() ? { value: data!.result as T, expires } : null;
  } catch (err) {
    console.warn("[recs/scan-cache] Read error:", err);
    return null;
  }
}

async function writeStored(
  name: CacheTable,
  kind: string,
  source: string,
  key: string,
  value: unknown,
  ttlMs: number
): Promise<void> {
  const rows = table(name);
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
    if (error) noteError(name, error.message);
  } catch (err) {
    console.warn("[recs/scan-cache] Write error:", err);
  }
}

type Ttl = { ttlMs: number; emptyTtlMs?: number };

async function cached<T>(
  name: CacheTable,
  kind: string,
  source: string,
  key: string,
  ttl: Ttl,
  compute: () => Promise<T | null>
): Promise<T | null> {
  const hit = memory.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;
  const pending = inFlight.get(key);
  if (pending) return pending as Promise<T | null>;
  const run = miss(name, kind, source, key, ttl, compute).finally(() => inFlight.delete(key));
  inFlight.set(key, run);
  return run;
}

async function miss<T>(
  name: CacheTable,
  kind: string,
  source: string,
  key: string,
  { ttlMs, emptyTtlMs = ttlMs }: Ttl,
  compute: () => Promise<T | null>
): Promise<T | null> {
  const stored = await readStored<T>(name, key);
  if (stored) {
    remember(key, stored.value, stored.expires - Date.now());
    return stored.value;
  }

  const value = await compute();
  if (value == null) return null;
  const ttl = Array.isArray(value) && value.length === 0 ? emptyTtlMs : ttlMs;
  remember(key, value, ttl);
  await writeStored(name, kind, source, key, value, ttl);
  return value;
}

/** `compute()` once per `key` per `ttlMs`; empty results use `emptyTtlMs` so they're retried sooner. */
export function cachedScan<T>(kind: ScanKind, source: string, key: string, ttl: Ttl, compute: () => Promise<T | null>) {
  return cached(TABLES.scan, kind, source, key, ttl, compute);
}

/** Same, for web research results (`recs_research_cache`). */
export function cachedResearch<T>(kind: ResearchKind, key: string, ttl: Ttl, compute: () => Promise<T | null>) {
  return cached(TABLES.research, kind, "claude", key, ttl, compute);
}

/** A cached research result without computing one (for background refresh decisions). */
export async function peekResearch<T>(key: string): Promise<T | null> {
  const hit = memory.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;
  return (await readStored<T>(TABLES.research, key))?.value ?? null;
}
