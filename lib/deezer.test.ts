import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findDeezerPreview, type DeezerSearchTrack } from "@/lib/deezer";

const result = (overrides: Partial<DeezerSearchTrack>): DeezerSearchTrack => ({
  id: 1,
  title: "Umoya",
  duration: 360,
  preview: "https://cdns-preview-1.dzcdn.net/stream/umoya.mp3",
  artist: { name: "Sibu Khoza" },
  ...overrides,
});

/** Deezer search answering each query with the given results, in order. */
function stubSearch(...pages: DeezerSearchTrack[][]) {
  const fetch = vi.fn(async () => new Response(JSON.stringify({ data: pages.shift() ?? [] })));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("findDeezerPreview", () => {
  it("accepts an exact title + artist match", async () => {
    stubSearch([result({ id: 7 })]);
    expect((await findDeezerPreview({ title: "Umoya", artist: "Sibu Khoza" }))?.id).toBe(7);
  });

  it("falls back to the best weak match when nothing reaches the accept score", async () => {
    // Title matches once "(Club Dub)" is stripped (+3), artist doesn't (+0): score 3, under the accept score of 4.
    stubSearch([
      result({ id: 1, title: "Umoya (Club Dub)", artist: { name: "Someone Else" } }),
      result({ id: 2, title: "Different Song", artist: { name: "Someone Else" } }),
    ]);
    const match = await findDeezerPreview({ title: "Umoya", artist: "Sibu Khoza" });
    expect(match?.id).toBe(1);
    expect(console.log).toHaveBeenCalledWith(
      "[deezer] Match accepted:",
      expect.objectContaining({ reason: "best_positive_score", score: 3 })
    );
  });

  it("keeps the best weak match across queries", async () => {
    // ISRC query first (no results), then title + artist.
    const fetch = stubSearch([], [result({ id: 3, title: "Umoya Edit", artist: { name: "Nobody" } })]);
    const match = await findDeezerPreview({ title: "Umoya", artist: "Sibu Khoza", isrc: "ZA1234567890" });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(match?.id).toBe(3);
  });

  it("returns null when no candidate has a preview or any overlap", async () => {
    stubSearch([result({ preview: "" }), result({ id: 9, title: "Other", artist: { name: "Nobody" } })]);
    expect(await findDeezerPreview({ title: "Umoya", artist: "Sibu Khoza" })).toBeNull();
  });
});
