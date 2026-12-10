import { describe, expect, it } from "vitest";
import { briefSettingsSchema } from "@/lib/dig/brief";
import { isVibeComplete, VIBE_QUESTIONS, vibeBrief, type VibeSeed } from "@/lib/dig/vibe";

const seed: VibeSeed = {
  spotify_id: "sp-umoya",
  title: "Umoya",
  artist: "Amani Sol",
  bpm: 122,
  camelot: "8A",
  genres: ["afro house", "deep afro house", "organic house", "house"],
};

describe("VIBE_QUESTIONS", () => {
  it("asks six button questions, each with emoji options", () => {
    expect(VIBE_QUESTIONS.map((q) => q.id)).toEqual(["room", "slot", "crowd", "energy", "vocals", "era"]);
    for (const q of VIBE_QUESTIONS) {
      expect(q.options.length).toBeGreaterThanOrEqual(3);
      for (const o of q.options) expect(o.emoji).toMatch(/\p{Extended_Pictographic}/u);
    }
  });

  it("knows when every question is answered", () => {
    expect(isVibeComplete({ room: "club", slot: "peak", crowd: "mixed", energy: "build", vocals: "both", era: "mixed" })).toBe(true);
    expect(isVibeComplete({ room: "club", slot: "nope" })).toBe(false);
  });
});

describe("vibeBrief", () => {
  it("turns a seed track and answers into a brief and valid settings", () => {
    const result = vibeBrief(seed, { room: "club", slot: "peak", crowd: "heads", energy: "peak", vocals: "instrumental", era: "fresh" }, { year: 2026 });
    expect(result.name).toBe("Umoya vibes · Peak time");
    expect(result.brief).toBe(
      'Build a pool around "Umoya" by Amani Sol (122 BPM, 8A, afro house, deep afro house, organic house) for a club, peak time. ' +
        "It's a crowd of heads who want deeper, underground cuts. Stay within a few BPM of 122 and in keys that mix with 8A. " +
        "Keep the energy high, 7 to 10 out of 10. Mostly instrumentals, dubs and DJ tools. Favour releases from the last two years."
    );
    expect(result.brief_settings).toEqual({
      wanted: [{ spotify_id: "sp-umoya", title: "Umoya", artist: "Amani Sol", mix: null }],
      vibe: { room: "club", slot: "peak", crowd: "heads", energy: "peak", vocals: "instrumental", era: "fresh" },
      crowdType: "Club",
      energyMin: 7,
      energyMax: 10,
      popularity: 20,
      genres: ["afro house", "deep afro house", "organic house"],
      decadeMin: 2020,
      decadeMax: 2020,
    });
    expect(briefSettingsSchema.safeParse(result.brief_settings).success).toBe(true);
  });

  it("day slots are day parties, throwbacks span the decades, missing answers are left out", () => {
    const result = vibeBrief({ ...seed, bpm: null, genres: [] }, { room: "house", slot: "day", era: "throwback" }, { year: 2026 });
    expect(result.brief_settings).toMatchObject({ crowdType: "Rooftop / day party", decadeMin: 1980, decadeMax: 2010 });
    expect(result.brief_settings).not.toHaveProperty("popularity");
    expect(result.brief).toBe(
      'Build a pool around "Umoya" by Amani Sol (8A) for a house party, a daytime party. Lean on throwbacks and classics, and modern edits of them.'
    );
    expect(briefSettingsSchema.safeParse(result.brief_settings).success).toBe(true);
    expect(vibeBrief(seed, {}).name).toBe("Umoya vibes");
  });
});
