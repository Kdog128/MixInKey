import { describe, expect, it } from "vitest";
import { parseMusicalKeyString } from "@/lib/camelot";
import { scoreMatch, sharedGenres, shiftedVocalKey, vocalKeyFit } from "@/lib/mashups/rank";

const key = (label: string) => parseMusicalKeyString(label)!;

describe("vocalKeyFit", () => {
  it("takes keys that mix as they are", () => {
    expect(vocalKeyFit(key("8A"), key("8A"), 125)).toEqual({ type: "perfect", label: "Perfect Match", score: 100, shift: null });
    expect(vocalKeyFit(key("8A"), key("8B"), 125)).toMatchObject({ type: "relative", score: 88, shift: null });
    expect(vocalKeyFit(key("8A"), key("7A"), 125)).toMatchObject({ type: "energy_drop", score: 80, shift: null });
  });

  it("shifts the vocal (Phase 11) when that makes the keys mix, at 5 points a semitone", () => {
    expect(vocalKeyFit(key("8A"), key("3A"), 128)).toEqual({ type: "perfect", label: "Perfect Match", score: 95, shift: { semitones: -1, key: "8A" } });
    expect(vocalKeyFit(key("8A"), key("10A"), 124)).toEqual({ type: "perfect", label: "Perfect Match", score: 90, shift: { semitones: -2, key: "8A" } });
  });

  it("gives up when nothing within ±3 semitones fits", () => {
    expect(vocalKeyFit(key("8A"), key("9B"), 124)).toBeNull();
  });
});

describe("shiftedVocalKey", () => {
  it("is where the shift takes the vocal, which needn't be the instrumental's key", () => {
    expect(shiftedVocalKey("3A", -1)).toBe("8A");
    expect(shiftedVocalKey("3B", -1)).toBe("8B"); // over an 8A instrumental: relative, not 8A
    expect(shiftedVocalKey("8A", 1)).toBe("3A");
    expect(shiftedVocalKey(null, -1)).toBeNull();
  });
});

describe("sharedGenres", () => {
  it("compares case-insensitively and dedupes", () => {
    expect(sharedGenres(["Tech House", "house"], ["tech house", "TECH HOUSE", "deep house"])).toEqual(["tech house"]);
    expect(sharedGenres(["house"], ["afro house"])).toEqual([]);
  });
});

describe("scoreMatch", () => {
  const perfect = { type: "perfect", label: "Perfect Match", score: 100, shift: null } as const;

  it("is 100 for the same key and tempo, a shared genre and the same energy", () => {
    expect(scoreMatch({ key: perfect, bpmGap: 0, genres: ["house"], energy: [0.7, 0.7] })).toBe(100);
  });

  it("weighs key 45, BPM 25, genre 15 and energy 15; unknowns score half", () => {
    expect(scoreMatch({ key: perfect, bpmGap: 3, genres: ["house"], energy: [0.7, 0.7] })).toBe(88);
    expect(scoreMatch({ key: perfect, bpmGap: 0, genres: [], energy: [0.7, 0.7] })).toBe(85);
    expect(scoreMatch({ key: perfect, bpmGap: 0, genres: null, energy: null })).toBe(85);
    expect(scoreMatch({ key: perfect, bpmGap: 0, genres: ["house"], energy: [0.9, 0.4] })).toBe(85);
    expect(scoreMatch({ key: { ...perfect, score: 80 }, bpmGap: 0, genres: ["house"], energy: [0.7, 0.7] })).toBe(91);
  });
});
