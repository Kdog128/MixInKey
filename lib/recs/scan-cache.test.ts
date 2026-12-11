import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cachedScan, resetScanCache } from "@/lib/recs/scan-cache";

const supabase = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@/lib/supabase", () => ({ createSupabaseServerClient: () => supabase.client }));

/** A fake `from(table)` that records upserts and answers selects from `stored`. */
function fakeTable(stored: Record<string, { result: unknown; expires_at: string }> = {}, error?: string) {
  const upserts: unknown[] = [];
  const table = {
    select: () => ({
      eq: (_col: string, key: string) => ({
        maybeSingle: async () => (error ? { data: null, error: { message: error } } : { data: stored[key] ?? null, error: null }),
      }),
    }),
    upsert: async (row: unknown) => {
      upserts.push(row);
      return { error: error ? { message: error } : null };
    },
  };
  supabase.client = { from: () => table };
  return upserts;
}

const TTL = { ttlMs: 60_000, emptyTtlMs: 1_000 };

beforeEach(() => {
  resetScanCache();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  supabase.client = null;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("cachedScan", () => {
  it("computes once, then serves from memory", async () => {
    fakeTable();
    const compute = vi.fn(async () => ["a"]);
    expect(await cachedScan("playlist_search", "deezer", "k", TTL, compute)).toEqual(["a"]);
    expect(await cachedScan("playlist_search", "deezer", "k", TTL, compute)).toEqual(["a"]);
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it("writes to Supabase with kind, source and expiry, and reads it back on another instance", async () => {
    const upserts = fakeTable();
    await cachedScan("playlist_tracks", "spotify", "k", TTL, async () => [1]);
    expect(upserts[0]).toMatchObject({ cache_key: "k", kind: "playlist_tracks", source: "spotify", result: [1] });

    resetScanCache();
    fakeTable({ k: { result: [2], expires_at: new Date(Date.now() + 5000).toISOString() } });
    const compute = vi.fn(async () => [3]);
    expect(await cachedScan("playlist_tracks", "spotify", "k", TTL, compute)).toEqual([2]);
    expect(compute).not.toHaveBeenCalled();
  });

  it("ignores expired rows", async () => {
    fakeTable({ k: { result: [2], expires_at: new Date(Date.now() - 1).toISOString() } });
    expect(await cachedScan("playlist_tracks", "spotify", "k", TTL, async () => [3])).toEqual([3]);
  });

  it("never caches failures", async () => {
    fakeTable();
    const compute = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(["ok"]);
    expect(await cachedScan("playlist_search", "deezer", "k", TTL, compute)).toBeNull();
    expect(await cachedScan("playlist_search", "deezer", "k", TTL, compute)).toEqual(["ok"]);
  });

  it("keeps empty results for the shorter TTL", async () => {
    const upserts = fakeTable();
    await cachedScan("playlist_search", "deezer", "k", TTL, async () => []);
    const row = upserts[0] as { created_at: string; expires_at: string };
    expect(Date.parse(row.expires_at) - Date.parse(row.created_at)).toBe(1_000);
  });

  it("falls back to memory when the table hasn't been created yet", async () => {
    const upserts = fakeTable({}, 'relation "public.playlist_scan_cache" does not exist');
    expect(await cachedScan("playlist_search", "deezer", "k", TTL, async () => ["a"])).toEqual(["a"]);
    expect(await cachedScan("playlist_search", "deezer", "k2", TTL, async () => ["b"])).toEqual(["b"]);
    expect(upserts).toHaveLength(0);
  });

  it("never touches Supabase in mock mode", async () => {
    vi.stubEnv("MOCK_APIS", "1");
    const upserts = fakeTable();
    await cachedScan("playlist_search", "deezer", "k", TTL, async () => ["a"]);
    expect(upserts).toHaveLength(0);
  });
});

describe("concurrent misses", () => {
  it("share one computation per key", async () => {
    const pending: ((value: string[]) => void)[] = [];
    const compute = vi.fn(() => new Promise<string[]>((resolve) => pending.push(resolve)));
    const both = Promise.all([cachedScan("playlist_search", "spotify", "k", TTL, compute), cachedScan("playlist_search", "spotify", "k", TTL, compute)]);
    await vi.waitFor(() => expect(compute).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    for (const resolve of pending) resolve(["a"]);
    expect(await both).toEqual([["a"], ["a"]]);
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it("a failed computation isn't shared with the next call", async () => {
    const compute = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(["b"]);
    expect(await cachedScan("playlist_search", "spotify", "k", TTL, compute)).toBeNull();
    expect(await cachedScan("playlist_search", "spotify", "k", TTL, compute)).toEqual(["b"]);
  });
});
