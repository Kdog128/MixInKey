import { beforeEach, describe, expect, it, vi } from "vitest";
import { CACHE_PAGE_SIZE, getCachedTracksWithBpmAndKey } from "@/lib/tracks-cache";

const { ranges, filters, db } = vi.hoisted(() => ({
  ranges: [] as Array<[number, number]>,
  filters: [] as string[],
  db: { total: 0, hasCanonicalId: true },
}));

vi.mock("@/lib/supabase", () => ({
  createSupabaseServerClient: () => ({
    from: () => {
      const query = {
        select: () => query,
        not: () => query,
        or: () => query,
        is: (column: string) => {
          filters.push(column);
          return query;
        },
        order: () => query,
        range: async (from: number, to: number) => {
          if (!db.hasCanonicalId && filters.includes("canonical_id")) {
            filters.length = 0;
            return { data: null, error: { message: "column tracks_cache.canonical_id does not exist" } };
          }
          ranges.push([from, to]);
          const count = Math.max(0, Math.min(to + 1, db.total) - from);
          const data = Array.from({ length: count }, (_, i) => ({ spotify_id: `t${from + i}`, bpm: 124, camelot_label: "8A", musical_key: null }));
          return { data, error: null };
        },
      };
      return query;
    },
  }),
}));

describe("getCachedTracksWithBpmAndKey", () => {
  beforeEach(() => {
    ranges.length = 0;
    filters.length = 0;
  });

  it("pages past PostgREST's 1,000-row cap", async () => {
    db.total = 2 * CACHE_PAGE_SIZE + 5;
    const rows = await getCachedTracksWithBpmAndKey();
    expect(rows).toHaveLength(db.total);
    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it("stops after one request for a small cache", async () => {
    db.total = 150;
    expect(await getCachedTracksWithBpmAndKey()).toHaveLength(150);
    expect(ranges).toHaveLength(1);
  });

  it("leaves merged duplicates out, and still reads before the canonical_id migration", async () => {
    db.total = 10;
    expect(await getCachedTracksWithBpmAndKey()).toHaveLength(10);
    expect(filters).toContain("canonical_id");
    db.hasCanonicalId = false;
    expect(await getCachedTracksWithBpmAndKey()).toHaveLength(10);
    expect(await getCachedTracksWithBpmAndKey()).toHaveLength(10);
    expect(filters).toEqual([]);
  });
});
