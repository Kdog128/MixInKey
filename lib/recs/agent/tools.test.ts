import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseMusicalKeyString } from "@/lib/camelot";
import { createTools } from "@/lib/recs/agent/tools";
import { TRACK_2 } from "@/lib/recs/mock/fixtures";
import { mockProviders, toCacheRow } from "@/lib/recs/mock/providers";
import type { RecsProviders } from "@/lib/recs/providers";

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("get_bpm_key", () => {
  it("fills what the cache lacks from a lookup instead of dropping the cached half", async () => {
    const providers: RecsProviders = {
      ...mockProviders,
      cachedAnalysis: async (ids) => new Map(ids.map((id) => [id, { bpm: 126, camelot: null }])),
      lookupAnalysis: async () => ({ bpm: null, camelot: parseMusicalKeyString("8A") }),
    };
    const tools = createTools(providers);
    const { results } = await tools.get_bpm_key({ spotify_ids: [TRACK_2.id] });
    expect(results).toEqual([{ spotify_id: TRACK_2.id, bpm: 126, camelot: "8A" }]);
    expect(tools.ledger.analyses.get(TRACK_2.id)).toMatchObject({ bpm: 126, camelot: { label: "8A" } });
  });

  it("keeps a cached value over a different lookup", async () => {
    const providers: RecsProviders = {
      ...mockProviders,
      cachedAnalysis: async (ids) => new Map(ids.map((id) => [id, { bpm: null, camelot: parseMusicalKeyString("8A") }])),
      lookupAnalysis: async () => ({ bpm: 124, camelot: parseMusicalKeyString("3B") }),
    };
    const { results } = await createTools(providers).get_bpm_key({ spotify_ids: [TRACK_2.id] });
    expect(results).toEqual([{ spotify_id: TRACK_2.id, bpm: 124, camelot: "8A" }]);
  });
});

describe("cache_pool", () => {
  it("returns tracks that mix on tempo ahead of better key matches that don't", async () => {
    const row = (id: string, camelot: string, bpm: number) => ({ ...toCacheRow(TRACK_2), spotify_id: id, title: id, camelot_label: camelot, bpm, genres: [] });
    // Same key but 11% faster outranks a workable key at the same tempo in the cache ranking.
    const providers: RecsProviders = { ...mockProviders, cachePool: async () => [row("too-fast", "8A", 140), row("in-tempo", "10A", 126)] };
    const { tracks } = await createTools(providers).cache_pool({ camelot: "8A", bpm: 126, limit: 1 });
    expect(tracks).toMatchObject([{ spotify_id: "in-tempo", compatible: true }]);
  });
});
