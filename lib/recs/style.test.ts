import { describe, expect, it } from "vitest";
import { styleMatch, type StyleProfile } from "@/lib/recs/style";

const PROFILE: StyleProfile = {
  title: "DON'T BELIEVE IT",
  artists: ["John Summit", "Absolutely"],
  // What production stores for the seed: Last.fm tags, broad ones included.
  genres: ["House", "techno", "tech house", "electronic", "chicago"],
  similar: [{ name: "Dom Dolla", match: 0.9, seed: "John Summit" }],
};

describe("styleMatch", () => {
  it("doesn't let broad tags like 'electronic' count (Radiohead)", () => {
    expect(styleMatch(PROFILE, { artist: "Radiohead", genres: ["alternative", "rock", "electronic"] })).toEqual({
      score: 0,
      evidence: null,
      label: null,
    });
  });

  it("scores a shared specific genre", () => {
    expect(styleMatch(PROFILE, { artist: "Mara Vey", genres: ["Tech House"] })).toEqual({
      score: 0.6,
      evidence: "Tech House, like “DON'T BELIEVE IT”",
      label: "tech house",
    });
  });

  it("gives partial credit for the same family (deep house next to tech house)", () => {
    expect(styleMatch(PROFILE, { artist: "X", genres: ["deep house"] })).toMatchObject({ score: 0.45, label: "house" });
  });

  it("prefers artist evidence: similar artists and shared credits", () => {
    expect(styleMatch(PROFILE, { artist: "Dom Dolla, Someone", genres: [] })).toEqual({
      score: 0.95,
      evidence: "Dom Dolla is close to John Summit's sound",
      label: "close to John Summit",
    });
    expect(styleMatch(PROFILE, { artist: "Absolutely", genres: [] }).score).toBe(1);
  });

  it("keeps garage rock out of the UK garage lane", () => {
    const ukg = { ...PROFILE, genres: ["uk garage", "2 step"] };
    expect(styleMatch(ukg, { artist: "X", genres: ["garage rock"] }).score).toBe(0);
    expect(styleMatch(ukg, { artist: "X", genres: ["Garage-Punk"] }).score).toBe(0);
    expect(styleMatch(ukg, { artist: "X", genres: ["speed garage"] })).toMatchObject({ score: 0.45, label: "garage" });
  });

  it("credits the strongest similar-artist match, whichever seed artist it came from", () => {
    const profile = {
      ...PROFILE,
      similar: [
        { name: "Dom Dolla", match: 0.1, seed: "Absolutely" },
        { name: "Dom Dolla", match: 0.9, seed: "John Summit" },
      ],
    };
    expect(styleMatch(profile, { artist: "Dom Dolla", genres: [] })).toMatchObject({ score: 0.95, label: "close to John Summit" });
  });

  it("has no evidence for an untagged unknown", () => {
    expect(styleMatch(PROFILE, { artist: "Unknown Producer", genres: [] }).score).toBe(0);
  });
});
