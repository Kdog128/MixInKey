import { describe, expect, it, vi } from "vitest";
import { parseMusicalKeyString } from "@/lib/camelot";
import { createTools } from "@/lib/recs/agent/tools";
import { mockProviders } from "@/lib/recs/mock/providers";

describe("get_bpm_key", () => {
  it("keeps the half the cache knows when the lookup only finds the other", async () => {
    const key = parseMusicalKeyString("8A")!;
    const tools = createTools({
      ...mockProviders,
      cachedAnalysis: vi.fn(async () => new Map([["half", { bpm: 126, camelot: null }]])),
      lookupAnalysis: vi.fn(async () => ({ bpm: null, camelot: key })),
    });
    expect(await tools.get_bpm_key({ spotify_ids: ["half"] })).toEqual({ results: [{ spotify_id: "half", bpm: 126, camelot: "8A" }] });
    expect(tools.ledger.analyses.get("half")).toEqual({ bpm: 126, camelot: key });
  });
});
