import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportBackup, restoreBackup } from "@/lib/backup/store";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

/** The mock DB, minus `tables` (they answer like PostgREST before a migration). */
function withoutTables(db: SupabaseClient, tables: string[]): Pick<SupabaseClient, "from"> {
  const missing = { data: null, error: { code: "42P01", message: "relation does not exist" } };
  const chain: Record<string, unknown> = new Proxy({}, { get: (_, key) => (key === "then" ? (resolve: (v: unknown) => void) => resolve(missing) : () => chain) });
  return { from: ((table: string) => (tables.includes(table) ? chain : db.from(table))) as SupabaseClient["from"] };
}

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_NOW", "2026-12-09T21:30:00.000Z");
  resetMockDb();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetMockDb();
});

describe("backup store without the database update", () => {
  const cycle = ["gigs", "gig_pool_tracks", "gig_bench_tracks", "track_reactions", "taste_profiles", "perform_sessions", "perform_events", "guest_requests"];

  it("exports what exists and lists the rest as missing", async () => {
    const backup = await exportBackup(withoutTables(createMockSupabaseClient(), cycle), A);
    expect(backup.missing).toEqual(cycle);
    expect(backup.data.favorites.length).toBeGreaterThan(0);
    expect(backup.data.setlists.length).toBeGreaterThan(0);
    expect(backup.data.gigs).toEqual([]);
  });

  it("restores what the database can take and reports the rest", async () => {
    const db = createMockSupabaseClient();
    const full = await exportBackup(db, A);
    const result = await restoreBackup(withoutTables(db, cycle), B, full, "merge");
    expect(result.missing).toEqual(cycle);
    expect(result.tables.favorites.added + result.tables.favorites.skipped).toBe(full.data.favorites.length);
    expect(result.tables.setlists.added).toBe(full.data.setlists.length);
    expect(result.tables.gigs).toEqual({ added: 0, skipped: 0 });
  });
});
