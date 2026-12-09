import { describe, expect, it } from "vitest";
import {
  COMPATIBILITY_FACTOR_TOTAL,
  getBpmCompatibility,
  getBpmDirection,
  getCamelotKey,
  getDurationCompatibility,
  getGenreCompatibility,
  getKeyCompatStyle,
  getKeyCompatibility,
  getMixBadgeTooltip,
  getMixingTip,
  getOverallCompatibility,
  getOverallCompatibilityFromAvailableFactors,
  getPopularityCompatibility,
  getReleaseDateCompatibility,
  getStatBadgeStyle,
  getTransitionAnalysis,
  getTransitionTooltip,
  parseMusicalKeyString,
  resolveTransitionCamelotKey,
  type CamelotKey,
  type CompatibilityType,
} from "@/lib/camelot";

const key = (label: string) => parseMusicalKeyString(label)!;
const mod12 = (n: number) => ((n % 12) + 12) % 12;

const ALL_KEYS: Array<{ pitch: number; mode: number; key: CamelotKey }> = [];
for (let pitch = 0; pitch < 12; pitch++) {
  for (const mode of [0, 1]) ALL_KEYS.push({ pitch, mode, key: getCamelotKey(pitch, mode)! });
}

const TYPES: CompatibilityType[] = [
  "perfect",
  "energy_boost",
  "energy_drop",
  "relative",
  "adjacent",
  "compatible",
  "incompatible",
];

/** The wheel spelled out independently: Camelot number for each pitch class, minor (A) and major (B). */
const STANDARD_WHEEL: Record<string, string> = {
  Cm: "5A", C: "8B", "C#m": "12A", Db: "3B", Dm: "7A", D: "10B", Ebm: "2A", Eb: "5B",
  Em: "9A", E: "12B", Fm: "4A", F: "7B", "F#m": "11A", "F#": "2B", Gm: "6A", G: "9B",
  "G#m": "1A", Ab: "4B", Am: "8A", A: "11B", Bbm: "3A", Bb: "6B", Bm: "10A", B: "1B",
};

describe("getCamelotKey", () => {
  it("covers all 24 wheel positions exactly once", () => {
    const labels = ALL_KEYS.map(({ key: k }) => k.label);
    expect(new Set(labels).size).toBe(24);
    for (let n = 1; n <= 12; n++) {
      expect(labels).toContain(`${n}A`);
      expect(labels).toContain(`${n}B`);
    }
  });

  it("matches the standard wheel, minor = A and major = B", () => {
    for (const { mode, key: k } of ALL_KEYS) {
      expect(STANDARD_WHEEL[k.musicalKey]).toBe(k.label);
      expect(k.letter).toBe(mode === 0 ? "A" : "B");
      expect(k.label).toBe(`${k.number}${k.letter}`);
    }
  });

  it("puts a relative major three semitones above its minor on the same number", () => {
    for (let pitch = 0; pitch < 12; pitch++) {
      expect(getCamelotKey(mod12(pitch + 3), 1)!.number).toBe(getCamelotKey(pitch, 0)!.number);
    }
  });

  it("moves one step clockwise per fifth (+7 semitones)", () => {
    for (const { pitch, mode, key: k } of ALL_KEYS) {
      expect(getCamelotKey(mod12(pitch + 7), mode)!.number).toBe((k.number % 12) + 1);
    }
  });

  it("returns null outside 0–11 or for an unknown mode", () => {
    expect(getCamelotKey(-1, 0)).toBeNull();
    expect(getCamelotKey(12, 1)).toBeNull();
    expect(getCamelotKey(0, 2)).toBeNull();
    expect(getCamelotKey(0, -1)).toBeNull();
  });
});

describe("parseMusicalKeyString", () => {
  it("round-trips every key through its Camelot label and its key name", () => {
    for (const { key: k } of ALL_KEYS) {
      expect(parseMusicalKeyString(k.label)).toEqual(k);
      expect(parseMusicalKeyString(k.musicalKey)).toEqual(k);
    }
  });

  it("accepts Camelot labels in any case, with inner or outer spaces", () => {
    for (const raw of ["8A", "8a", " 8A ", "8 A", "08A"]) expect(parseMusicalKeyString(raw)?.label).toBe("8A");
    expect(parseMusicalKeyString("12b")?.label).toBe("12B");
    expect(parseMusicalKeyString("1B")?.musicalKey).toBe("B");
  });

  it("rejects Camelot numbers outside 1–12 and letters other than A/B", () => {
    for (const raw of ["0A", "13B", "100A", "8C", "A8"]) expect(parseMusicalKeyString(raw)).toBeNull();
  });

  it("reads long, short and dashed key names", () => {
    const cases: Array<[string, string]> = [
      ["A minor", "8A"],
      ["A Minor", "8A"],
      ["a  minor", "8A"],
      ["Amin", "8A"],
      ["A min", "8A"],
      ["Am", "8A"],
      ["A m", "8A"],
      ["a-minor", "8A"],
      ["C major", "8B"],
      ["Cmaj", "8B"],
      ["C maj", "8B"],
      ["c-major", "8B"],
      ["C", "8B"],
      ["F# minor", "11A"],
      ["F#m", "11A"],
      ["Gb major", "2B"],
      ["Bb", "6B"],
      ["Bbm", "3A"],
      ["bb minor", "3A"],
      ["Bm", "10A"],
      ["B", "1B"],
      ["Ebmaj", "5B"],
    ];
    for (const [raw, label] of cases) expect(parseMusicalKeyString(raw)?.label, raw).toBe(label);
  });

  it("treats sharps and their enharmonic flats as the same key", () => {
    const pairs: Array<[string, string]> = [
      ["C#", "Db"],
      ["D#m", "Ebm"],
      ["F#", "Gb"],
      ["G#m", "Abm"],
      ["A#", "Bb"],
    ];
    for (const [sharp, flat] of pairs) expect(parseMusicalKeyString(sharp)).toEqual(parseMusicalKeyString(flat));
  });

  it("returns null for empty or unreadable input", () => {
    for (const raw of ["", "   ", "H", "H minor", "E♭", "Cb", "garbage", "8", "minor"]) {
      expect(parseMusicalKeyString(raw), JSON.stringify(raw)).toBeNull();
    }
  });
});

/** Independent oracle for the wheel relationships `getKeyCompatibility` scores. */
function expectedCompatibility(a: CamelotKey, b: CamelotKey): { type: CompatibilityType; score: number } {
  const step = mod12(b.number - a.number);
  const distance = Math.min(step, 12 - step);
  if (a.label === b.label) return { type: "perfect", score: 100 };
  if (distance === 0) return { type: "relative", score: 88 };
  if (distance === 1 && a.letter === b.letter) {
    return step === 1 ? { type: "energy_boost", score: 80 } : { type: "energy_drop", score: 80 };
  }
  if (distance === 1) return { type: "adjacent", score: 65 };
  if (distance === 2) return { type: "compatible", score: 45 };
  return { type: "incompatible", score: 15 };
}

describe("getKeyCompatibility", () => {
  it("matches the wheel oracle for all 576 ordered key pairs", () => {
    for (const { key: a } of ALL_KEYS) {
      for (const { key: b } of ALL_KEYS) {
        const result = getKeyCompatibility(a, b);
        expect({ type: result.type, score: result.score }, `${a.label} → ${b.label}`).toEqual(
          expectedCompatibility(a, b)
        );
      }
    }
  });

  it("names the classic moves", () => {
    const cases: Array<[string, string, CompatibilityType, string]> = [
      ["8A", "8A", "perfect", "Perfect Match"],
      ["8A", "8B", "relative", "Relative Key"],
      ["8B", "8A", "relative", "Relative Key"],
      ["8A", "9A", "energy_boost", "Energy Boost"],
      ["8A", "7A", "energy_drop", "Energy Drop"],
      ["8A", "9B", "adjacent", "Adjacent Key"],
      ["8B", "7A", "adjacent", "Adjacent Key"],
      ["8A", "10A", "compatible", "Compatible"],
      ["8A", "6B", "compatible", "Compatible"],
      ["8A", "2A", "incompatible", "Incompatible"],
      ["8A", "11B", "incompatible", "Incompatible"],
    ];
    for (const [a, b, type, label] of cases) {
      expect(getKeyCompatibility(key(a), key(b)), `${a} → ${b}`).toMatchObject({ type, label });
    }
  });

  it("wraps round the wheel between 12 and 1", () => {
    expect(getKeyCompatibility(key("12A"), key("1A")).type).toBe("energy_boost");
    expect(getKeyCompatibility(key("1A"), key("12A")).type).toBe("energy_drop");
    expect(getKeyCompatibility(key("12B"), key("1B")).type).toBe("energy_boost");
    expect(getKeyCompatibility(key("12A"), key("1B")).type).toBe("adjacent");
    expect(getKeyCompatibility(key("11A"), key("1A")).type).toBe("compatible");
    expect(getKeyCompatibility(key("2B"), key("12B")).type).toBe("compatible");
  });

  it("scores symmetrically; only boost and drop swap with direction", () => {
    for (const { key: a } of ALL_KEYS) {
      for (const { key: b } of ALL_KEYS) {
        const there = getKeyCompatibility(a, b);
        const back = getKeyCompatibility(b, a);
        expect(back.score).toBe(there.score);
        const swapped = { energy_boost: "energy_drop", energy_drop: "energy_boost" } as Record<string, string>;
        expect(back.type).toBe(swapped[there.type] ?? there.type);
      }
    }
  });

  it("always describes the result", () => {
    for (const { key: a } of ALL_KEYS) {
      for (const { key: b } of ALL_KEYS) expect(getKeyCompatibility(a, b).description).not.toBe("");
    }
  });
});

describe("badge styles, tooltips and tips", () => {
  it("gives every compatibility type its own colour", () => {
    const colors = TYPES.map((type) => getKeyCompatStyle(type).color);
    expect(new Set(colors).size).toBe(TYPES.length);
    for (const type of TYPES) {
      const style = getKeyCompatStyle(type);
      expect(style.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(style.bg).toMatch(/^rgba\(/);
      expect(style.border).toMatch(/^rgba\(/);
    }
  });

  it("has a distinct tooltip and a mixing tip for every type", () => {
    const tooltips = TYPES.map(getMixBadgeTooltip);
    expect(new Set(tooltips).size).toBe(TYPES.length);
    for (const type of TYPES) expect(getMixingTip({ type, label: "", score: 0, description: "" })).not.toBe("");
    expect(getMixingTip(getKeyCompatibility(key("8A"), key("2A")))).toMatch(/transition track/);
    expect(getMixingTip(getKeyCompatibility(key("8A"), key("9A")))).toMatch(/^Energy boost/);
  });

  it("colours stat badges green from 70, amber from 50, red below", () => {
    const green = getStatBadgeStyle(100).color;
    const amber = getStatBadgeStyle(50).color;
    const red = getStatBadgeStyle(0).color;
    expect(new Set([green, amber, red]).size).toBe(3);
    expect(getStatBadgeStyle(70).color).toBe(green);
    expect(getStatBadgeStyle(69.9).color).toBe(amber);
    expect(getStatBadgeStyle(49.9).color).toBe(red);
  });
});

describe("getBpmDirection", () => {
  it("is unknown without both BPMs", () => {
    expect(getBpmDirection(null, 124)).toBe("unknown");
    expect(getBpmDirection(124, null)).toBe("unknown");
    expect(getBpmDirection(null, null)).toBe("unknown");
  });

  it("holds steady within 2 BPM either way, inclusive", () => {
    expect(getBpmDirection(124, 124)).toBe("steady");
    expect(getBpmDirection(124, 126)).toBe("steady");
    expect(getBpmDirection(124, 122)).toBe("steady");
    expect(getBpmDirection(124, 126.5)).toBe("rising");
    expect(getBpmDirection(124, 121.5)).toBe("falling");
  });
});

describe("resolveTransitionCamelotKey", () => {
  it("prefers the Camelot label, then the musical key", () => {
    expect(resolveTransitionCamelotKey({ bpm: null, camelot_label: "8A", musical_key: "C" })?.label).toBe("8A");
    expect(resolveTransitionCamelotKey({ bpm: null, camelot_label: null, musical_key: "C" })?.label).toBe("8B");
    expect(resolveTransitionCamelotKey({ bpm: null, camelot_label: "", musical_key: "Am" })?.label).toBe("8A");
    expect(resolveTransitionCamelotKey({ bpm: null, camelot_label: null })).toBeNull();
  });

  it("does not fall back to the musical key when the label is present but unreadable", () => {
    // Current behaviour: a non-empty label wins even if it doesn't parse.
    expect(resolveTransitionCamelotKey({ bpm: null, camelot_label: "junk", musical_key: "Am" })).toBeNull();
  });
});

describe("getTransitionAnalysis", () => {
  const track = (camelot_label: string | null, bpm: number | null) => ({ camelot_label, bpm });

  it("is null when either key is unknown", () => {
    expect(getTransitionAnalysis(track(null, 124), track("8A", 124))).toBeNull();
    expect(getTransitionAnalysis(track("8A", 124), track("zz", 124))).toBeNull();
  });

  it("labels BPM moves on perfect, relative and ±2 keys as building or winding down", () => {
    expect(getTransitionAnalysis(track("8A", 120), track("8A", 126))?.energyLabel).toBe("Building Energy");
    expect(getTransitionAnalysis(track("8A", 126), track("8B", 120))?.energyLabel).toBe("Winding Down");
    expect(getTransitionAnalysis(track("8A", 120), track("10A", 126))?.energyLabel).toBe("Building Energy");
    expect(getTransitionAnalysis(track("8A", 124), track("8A", 125))?.energyLabel).toBe("Perfect Match");
    expect(getTransitionAnalysis(track("8A", null), track("8B", 125))?.energyLabel).toBe("Relative Key");
  });

  it("keeps the key label for boosts, drops, adjacent and clashing keys whatever the BPM does", () => {
    expect(getTransitionAnalysis(track("8A", 120), track("9A", 128))?.energyLabel).toBe("Energy Boost");
    expect(getTransitionAnalysis(track("8A", 128), track("7A", 120))?.energyLabel).toBe("Energy Drop");
    expect(getTransitionAnalysis(track("8A", 120), track("9B", 128))?.energyLabel).toBe("Adjacent Key");
    expect(getTransitionAnalysis(track("8A", 120), track("2A", 128))?.energyLabel).toBe("Incompatible");
  });

  it("explains each case in the tooltip", () => {
    const tip = (a: [string, number | null], b: [string, number | null]) =>
      getTransitionAnalysis(track(...a), track(...b))!.tooltip;
    expect(tip(["8A", 120], ["2A", 128])).toMatch(/^Keys too far apart.*won't fix/);
    expect(tip(["8A", 120], ["8A", 126])).toBe("Same Camelot key. BPM rises by more than 2 — builds energy into the next track.");
    expect(tip(["8A", 126], ["8B", 120])).toBe("Relative major/minor pair. BPM falls by more than 2 — eases energy into the next track.");
    expect(tip(["8A", 120], ["10A", 126])).toMatch(/^Harmonically compatible keys\. BPM rises/);
    expect(tip(["8A", 126], ["10A", 120])).toMatch(/^Harmonically compatible keys\. BPM falls/);
    expect(tip(["8A", null], ["9A", 124])).toBe(getMixBadgeTooltip("energy_boost"));
    expect(tip(["8A", 124], ["9A", 125])).toMatch(/BPM stays within 2 — energy level holds\.$/);
    expect(tip(["8A", 120], ["9B", 128])).toMatch(/BPM rises to the next track — adds pace\.$/);
    expect(tip(["8A", 128], ["9B", 120])).toMatch(/BPM drops to the next track — slows the groove\.$/);
  });

  it("builds the tooltip with getTransitionTooltip", () => {
    const analysis = getTransitionAnalysis(track("8A", 124), track("9A", 124))!;
    const { tooltip, ...core } = analysis;
    expect(getTransitionTooltip(core)).toBe(tooltip);
  });
});

describe("getBpmCompatibility", () => {
  it("scores near-identical tempos high, in either order", () => {
    expect(getBpmCompatibility(128, 128)).toBe(100);
    expect(getBpmCompatibility(125.5, 128)).toBe(100); // ratio 1.0199
    expect(getBpmCompatibility(122, 128)).toBe(85); // 1.049
    expect(getBpmCompatibility(117, 128)).toBe(70); // 1.094
    for (const [a, b] of [[122, 128], [117, 128], [64, 128], [100, 300]]) {
      expect(getBpmCompatibility(a, b)).toBe(getBpmCompatibility(b, a));
    }
  });

  it("scores half and double time as 60", () => {
    expect(getBpmCompatibility(64, 128)).toBe(60);
    expect(getBpmCompatibility(87, 174)).toBe(60);
    expect(getBpmCompatibility(85, 174)).toBe(60); // 2.047
  });

  it("scores far-apart tempos 10", () => {
    expect(getBpmCompatibility(100, 211)).toBe(10); // 2.11: just past the half-time window
    expect(getBpmCompatibility(60, 174)).toBe(10);
  });

  it("characterises the known half-time overlap: every ratio in (1.1, 2.1] scores 60", () => {
    // Known issue (qa/RECS_HANDOFF.md, owned by the recs agent): the half-time check
    // max / (min * 2) <= 1.05 is true for any ratio up to 2.1, so it also catches
    // ordinary 10–100% tempo gaps. The `<= 1.2 → 50` and `<= 1.3 → 30` branches are
    // unreachable today. This test pins the current behaviour; update it with the fix.
    for (let ratio = 1.101; ratio <= 2.1; ratio += 0.05) {
      expect(getBpmCompatibility(100, 100 * ratio), `ratio ${ratio.toFixed(3)}`).toBe(60);
    }
    expect(getBpmCompatibility(120, 140)).toBe(60); // ratio 1.167
    expect(getBpmCompatibility(100, 125)).toBe(60); // ratio 1.25
  });

  it.todo("scores ratios in (1.1, 1.2] as 50 and (1.2, 1.3] as 30 once half time only matches ratios near 2 (recs agent)");

  it("treats a zero BPM as incompatible", () => {
    expect(getBpmCompatibility(0, 128)).toBe(10);
    expect(getBpmCompatibility(0, 0)).toBe(10);
  });
});

describe("factor scores", () => {
  it("popularity: closer popularity scores higher, with inclusive steps", () => {
    const cases: Array<[number, number]> = [
      [0, 100], [5, 100], [6, 85], [15, 85], [16, 70], [25, 70], [26, 50], [40, 50], [41, 35], [55, 35], [56, 20], [100, 20],
    ];
    for (const [diff, score] of cases) {
      expect(getPopularityCompatibility(50 - diff / 2, 50 + diff / 2), `diff ${diff}`).toBe(score);
    }
    expect(getPopularityCompatibility(80, 20)).toBe(getPopularityCompatibility(20, 80));
  });

  it("duration: steps at 15, 30, 60, 90 and 120 seconds apart", () => {
    const cases: Array<[number, number]> = [
      [0, 100], [15, 100], [16, 85], [30, 85], [31, 70], [60, 70], [61, 55], [90, 55], [91, 40], [120, 40], [121, 25],
    ];
    for (const [seconds, score] of cases) {
      expect(getDurationCompatibility(360_000, 360_000 + seconds * 1000), `${seconds}s`).toBe(score);
    }
  });

  it("genre: shared genres count case-insensitively", () => {
    expect(getGenreCompatibility([], [])).toBe(60);
    expect(getGenreCompatibility(["house"], [])).toBe(45);
    expect(getGenreCompatibility([], ["house"])).toBe(45);
    expect(getGenreCompatibility(["House"], ["house"])).toBe(65);
    expect(getGenreCompatibility(["house", "deep house"], ["Deep House", "house"])).toBe(85);
    expect(getGenreCompatibility(["house", "deep house", "afro house"], ["afro house", "house", "deep house", "uk garage"])).toBe(100);
  });

  it("genre: falls back to shared words longer than 3 letters", () => {
    expect(getGenreCompatibility(["afro house"], ["deep house", "afro tech"])).toBe(55); // afro + house
    expect(getGenreCompatibility(["deep house"], ["tech house"])).toBe(42); // house
    expect(getGenreCompatibility(["uk garage"], ["uk drill"])).toBe(20); // "uk" is too short
    expect(getGenreCompatibility(["techno"], ["ambient"])).toBe(20);
  });

  it("release date: closer years score higher; unknown dates are neutral", () => {
    expect(getReleaseDateCompatibility(null, "2020")).toBe(50);
    expect(getReleaseDateCompatibility("2020", null)).toBe(50);
    expect(getReleaseDateCompatibility("soon", "2020")).toBe(50);
    expect(getReleaseDateCompatibility("2020-05-01", "2020")).toBe(100);
    expect(getReleaseDateCompatibility("2020", "2022-01-01")).toBe(85);
    expect(getReleaseDateCompatibility("2020", "2025")).toBe(70);
    expect(getReleaseDateCompatibility("2010", "2020")).toBe(55);
    expect(getReleaseDateCompatibility("2009", "2020")).toBe(35);
  });
});

describe("getOverallCompatibilityFromAvailableFactors", () => {
  it("splits key and BPM 50/50 when they are the only factors", () => {
    expect(getOverallCompatibilityFromAvailableFactors({ keyScore: 100, bpmScore: 60 })).toEqual({
      score: 80,
      factorCount: 2,
      weightingText: "Weighted: key (50%), BPM (50%)",
    });
  });

  it("uses all six weights (25/25/15/15/10/10) when every factor is known", () => {
    const result = getOverallCompatibilityFromAvailableFactors({
      keyScore: 100,
      bpmScore: 100,
      popularityScore: 0,
      durationScore: 0,
      genreScore: 0,
      releaseScore: 0,
    });
    expect(result.factorCount).toBe(COMPATIBILITY_FACTOR_TOTAL);
    expect(result.score).toBe(50);
    expect(result.weightingText).toBe(
      "Weighted: key (25%), BPM (25%), popularity (15%), duration (15%), genre (10%), release (10%)"
    );
  });

  it("renormalises the weights over the factors present, treating null and undefined alike", () => {
    const result = getOverallCompatibilityFromAvailableFactors({
      keyScore: 100,
      bpmScore: 100,
      popularityScore: null,
      durationScore: 10,
      genreScore: undefined,
    });
    // key .25, BPM .25, duration .15 → 100·(.5/.65) + 10·(.15/.65) = 79.2
    expect(result).toEqual({
      score: 79,
      factorCount: 3,
      weightingText: "Weighted: key (38%), BPM (38%), duration (23%)",
    });
  });

  it("counts a zero factor score as known", () => {
    expect(getOverallCompatibilityFromAvailableFactors({ keyScore: 100, bpmScore: 100, releaseScore: 0 }).factorCount).toBe(3);
  });
});

describe("getOverallCompatibility (legacy audio-features weighting)", () => {
  it("weights key 35%, BPM 35%, energy 20%, danceability 10%", () => {
    expect(getOverallCompatibility(100, 100, 0.5, 0.5, 0.7, 0.7)).toBe(100);
    expect(getOverallCompatibility(100, 100, 0, 1, 0, 1)).toBe(70);
    expect(getOverallCompatibility(0, 0, 0.8, 0.8, 0.8, 0.8)).toBe(30);
    expect(getOverallCompatibility(80, 60, 0.6, 0.8, 0.5, 0.9)).toBe(71); // 28 + 21 + 80·.2 + 60·.1
  });
});
