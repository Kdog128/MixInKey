import { describe, expect, it } from "vitest";
import {
  ARC_SHAPES,
  DEFAULT_TRACK_MS,
  DEFAULT_WEIGHTS,
  arcTarget,
  autoBuild,
  peakCurve,
  scoreOrder,
  shapeForVibe,
  type ArcShape,
  type AutoBuildOptions,
  type PlanTrack,
} from "@/lib/plan/auto-build";
import { DEMO_POOL, type FixtureTrack } from "@/lib/plan/plan.fixture";
import { parseMusicalKeyString } from "@/lib/camelot";

/** The demo pool with no locked or 🔥 tracks, so the shape alone drives the order. */
const FREE_POOL: FixtureTrack[] = DEMO_POOL.map((t) => ({ ...t, locked: false, fire: false }));

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const thirds = (xs: number[]) => {
  const k = Math.round(xs.length / 3);
  return [mean(xs.slice(0, k)), mean(xs.slice(k, xs.length - k)), mean(xs.slice(xs.length - k))];
};
const clockwiseSteps = (tracks: { camelot: string }[]) =>
  tracks.slice(1).filter((t, i) => {
    const [a, b] = [parseMusicalKeyString(tracks[i].camelot)!, parseMusicalKeyString(t.camelot)!];
    return (b.number - a.number + 12) % 12 === 1;
  }).length;

const build = (shape: ArcShape, extra: Partial<AutoBuildOptions> = {}, pool = FREE_POOL) =>
  autoBuild(pool, { shape, length: { tracks: 12 }, ...extra });

describe("arcTarget", () => {
  const at = (shape: ArcShape, xs = [0, 0.25, 0.5, 0.75, 0.85, 1]) => xs.map((x) => arcTarget(shape, x));

  it("slow burn climbs to its peak at 85%, then lands", () => {
    const [a, b, c, d, peak, end] = at("slow_burn");
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
    expect(c).toBeLessThan(d);
    expect(d).toBeLessThan(peak);
    expect(peak).toBeCloseTo(0.95, 5);
    expect(end).toBeLessThan(peak);
  });

  it("bangers stay high from the first minute, the opening highest", () => {
    const ys = at("bangers", [0, 0.1, 0.3, 0.6, 0.9, 1]);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0.7);
    expect(ys[0]).toBe(Math.max(...ys));
  });

  it("peak in the middle is symmetric with its top at 50%", () => {
    expect(arcTarget("peak_middle", 0.5)).toBeCloseTo(1, 5);
    expect(arcTarget("peak_middle", 0.2)).toBeCloseTo(arcTarget("peak_middle", 0.8), 10);
    expect(arcTarget("peak_middle", 0)).toBeLessThan(0.2);
  });

  it("around the wheel builds gently", () => {
    expect(at("camelot_wheel", [0, 0.5, 1])).toEqual([0.3, 0.525, 0.75]);
  });

  it("custom interpolates the drawn points, clamped to 0–1, and clamps x", () => {
    expect(arcTarget("custom", 0.25, [0, 1, 0])).toBeCloseTo(0.5, 10);
    expect(arcTarget("custom", 0.5, [0, 1, 0])).toBe(1);
    expect(arcTarget("custom", 2, [0.2, 1.4])).toBe(1);
    expect(arcTarget("custom", -1, [0.2, 0.8])).toBeCloseTo(0.2, 10);
  });

  it("every shape has a label, hint and emoji", () => {
    expect(ARC_SHAPES.map((s) => s.id)).toEqual(["slow_burn", "bangers", "peak_middle", "camelot_wheel", "custom"]);
    for (const shape of ARC_SHAPES) expect(shape.label && shape.hint && shape.emoji).toBeTruthy();
  });
});

describe("autoBuild: each arc shape gives its shape", () => {
  it("slow burn: calm first third, intense last third, the top in the second half", () => {
    const { levels } = build("slow_burn");
    const [first, , last] = thirds(levels);
    expect(last - first).toBeGreaterThan(0.3);
    expect(levels.indexOf(Math.max(...levels))).toBeGreaterThanOrEqual(levels.length / 2);
  });

  it("bangers from minute one: the first tracks are already near the top", () => {
    const { levels } = build("bangers");
    expect(mean(levels.slice(0, 3))).toBeGreaterThan(0.75);
    expect(mean(levels)).toBeGreaterThan(0.65);
    expect(mean(levels.slice(0, 3)) - mean(build("slow_burn").levels.slice(0, 3))).toBeGreaterThan(0.35);
  });

  it("peak in the middle: the middle third is above both ends", () => {
    const [first, middle, last] = thirds(build("peak_middle").levels);
    expect(middle - first).toBeGreaterThan(0.15);
    expect(middle - last).toBeGreaterThan(0.15);
  });

  it("around the Camelot wheel: most steps go one key clockwise, far more than another shape", () => {
    const wheel = build("camelot_wheel").tracks;
    expect(clockwiseSteps(wheel)).toBeGreaterThanOrEqual(6);
    expect(clockwiseSteps(wheel)).toBeGreaterThan(clockwiseSteps(build("bangers").tracks) + 2);
  });

  it("custom: a V drawn high-low-high comes out high-low-high", () => {
    const [first, middle, last] = thirds(build("custom", { curve: [0.9, 0.15, 0.9] }).levels);
    expect(first - middle).toBeGreaterThan(0.2);
    expect(last - middle).toBeGreaterThan(0.2);
  });

  it("reports a target per slot and keeps its levels within 0–1", () => {
    const result = build("peak_middle");
    expect(result.targets).toHaveLength(12);
    expect(result.levels.every((l) => l >= 0 && l <= 1)).toBe(true);
  });
});

describe("autoBuild: the search", () => {
  const lengths = [{ tracks: 6 }, { tracks: 12 }, { tracks: 20 }, { minutes: 60 }, { minutes: 120 }] as const;

  it.each(ARC_SHAPES.map((s) => s.id))("%s never ends worse than its greedy start", (shape) => {
    for (const length of lengths) {
      for (const seed of [1, 2, 3]) {
        const result = autoBuild(DEMO_POOL, { shape, length, seed, iterations: 4000 });
        expect(result.cost.total).toBeLessThanOrEqual(result.greedy.total + 1e-9);
      }
    }
  });

  it("improves on the greedy start on the demo pool for every shape", () => {
    for (const { id } of ARC_SHAPES) {
      const result = autoBuild(DEMO_POOL, { shape: id, length: { tracks: 12 } });
      expect(result.cost.total).toBeLessThan(result.greedy.total * 0.95);
      expect(result.moves).toBeGreaterThan(0);
    }
  });

  it("is deterministic for a seed", () => {
    const options: AutoBuildOptions = { shape: "peak_middle", length: { minutes: 90 }, seed: 42 };
    const a = autoBuild(DEMO_POOL, options);
    const b = autoBuild(DEMO_POOL, options);
    expect(a.tracks.map((t) => t.id)).toEqual(b.tracks.map((t) => t.id));
    expect(a.cost).toEqual(b.cost);
  });

  it("scoreOrder reproduces the objective of the order it returns", () => {
    const options: AutoBuildOptions = { shape: "slow_burn", length: { tracks: 10 } };
    const result = autoBuild(DEMO_POOL, options);
    expect(scoreOrder(result.tracks, options, DEMO_POOL).total).toBeCloseTo(result.cost.total, 9);
  });

  it("each part of the cost is non-negative and they add up to the total", () => {
    const { cost } = autoBuild(DEMO_POOL, { shape: "camelot_wheel", length: { minutes: 75 } });
    const parts = [cost.arc, cost.transitions, cost.wheel, cost.fire, cost.variety, cost.duration];
    expect(parts.every((p) => p >= 0)).toBe(true);
    expect(parts.reduce((a, b) => a + b, 0)).toBeCloseTo(cost.total, 9);
  });
});

describe("autoBuild: inclusion, length and variety", () => {
  it("always includes locked tracks, even when they don't fit the shape", () => {
    const result = autoBuild(DEMO_POOL, { shape: "bangers", length: { tracks: 8 } });
    expect(result.tracks.map((t) => t.id)).toContain("t01");
  });

  it("holds every locked track when there are more than slots", () => {
    const pool = DEMO_POOL.map((t, i) => ({ ...t, locked: i < 5, fire: false }));
    const result = autoBuild(pool, { shape: "slow_burn", length: { tracks: 3 } });
    expect(result.tracks.map((t) => t.id).sort()).toEqual(["t01", "t02", "t03", "t04", "t05"]);
  });

  it("takes 🔥 tracks in where they fit, and leaving one out costs its weight", () => {
    const result = autoBuild(DEMO_POOL, { shape: "slow_burn", length: { tracks: 12 } });
    const ids = result.tracks.map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining(["t03", "t04"]));
    expect(result.cost.fire).toBe(0);
    const withoutFire = result.tracks.filter((t) => !t.fire);
    expect(scoreOrder(withoutFire, { shape: "slow_burn", length: { tracks: 12 } }, DEMO_POOL).fire).toBe(2 * DEFAULT_WEIGHTS.fire);
  });

  it.each([45, 60, 90, 120])("a %i-minute set lands within 3 minutes of the length", (minutes) => {
    const result = autoBuild(DEMO_POOL, { shape: "peak_middle", length: { minutes } });
    expect(Math.abs(result.durationMs - minutes * 60_000)).toBeLessThanOrEqual(3 * 60_000);
  });

  it("keeps the same artist apart when the pool allows it", () => {
    const pool: PlanTrack[] = Array.from({ length: 8 }, (_, i) => ({ id: `v${i}`, artist: i % 2 ? "Aya" : "Bo", bpm: 124, camelot: "8A", energy: 0.6, duration_ms: 360_000 }));
    const { tracks } = autoBuild(pool, { shape: "bangers", length: { tracks: 8 } });
    expect(tracks.slice(1).every((t, i) => t.artist !== tracks[i].artist)).toBe(true);
  });
});

describe("autoBuild: edge cases", () => {
  it("a length that only a short track fits still gets that track, even when the average track overshoots", () => {
    const pool: PlanTrack[] = [
      { id: "short", artist: "Aya", bpm: 124, camelot: "8A", energy: 0.6, duration_ms: 10 * 60_000 },
      { id: "long-mix", artist: "Bo", bpm: 124, camelot: "8A", energy: 0.6, duration_ms: 60 * 60_000 },
    ];
    expect(autoBuild(pool, { shape: "bangers", length: { minutes: 10 } }).tracks.map((t) => t.id)).toEqual(["short"]);
  });

  it("an empty pool gives an empty set", () => {
    const result = autoBuild([], { shape: "slow_burn", length: { tracks: 10 } });
    expect(result.tracks).toEqual([]);
    expect(result.cost.total).toBe(0);
    expect(result.durationMs).toBe(0);
  });

  it("zero tracks asked gives an empty set, or just the locked tracks", () => {
    expect(autoBuild(FREE_POOL, { shape: "bangers", length: { tracks: 0 } }).tracks).toEqual([]);
    expect(autoBuild(DEMO_POOL, { shape: "bangers", length: { tracks: 0 } }).tracks.map((t) => t.id)).toEqual(["t01"]);
  });

  it("asking for more than the pool has uses the whole pool", () => {
    const pool = DEMO_POOL.slice(0, 5);
    expect(autoBuild(pool, { shape: "peak_middle", length: { tracks: 20 } }).tracks).toHaveLength(5);
  });

  it("a single track is a set of one", () => {
    const result = autoBuild(DEMO_POOL.slice(0, 1), { shape: "custom", length: { minutes: 60 } });
    expect(result.tracks.map((t) => t.id)).toEqual(["t01"]);
  });

  it("drops duplicate ids and tracks without an id", () => {
    const pool = [...DEMO_POOL.slice(0, 4), DEMO_POOL[0], { ...DEMO_POOL[1], id: "" }];
    const ids = autoBuild(pool, { shape: "slow_burn", length: { tracks: 10 } }).tracks.map((t) => t.id);
    expect(ids.sort()).toEqual(["t01", "t02", "t03", "t04"]);
  });

  it("places tracks without a BPM, key or duration (unknowns cost, they don't crash)", () => {
    const pool: PlanTrack[] = [
      { id: "a", artist: "A", bpm: 122, camelot: "8A" },
      { id: "b", artist: "B", bpm: null, camelot: null },
      { id: "c", artist: "C", bpm: 128, camelot_label: "9A" },
    ];
    const result = autoBuild(pool, { shape: "slow_burn", length: { tracks: 3 } });
    expect(result.tracks).toHaveLength(3);
    expect(result.durationMs).toBe(3 * DEFAULT_TRACK_MS);
    expect(Number.isFinite(result.cost.total)).toBe(true);
  });

  it("a custom curve with fewer than two points falls back to the default curve", () => {
    const a = autoBuild(DEMO_POOL, { shape: "custom", curve: [0.5], length: { tracks: 8 } });
    const b = autoBuild(DEMO_POOL, { shape: "custom", length: { tracks: 8 } });
    expect(a.tracks.map((t) => t.id)).toEqual(b.tracks.map((t) => t.id));
  });
});

describe("helpers", () => {
  it("peakCurve puts the top where it's asked", () => {
    const curve = peakCurve(0.75, 9);
    expect(curve.indexOf(Math.max(...curve))).toBe(6);
    expect(curve[0]).toBeCloseTo(0.2, 5);
    expect(peakCurve(0)[0]).toBeCloseTo(0.95, 5);
  });

  it.each([
    [{ slot: "peak" }, "bangers"],
    [{ slot: "warmup", energy: "peak" }, "bangers"],
    [{ slot: "late" }, "peak_middle"],
    [{ slot: "warmup", energy: "build" }, "slow_burn"],
    [{}, "slow_burn"],
    [null, "slow_burn"],
  ] as const)("shapeForVibe(%o) is %s", (answers, shape) => {
    expect(shapeForVibe(answers)).toBe(shape);
  });
});
