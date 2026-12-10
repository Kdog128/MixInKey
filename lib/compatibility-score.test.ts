import { describe, expect, it } from "vitest";
import { parseMusicalKeyString, type CamelotKey } from "@/lib/camelot";
import {
  computeOverallCompatibility,
  getCompatibilityScoreStyle,
  resolveCamelotKey,
  type CompatibilityScoreInput,
} from "@/lib/compatibility-score";

const key = (label: string) => parseMusicalKeyString(label)!;

const features = (overrides: Partial<CompatibilityScoreInput> = {}): CompatibilityScoreInput => ({
  bpm: 124,
  camelot: key("8A"),
  popularity: 0,
  duration_ms: 0,
  genres: [],
  release_date: null,
  ...overrides,
});

describe("resolveCamelotKey", () => {
  it("returns null for a missing key", () => {
    expect(resolveCamelotKey(null)).toBeNull();
    expect(resolveCamelotKey(undefined)).toBeNull();
    expect(resolveCamelotKey({} as CamelotKey)).toBeNull();
  });

  it("returns a complete key as is", () => {
    const k = key("5B");
    expect(resolveCamelotKey(k)).toBe(k);
  });

  it("rebuilds a partial key (e.g. cached JSON) from its label, then its musical key", () => {
    expect(resolveCamelotKey({ label: "9A" } as CamelotKey)).toEqual(key("9A"));
    expect(resolveCamelotKey({ number: 9, letter: "C", label: "9A" } as unknown as CamelotKey)).toEqual(key("9A"));
    expect(resolveCamelotKey({ musicalKey: "F#m" } as CamelotKey)).toEqual(key("11A"));
    expect(resolveCamelotKey({ label: "nope" } as CamelotKey)).toBeNull();
  });
});

describe("computeOverallCompatibility", () => {
  it("needs BPM and key on both tracks", () => {
    expect(computeOverallCompatibility(features({ bpm: null }), features())).toBeNull();
    expect(computeOverallCompatibility(features(), features({ bpm: null }))).toBeNull();
    expect(computeOverallCompatibility(features({ camelot: null }), features())).toBeNull();
    expect(computeOverallCompatibility(features(), features({ camelot: { label: "zz" } as CamelotKey }))).toBeNull();
  });

  it("scores key and BPM alone when nothing else is known on both sides", () => {
    const result = computeOverallCompatibility(features(), features({ camelot: key("9A"), bpm: 124 }));
    // key: energy boost 80, BPM: 100 → 90
    expect(result).toEqual({ score: 90, factorCount: 2, weightingText: "Weighted: key (50%), BPM (50%)" });
  });

  it("only counts a factor when both tracks have it", () => {
    const one = features({ popularity: 60, duration_ms: 360_000, genres: ["house"], release_date: "2020" });
    const result = computeOverallCompatibility(one, features());
    expect(result?.factorCount).toBe(2);
  });

  it("uses all six factors when both tracks have them", () => {
    const a = features({
      bpm: 128,
      popularity: 60,
      duration_ms: 360_000,
      genres: ["house", "deep house"],
      release_date: "2020-01-01",
    });
    const b = features({
      bpm: 128,
      popularity: 62,
      duration_ms: 365_000,
      genres: ["House", "Deep House", "afro house"],
      release_date: "2021",
    });
    // key 100, BPM 100, popularity 100, duration 100 (×0.80) + genre 85, release 85 (×0.20) = 97
    expect(computeOverallCompatibility(a, b)).toEqual({
      score: 97,
      factorCount: 6,
      weightingText: "Weighted: key (25%), BPM (25%), popularity (15%), duration (15%), genre (10%), release (10%)",
    });
  });

  it("is symmetric in its arguments", () => {
    const a = features({ bpm: 122, camelot: key("4A"), popularity: 30, duration_ms: 300_000, genres: ["uk garage"] });
    const b = features({ bpm: 130, camelot: key("6B"), popularity: 70, duration_ms: 420_000, genres: ["speed garage"] });
    expect(computeOverallCompatibility(a, b)).toEqual(computeOverallCompatibility(b, a));
  });

  it("drops to the clash floor for far keys and tempos", () => {
    const result = computeOverallCompatibility(features({ bpm: 90 }), features({ bpm: 200, camelot: key("2A") }));
    // key 15, BPM 10 → 12.5 → 13
    expect(result?.score).toBe(13);
  });
});

describe("getCompatibilityScoreStyle", () => {
  it("labels the score bands with inclusive lower bounds", () => {
    const cases: Array<[number, string]> = [
      [100, "Highly Compatible"],
      [90, "Highly Compatible"],
      [89, "Compatible"],
      [70, "Compatible"],
      [69, "Moderate"],
      [50, "Moderate"],
      [49, "Borderline"],
      [30, "Borderline"],
      [29, "Incompatible"],
      [0, "Incompatible"],
    ];
    for (const [score, label] of cases) expect(getCompatibilityScoreStyle(score).label, String(score)).toBe(label);
  });

  it("gives each band its own colour", () => {
    const colors = [95, 75, 55, 35, 5].map((score) => getCompatibilityScoreStyle(score).color);
    expect(new Set(colors).size).toBe(5);
  });
});
