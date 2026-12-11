import { describe, expect, it } from "vitest";
import { assignBridgeTargets, type PanelSeed } from "./panel";

const seed = (spotify_id: string, name: string, bpm: number, camelot: string): PanelSeed => ({
  note: "",
  track: { spotify_id, name, artist: "x", album: "", bpm, camelot, genres: [] },
  paired: null,
  bridgeTo: "",
});

describe("assignBridgeTargets", () => {
  it("picks the next seed whose key clashes but is reachable within the hop limit", () => {
    const seeds = assignBridgeTargets([seed("a", "A", 128, "4B"), seed("b", "B", 125, "10B"), seed("c", "C", 126, "7B")]);
    // 4B → 10B is six steps (unreachable in 4 hops); 4B → 7B clashes at three steps.
    expect(seeds[0].bridgeTo).toBe("c");
  });

  it("explains a panel with nothing to bridge to", () => {
    expect(() => assignBridgeTargets([seed("a", "DON'T BELIEVE IT", 128, "4B")])).toThrow(/No bridge target for "DON'T BELIEVE IT"/);
  });
});
