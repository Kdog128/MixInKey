import { describe, expect, it } from "vitest";
import { angleCounts, buildRefillSearch, buildSearches, DIG_CANDIDATES } from "@/lib/dig/prompts";

const input = {
  brief: "Rooftop day party, Afro house into UK garage.",
  settings: {
    theme: "Summer",
    crowdType: "Rooftop / day party",
    genres: ["Afro House", "UK Garage"],
    energyMin: 4,
    energyMax: 8,
    popularity: 20,
    wanted: [{ title: "Umoya", artist: "Amani Sol" }],
  },
  taste: ["Latin, reggaeton and afro house? Yes (latin house, reggaeton, afro house)"],
  avoid: ["Big Room Bro — Drop"],
};

describe("angleCounts", () => {
  it("splits 75 evenly in the middle and leans with popularity", () => {
    expect(angleCounts(75, 50)).toEqual({ edits: 25, underground: 25, era: 25 });
    expect(angleCounts(75, 0)).toEqual({ edits: 15, underground: 35, era: 25 });
    expect(angleCounts(75, 100)).toEqual({ edits: 35, underground: 15, era: 25 });
    expect(Object.values(angleCounts(30, 37)).reduce((a, b) => a + b)).toBe(30);
  });
});

describe("buildSearches", () => {
  it("builds three angles that carry the brief, settings, taste, wanted and avoid lists", () => {
    const searches = buildSearches(input);
    expect(searches.map((s) => [s.angle, s.count])).toEqual([
      ["edits", 19],
      ["underground", 31],
      ["era", 25],
    ]);
    expect(searches.reduce((n, s) => n + s.count, 0)).toBe(DIG_CANDIDATES);
    const underground = searches[1].user;
    expect(underground).toMatch(/^Angle: underground — Underground picks that fit/);
    expect(underground).toContain("Rooftop day party, Afro house into UK garage.");
    expect(underground).toContain("Theme: Summer\nCrowd: Rooftop / day party\nEnergy range: 4 to 8 out of 10\nGenres/styles: Afro House, UK Garage");
    expect(underground).toContain("Popularity 20/100 (Deep underground): favour lesser-known artists");
    expect(underground).toContain("- Latin, reggaeton and afro house? Yes");
    expect(underground).toContain("Tracks the DJ already wants (include them, or good edits of them):\n- Amani Sol — Umoya");
    expect(underground).toContain("Don't suggest these again:\n- Big Room Bro — Drop");
    expect(underground).toMatch(/Return 31 tracks\.$/);
    expect(searches[0].system).toMatch(/exactly as a page you cite states them/);
  });

  it("leaves out empty sections and uses mainstream wording at high popularity", () => {
    const [edits] = buildSearches({ brief: "Wedding", settings: { popularity: 90 }, taste: [], avoid: [] });
    expect(edits.user).not.toContain("taste profile");
    expect(edits.user).not.toContain("Don't suggest");
    expect(edits.user).toContain("favour tracks a crowd recognises");
  });
});

describe("buildRefillSearch", () => {
  it("asks for a few more like the 🔥 tracks, without the wanted list", () => {
    const search = buildRefillSearch({ ...input, seeds: ["Amani Sol — Umoya"], count: 8 });
    expect(search).toMatchObject({ angle: "refill", count: 8 });
    expect(search.user).toMatch(/^Angle: refill/);
    expect(search.user).toContain("The DJ's 🔥 tracks:\n- Amani Sol — Umoya");
    expect(search.user).not.toContain("already wants");
    expect(search.user).toMatch(/Return 8 tracks\.$/);
  });
});
