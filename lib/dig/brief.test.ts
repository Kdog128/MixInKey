import { describe, expect, it } from "vitest";
import {
  autoTitle,
  canResearch,
  briefSettingsSchema,
  cancelsBriefSubmit,
  EXAMPLE_BRIEFS,
  GENRE_CHIPS,
  popularityLabel,
  readBriefSettings,
  settingsSummary,
} from "@/lib/dig/brief";

describe("briefSettingsSchema", () => {
  it("accepts Krate's settings plus popularity, wanted tracks and vibe answers", () => {
    const settings = {
      theme: "Halloween",
      ageMin: 18,
      ageMax: 35,
      crowdType: "House party",
      decadeMin: 1990,
      decadeMax: 2020,
      genres: ["House", "UK Garage"],
      energyMin: 4,
      energyMax: 9,
      popularity: 30,
      wanted: [{ title: "Thriller", artist: "Michael Jackson", mix: "House Edit" }],
      vibe: { room: "club" },
    };
    expect(briefSettingsSchema.parse(settings)).toEqual(settings);
    expect(briefSettingsSchema.parse({})).toEqual({});
  });

  it("rejects bad ranges, unknown keys and out-of-range values", () => {
    expect(briefSettingsSchema.safeParse({ ageMin: 40, ageMax: 20 }).success).toBe(false);
    expect(briefSettingsSchema.safeParse({ energyMin: 9, energyMax: 2 }).success).toBe(false);
    expect(briefSettingsSchema.safeParse({ decadeMin: 1995 }).success).toBe(false);
    expect(briefSettingsSchema.safeParse({ popularity: 101 }).success).toBe(false);
    expect(briefSettingsSchema.safeParse({ colour: "red" }).success).toBe(false);
  });

  it("readBriefSettings keeps the valid keys of a stored value", () => {
    expect(readBriefSettings({ genres: ["Afro house"], popularity: 55, legacy: true, energyMin: 99 })).toEqual({
      genres: ["Afro house"],
      popularity: 55,
    });
    expect(readBriefSettings(null)).toEqual({});
  });

  it("has a UK Garage chip and the three example briefs", () => {
    expect(GENRE_CHIPS).toContain("UK Garage");
    expect(EXAMPLE_BRIEFS.map((e) => e.label)).toEqual(["Halloween", "Fourth of July", "Rooftop day party"]);
    for (const example of EXAMPLE_BRIEFS) expect(briefSettingsSchema.safeParse(example.settings).success).toBe(true);
  });
});

describe("autoTitle", () => {
  it("follows Krate: first sentence, no 'I'm DJing a', no trailing 'for …'", () => {
    expect(autoTitle(EXAMPLE_BRIEFS[0].brief)).toBe("Halloween house party this Saturday");
  });

  it("cuts long first sentences at a word boundary (Krate cut mid-word)", () => {
    const title = autoTitle("Warehouse after-hours, 300 people, deep tech and minimal, peak at 3am.");
    expect(title).toBe("Warehouse after-hours, 300 people, deep tech and minimal");
    expect(title.length).toBeLessThanOrEqual(60);
  });

  it("falls back to the theme, then to the brief's start", () => {
    expect(autoTitle("Hi.", "Pride")).toBe("Pride gig");
    expect(autoTitle("Hi.", "No theme")).toBe("Hi");
    expect(autoTitle("")).toBe("New gig");
  });
});

describe("settingsSummary", () => {
  it("matches Krate's summary and adds popularity and wanted tracks", () => {
    expect(
      settingsSummary({ theme: "Halloween", crowdType: "House party", ageMin: 18, ageMax: 35, genres: ["a", "b", "c"], energyMin: 4, energyMax: 9 })
    ).toBe("Halloween · House party · 18–35 · 3 genres · E4–9");
    expect(settingsSummary({ decadeMin: 1970, decadeMax: 2020, ageMax: 60, popularity: 10, wanted: [{ title: "t", artist: "a" }] })).toBe(
      "18–60+ · 70s–20s · Deep underground · 1 wanted"
    );
    expect(settingsSummary({})).toBe("none set");
  });

  it("labels popularity", () => {
    expect([0, 30, 50, 70, 100].map(popularityLabel)).toEqual([
      "Deep underground",
      "Leaning underground",
      "Balanced",
      "Leaning mainstream",
      "Mainstream",
    ]);
  });
});

describe("canResearch", () => {
  it("needs a brief of a few words, or tracks the gig already wants (as startResearch does)", () => {
    expect(canResearch("Deep house rooftop", {})).toBe(true);
    expect(canResearch("  ok  ", {})).toBe(false);
    expect(canResearch("", { wanted: [{ title: "Umoya", artist: "Amani Sol" }] })).toBe(true);
    expect(canResearch("", { wanted: [] })).toBe(false);
  });
});

describe("cancelsBriefSubmit", () => {
  it("cancels Enter in the brief's track search, so it never submits the brief and starts paid research", () => {
    expect(cancelsBriefSubmit({ key: "Enter", inTextField: true })).toBe(true);
    expect(cancelsBriefSubmit({ key: "Enter", isComposing: false, inTextField: true })).toBe(true);
  });

  it("leaves Enter on a result or the Clear button alone, so it still activates that button", () => {
    expect(cancelsBriefSubmit({ key: "Enter", inTextField: false })).toBe(false);
  });

  it("leaves other keys and an input method's composing Enter alone", () => {
    for (const key of ["ArrowDown", "ArrowUp", "Escape", "a", " ", "Tab"]) expect(cancelsBriefSubmit({ key, inTextField: true })).toBe(false);
    expect(cancelsBriefSubmit({ key: "Enter", isComposing: true, inTextField: true })).toBe(false);
  });
});
