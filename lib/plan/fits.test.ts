import { describe, expect, it } from "vitest";
import { bpmDirection, rankFits, type FitCandidate } from "@/lib/plan/fits";

const last = { bpm: 124, camelot: "8A" };
const c = (spotify_id: string, bpm: number | null, camelot: string | null, extra: Partial<FitCandidate> = {}): FitCandidate => ({
  spotify_id,
  title: spotify_id,
  artist: `Artist ${spotify_id}`,
  artwork_url: null,
  bpm,
  camelot,
  source: "recs",
  ...extra,
});

describe("rankFits", () => {
  it("puts Perfect Match first, then the key relation, then the badge's tone and the smallest tempo change", () => {
    const ranked = rankFits(last, [
      c("relative", 124, "8B"),
      c("perfect-up", 128, "8A"),
      c("boost", 125, "9A"),
      c("perfect", 124, "8A"),
      c("adjacent", 124, "9B"),
    ]);
    expect(ranked.map((r) => r.track.spotify_id)).toEqual(["perfect", "perfect-up", "relative", "boost", "adjacent"]);
    expect(ranked[0].key.label).toBe("Perfect Match");
    expect(ranked[0].badge.label).toBe("Smooth Mix");
  });

  it("shows the BPM direction: building, winding down or holding", () => {
    const ranked = rankFits(last, [c("up", 128, "8A"), c("down", 120, "8A"), c("same", 124.5, "8A")]);
    expect(Object.fromEntries(ranked.map((r) => [r.track.spotify_id, r.direction]))).toEqual({ up: "building", down: "winding_down", same: "holding" });
    expect([bpmDirection(1), bpmDirection(-1), bpmDirection(0.9)]).toEqual(["building", "winding_down", "holding"]);
  });

  it("drops Hard Transitions, tracks without BPM/key or id, tracks in the set, duplicates and 🧊 tracks", () => {
    const ranked = rankFits(
      last,
      [c("hard", 132, "8A"), c("clash", 124, "3B"), c("nokey", 124, null), c("", 124, "8A"), c("in-set", 124, "8A"), c("iced", 124, "8A"), c("keep", 124, "8A"), c("keep", 124, "8A")],
      { exclude: ["in-set"], feedback: { iced: "ice" } }
    );
    expect(ranked.map((r) => r.track.spotify_id)).toEqual(["keep"]);
  });

  it("lifts 🔥'd artists and prefers the bench, then the pool, within a tier", () => {
    const ranked = rankFits(last, [c("recs", 124, "8A"), c("pool", 124, "8A", { source: "pool" }), c("bench", 124, "8A", { source: "bench" }), c("fired", 124, "8A", { artist: "Amani Sol" })], {
      fireArtists: ["amani sol"],
    });
    expect(ranked.map((r) => r.track.spotify_id)).toEqual(["fired", "bench", "pool", "recs"]);
  });

  it("honours the limit", () => {
    expect(rankFits(last, Array.from({ length: 20 }, (_, i) => c(`t${i}`, 124, "8A")), { limit: 5 })).toHaveLength(5);
  });

  it("a bench copy without BPM/key doesn't hide the recs engine's complete copy of the same track", () => {
    const ranked = rankFits(last, [c("same", null, null, { source: "bench" }), c("same", 124, "8A", { source: "recs" })]);
    expect(ranked.map((r) => [r.track.spotify_id, r.track.source])).toEqual([["same", "recs"]]);
  });
});
