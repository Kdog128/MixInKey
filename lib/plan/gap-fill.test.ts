import { describe, expect, it } from "vitest";
import { bridgeCandidates, roughTransitions } from "@/lib/plan/gap-fill";
import { isRoughTransition, transitionCost, UNKNOWN_TRANSITION_COST } from "@/lib/plan/transition";

const track = (spotify_id: string, bpm: number | null, camelot: string | null) => ({ spotify_id, bpm, camelot });

describe("transitionCost / isRoughTransition", () => {
  it("is 0 for the same key and tempo and grows with key distance and tempo jump", () => {
    const a = track("a", 124, "8A");
    expect(transitionCost(a, track("b", 124, "8A"))).toBe(0);
    const relative = transitionCost(a, track("c", 124, "8B"));
    const boost = transitionCost(a, track("d", 128, "9A"));
    const clash = transitionCost(a, track("e", 136, "3B"));
    expect(relative).toBeGreaterThan(0);
    expect(boost).toBeGreaterThan(relative);
    expect(clash).toBeGreaterThan(2);
  });

  it("an unknown BPM or key costs the fixed unknown cost and is never rough", () => {
    expect(transitionCost(track("a", null, "8A"), track("b", 124, "8A"))).toBe(UNKNOWN_TRANSITION_COST);
    expect(isRoughTransition(track("a", null, "8A"), track("b", 124, "3B"))).toBe(false);
  });

  it("rough = a Hard Transition or a key clash", () => {
    expect(isRoughTransition(track("a", 124, "8A"), track("b", 131, "8A"))).toBe(true);
    expect(isRoughTransition(track("a", 124, "8A"), track("b", 124, "3B"))).toBe(true);
    expect(isRoughTransition(track("a", 124, "8A"), track("b", 126, "9A"))).toBe(false);
  });
});

describe("roughTransitions", () => {
  it("lists each rough gap by its outgoing index, with its badge", () => {
    const set = [track("a", 122, "8A"), track("b", 123, "9A"), track("c", 131, "3B"), track("d", 131, "3B"), track("e", 120, "8A")];
    const gaps = roughTransitions(set);
    expect(gaps.map((g) => g.index)).toEqual([1, 3]);
    expect(gaps.every((g) => g.badge.label === "Hard Transition")).toBe(true);
    expect(roughTransitions([])).toEqual([]);
    expect(roughTransitions([set[0]])).toEqual([]);
  });
});

describe("bridgeCandidates", () => {
  const from = track("from", 124, "8A");
  const to = track("to", 124, "10A");

  it("keeps only tracks that make both halves smooth, pool/bench before the recs engine, cheapest first", () => {
    const candidates = [
      { track: track("recs-best", 124, "9A"), source: "recs" as const },
      { track: track("pool-ok", 126, "9A"), source: "pool" as const },
      { track: track("bench-best", 124, "9A"), source: "bench" as const },
      { track: track("clash", 124, "3B"), source: "pool" as const },
      { track: track("jump", 132, "9A"), source: "bench" as const },
    ];
    const result = bridgeCandidates(from, to, candidates);
    expect(result.map((c) => c.track.spotify_id)).toEqual(["bench-best", "pool-ok", "recs-best"]);
    expect(result[0].into.label).toBe("Smooth Mix");
    expect(result[0].out.label).toBe("Smooth Mix");
    expect(result[0].cost).toBeLessThan(result[1].cost);
  });

  it("a pool copy without BPM/key doesn't hide the recs engine's complete copy of the same track", () => {
    const result = bridgeCandidates(from, to, [
      { track: track("same", null, null), source: "pool" as const },
      { track: track("same", 124, "9A"), source: "recs" as const },
    ]);
    expect(result.map((c) => [c.track.spotify_id, c.source])).toEqual([["same", "recs"]]);
  });

  it("drops tracks already in the set, duplicates and tracks without a Spotify id or BPM/key, and honours the limit", () => {
    const candidates = [
      { track: track("in-set", 124, "9A"), source: "pool" as const },
      { track: track("dup", 124, "9A"), source: "pool" as const },
      { track: track("dup", 124, "9A"), source: "recs" as const },
      { track: track("", 124, "9A"), source: "bench" as const },
      { track: track("no-key", 124, null), source: "bench" as const },
      ...Array.from({ length: 10 }, (_, i) => ({ track: track(`r${i}`, 124, "9A"), source: "recs" as const })),
    ];
    const result = bridgeCandidates(from, to, candidates, { exclude: ["in-set"], limit: 3 });
    expect(result.map((c) => c.track.spotify_id)).toEqual(["dup", "r0", "r1"]);
    expect(result[0].source).toBe("pool");
  });
});
