/**
 * Tests for the bridge-track path finder (`lib/bridge-path.ts`, owned by the
 * recs agent), including two quirks noted below.
 */
import { describe, expect, it } from "vitest";
import { parseMusicalKeyString } from "@/lib/camelot";
import {
  BPM_TOLERANCES,
  MAX_INTERMEDIATE_HOPS,
  bpmWithinTolerance,
  findBridgePath,
  isAdjacentOrRelative,
  type BridgeGraphNode,
} from "@/lib/bridge-path";

const key = (label: string) => parseMusicalKeyString(label)!;

const node = (id: string, camelot: string, bpm: number): BridgeGraphNode => ({
  id,
  name: `Track ${id}`,
  artist: "Artist",
  image: null,
  bpm,
  camelot: key(camelot),
});

const ids = (nodes: BridgeGraphNode[] | undefined) => nodes?.map((n) => n.id);

describe("isAdjacentOrRelative", () => {
  it("links same, relative and ±1 keys (either letter)", () => {
    for (const [a, b] of [["8A", "8A"], ["8A", "8B"], ["8A", "9A"], ["8A", "7A"], ["8A", "9B"], ["12A", "1A"]]) {
      expect(isAdjacentOrRelative(key(a), key(b)), `${a}–${b}`).toBe(true);
    }
  });

  it("doesn't link ±2 or further", () => {
    for (const [a, b] of [["8A", "10A"], ["8A", "6B"], ["8A", "2A"], ["1B", "7A"]]) {
      expect(isAdjacentOrRelative(key(a), key(b)), `${a}–${b}`).toBe(false);
    }
  });
});

describe("bpmWithinTolerance", () => {
  it("measures the gap as a fraction of the target BPM, inclusive", () => {
    expect(bpmWithinTolerance(106, 100, 0.06)).toBe(true);
    expect(bpmWithinTolerance(107, 100, 0.06)).toBe(false);
    expect(bpmWithinTolerance(107, 100, 0.08)).toBe(true);
    expect(bpmWithinTolerance(94, 100, 0.06)).toBe(true);
  });

  it("is relative to the target, so swapping the arguments can change the answer", () => {
    expect(bpmWithinTolerance(100, 106.3, 0.06)).toBe(true); // 6.3 / 106.3 = 5.93%
    expect(bpmWithinTolerance(106.3, 100, 0.06)).toBe(false); // 6.3 / 100 = 6.3%
  });

  it("rejects zero or negative tempos", () => {
    expect(bpmWithinTolerance(0, 124, 0.1)).toBe(false);
    expect(bpmWithinTolerance(124, 0, 0.1)).toBe(false);
    expect(bpmWithinTolerance(-124, 124, 0.1)).toBe(false);
  });
});

describe("findBridgePath", () => {
  it("returns null when the start or end track isn't in the graph", () => {
    const nodes = [node("a", "8A", 124)];
    expect(findBridgePath(nodes, "a", "missing")).toBeNull();
    expect(findBridgePath(nodes, "missing", "a")).toBeNull();
    expect(findBridgePath([], "a", "b")).toBeNull();
  });

  it("connects two tracks that already mix, at the tightest tolerance", () => {
    const result = findBridgePath([node("a", "8A", 124), node("b", "9A", 125)], "a", "b");
    expect(result).toMatchObject({ complete: true, bpmTolerance: 0.06 });
    expect(ids(result?.nodes)).toEqual(["a", "b"]);
  });

  it("puts one bridge between keys two steps apart", () => {
    const nodes = [node("start", "8A", 124), node("end", "10A", 124), node("bridge", "9A", 124), node("off", "3B", 124)];
    const result = findBridgePath(nodes, "start", "end");
    expect(result).toMatchObject({ complete: true, bpmTolerance: 0.06 });
    expect(ids(result?.nodes)).toEqual(["start", "bridge", "end"]);
  });

  it("among equally short paths, takes the one in the ends' style", () => {
    // From the cache builder's panel: an amapiano pair bridged through whichever house tracks came first.
    const styled = (id: string, camelot: string, genres: string[]): BridgeGraphNode => ({ ...node(id, camelot, 117), artist: `Artist ${id}`, genres });
    const nodes = [
      styled("water", "2A", ["amapiano"]),
      styled("end", "4A", ["amapiano", "afro house"]),
      styled("house-first", "3A", ["deep house"]), // listed first: today's pick
      styled("amapiano", "3A", ["amapiano"]),
    ];
    expect(ids(findBridgePath(nodes, "water", "end")?.nodes)).toEqual(["water", "amapiano", "end"]);
    // A shared artist with an end counts too.
    const byEndArtist = [...nodes.slice(0, 3), { ...styled("same-artist", "3A", []), artist: "Artist end" }];
    expect(ids(findBridgePath(byEndArtist, "water", "end")?.nodes)).toEqual(["water", "same-artist", "end"]);
  });

  it("with no style to go on, takes the smoother key moves, and never a longer path", () => {
    const nodes = [
      node("start", "8A", 124),
      node("end", "8B", 124),
      node("diagonal", "9B", 124), // 8A → 9B → 8B: adjacent, then energy drop
      node("same", "8A", 124), // 8A → 8A → 8B: perfect, then relative
    ];
    expect(ids(findBridgePath(nodes, "start", "end")?.nodes)).toEqual(["start", "end"]);
    const twoSteps = [node("start", "8A", 124), node("end", "10A", 124), node("cross", "9B", 124), node("straight", "9A", 124)];
    expect(ids(findBridgePath(twoSteps, "start", "end")?.nodes)).toEqual(["start", "straight", "end"]);
  });

  it("ramps the tempo through bridge tracks when the gap is too wide for one mix", () => {
    // 118 → 134 is 11.9% apart; 118 → 124 → 130 → 134 is under 6% at every step.
    const nodes = [node("start", "8A", 118), node("end", "8A", 134), node("b1", "8A", 124), node("b2", "8A", 130)];
    const result = findBridgePath(nodes, "start", "end");
    expect(result).toMatchObject({ complete: true, bpmTolerance: 0.06 });
    expect(ids(result?.nodes)).toEqual(["start", "b1", "b2", "end"]);
  });

  it("widens the BPM tolerance 6% → 8% → 10% only as far as it needs", () => {
    expect(BPM_TOLERANCES).toEqual([0.06, 0.08, 0.1]);
    const at = (bpm: number) => findBridgePath([node("a", "8A", 120), node("b", "8A", bpm)], "a", "b");
    expect(at(127)).toMatchObject({ complete: true, bpmTolerance: 0.06 }); // 7 / 127 = 5.5%
    expect(at(128)).toMatchObject({ complete: true, bpmTolerance: 0.08 }); // 8 / 128 = 6.25%
    expect(at(132)).toMatchObject({ complete: true, bpmTolerance: 0.1 }); // 12 / 132 = 9.1%
    expect(at(140)).toMatchObject({ complete: false, bpmTolerance: 0.1 }); // 20 / 140 = 14.3%
  });

  it(`allows at most ${MAX_INTERMEDIATE_HOPS} bridge tracks`, () => {
    const chain = (length: number) =>
      Array.from({ length }, (_, i) => node(`n${i + 1}`, `${i + 1}A`, 124));
    const fits = findBridgePath(chain(MAX_INTERMEDIATE_HOPS + 2), "n1", `n${MAX_INTERMEDIATE_HOPS + 2}`);
    expect(fits?.complete).toBe(true);
    expect(fits?.nodes).toHaveLength(MAX_INTERMEDIATE_HOPS + 2);

    const tooLong = findBridgePath(chain(MAX_INTERMEDIATE_HOPS + 3), "n1", `n${MAX_INTERMEDIATE_HOPS + 3}`);
    expect(tooLong).toMatchObject({ complete: false, bpmTolerance: 0.1 });
    // The partial path runs as far as the hop limit allows, to the reachable track closest to the target.
    expect(ids(tooLong?.nodes)).toEqual(["n1", "n2", "n3", "n4", "n5", "n6"]);
  });

  it("falls back to the reachable track closest to the target, breaking key ties by BPM", () => {
    const nodes = [
      node("start", "8A", 124),
      node("end", "2A", 126),
      node("a", "9A", 124), // clashes with 2A (15) + BPM 98.4 = 113.4
      node("b", "7A", 126), // clashes with 2A (15) + BPM 100 = 115
      node("c", "3A", 126), // next to 2A, but nothing links it to the start
    ];
    const result = findBridgePath(nodes, "start", "end");
    expect(result).toMatchObject({ complete: false, bpmTolerance: 0.1 });
    expect(ids(result?.nodes)).toEqual(["start", "b"]);
  });

  it("prefers a closer key over a closer BPM in the partial path", () => {
    const nodes = [
      node("start", "8A", 124),
      node("end", "11A", 124),
      node("far-key", "7A", 124), // 7A → 11A: 4 apart, key 15 + BPM 100 = 115
      node("near-key", "9A", 130), // 9A → 11A: 2 apart, key 45 + BPM ≈95 = 140
    ];
    const result = findBridgePath(nodes, "start", "end");
    expect(result?.complete).toBe(false);
    expect(ids(result?.nodes)).toEqual(["start", "near-key"]);
  });

  it("returns just the start track when nothing connects to it", () => {
    const result = findBridgePath([node("start", "8A", 124), node("end", "2A", 124), node("x", "4B", 124)], "start", "end");
    expect(result).toMatchObject({ complete: false, bpmTolerance: 0.1 });
    expect(ids(result?.nodes)).toEqual(["start"]);
  });

  it("never links a track with no BPM", () => {
    const result = findBridgePath([node("a", "8A", 0), node("b", "8A", 124)], "a", "b");
    expect(result?.complete).toBe(false);
  });

  it("returns a partial path away from the start when start and end are the same track (quirk)", () => {
    // A one-track "path" is rejected (length < 2), so the partial search runs and
    // excludes the start/end index: it ends on the closest other track.
    const result = findBridgePath([node("a", "8A", 124), node("b", "9A", 124)], "a", "a");
    expect(result?.complete).toBe(false);
    expect(ids(result?.nodes)).toEqual(["a", "b"]);
  });

  it("measures each edge against the later track in the array, so input order can change the tolerance (quirk)", () => {
    // 100 vs 106.3 BPM: 5.93% of 106.3, but 6.3% of 100.
    const a = node("a", "8A", 100);
    const b = node("b", "8A", 106.3);
    expect(findBridgePath([a, b], "a", "b")?.bpmTolerance).toBe(0.06);
    expect(findBridgePath([b, a], "a", "b")?.bpmTolerance).toBe(0.08);
  });

  it.todo("finds the same path whatever order the candidate tracks come in (needs a symmetric BPM tolerance in lib/bridge-path.ts — recs agent)");

  it("returns valid, shortest paths on random graphs", () => {
    let seed = 0x5eed;
    const random = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    for (let round = 0; round < 200; round++) {
      const nodes = Array.from({ length: 12 }, (_, i) =>
        node(`n${i}`, `${1 + Math.floor(random() * 12)}${random() < 0.5 ? "A" : "B"}`, 118 + Math.round(random() * 16))
      );
      const result = findBridgePath(nodes, "n0", "n1")!;
      const path = result.nodes;
      expect(path[0].id).toBe("n0");
      expect(new Set(ids(path)).size).toBe(path.length);
      expect(path.length).toBeLessThanOrEqual(MAX_INTERMEDIATE_HOPS + 2);

      // Same edge rule as the module: key link + BPM within tolerance of the later node in the array.
      const index = new Map(nodes.map((n, i) => [n.id, i]));
      const linked = (x: BridgeGraphNode, y: BridgeGraphNode, tolerance: number) => {
        const [first, second] = index.get(x.id)! < index.get(y.id)! ? [x, y] : [y, x];
        return isAdjacentOrRelative(first.camelot, second.camelot) && bpmWithinTolerance(first.bpm, second.bpm, tolerance);
      };
      for (let i = 1; i < path.length; i++) {
        expect(linked(path[i - 1], path[i], result.bpmTolerance)).toBe(true);
      }

      // Hop distance from n0 at each tolerance (breadth-first, independent of the module).
      const hops = (tolerance: number) => {
        const dist = new Map([["n0", 0]]);
        const queue = [nodes[0]];
        while (queue.length > 0) {
          const current = queue.shift()!;
          for (const next of nodes) {
            if (dist.has(next.id) || next.id === current.id || !linked(current, next, tolerance)) continue;
            dist.set(next.id, dist.get(current.id)! + 1);
            queue.push(next);
          }
        }
        return dist;
      };
      const reachable = BPM_TOLERANCES.map((tolerance) => hops(tolerance).get("n1"));
      const first = reachable.findIndex((d) => d != null && d <= MAX_INTERMEDIATE_HOPS + 1);
      if (first < 0) {
        expect(result.complete).toBe(false);
        expect(result.bpmTolerance).toBe(0.1);
      } else {
        expect(result.complete).toBe(true);
        expect(result.bpmTolerance).toBe(BPM_TOLERANCES[first]);
        expect(path.at(-1)!.id).toBe("n1");
        expect(path.length - 1).toBe(reachable[first]);
      }
    }
  });
});
