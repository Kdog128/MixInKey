import { describe, expect, it } from "vitest";
import { filterByPopularity } from "@/lib/popularity";

const tracks = [
  { id: "hit", popularity: 88 },
  { id: "mid", popularity: 52 },
  { id: "deep", popularity: 14 },
  { id: "unknown", popularity: null },
  { id: "itunes", popularity: 0 },
];
const ids = (list: { id: string }[]) => list.map((t) => t.id);

describe("filterByPopularity", () => {
  it("keeps everything with no target", () => {
    expect(filterByPopularity(tracks, null)).toEqual({ tracks, hidden: 0, available: true });
  });

  it("keeps tracks near the target in their order, plus the ones it can't place", () => {
    expect(ids(filterByPopularity(tracks, 0).tracks)).toEqual(["deep", "unknown", "itunes"]);
    expect(ids(filterByPopularity(tracks, 100).tracks)).toEqual(["hit", "unknown", "itunes"]);
    const middle = filterByPopularity(tracks, 50);
    expect(ids(middle.tracks)).toEqual(["mid", "unknown", "itunes"]);
    expect(middle.hidden).toBe(2);
  });

  it("includes the window's edges", () => {
    expect(ids(filterByPopularity(tracks, 58, 30).tracks)).toContain("hit");
    expect(ids(filterByPopularity(tracks, 57, 30).tracks)).not.toContain("hit");
  });

  it("reports itself unavailable when no track has a popularity", () => {
    const itunes = [{ popularity: 0 }, { popularity: null }, {}];
    expect(filterByPopularity(itunes, 10)).toEqual({ tracks: itunes, hidden: 0, available: false });
  });
});
