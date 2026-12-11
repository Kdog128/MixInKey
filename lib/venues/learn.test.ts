import { describe, expect, it } from "vitest";
import { briefFromVenue, briefWithVenue, orderForVenue, hasVenueOpening, venueBriefSentences } from "@/lib/venues/brief";
import { learnVenueProfile, type GigLog } from "@/lib/venues/learn";
import { effectiveProfile, toVenue, updateVenueSchema } from "@/lib/venues/model";

const LA = "America/Los_Angeles";
/** `HH:MM` on the night of 2026-12-04 in San Francisco (after midnight = the 5th), as ISO. */
const sf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  const day = h < 12 ? 5 : 4;
  return new Date(Date.UTC(2026, 11, day, h + 8, m)).toISOString();
};
const play = (at: string, title: string, bpm: number, genres: string[] = ["house"]) => ({
  at: sf(at),
  title,
  artist: `${title} Artist`,
  spotify_id: `sp-${title}`,
  bpm,
  camelot: "8A",
  genres,
});

function gig(overrides: Partial<GigLog> = {}): GigLog {
  return {
    gig: { id: "g1", timezone: LA, peak_time: "00:30" },
    plays: [
      play("22:00", "Warm", 120, ["deep house"]),
      play("22:30", "Roll", 122),
      play("23:45", "Lift", 125, ["UK garage"]),
      play("00:15", "Peak", 127, ["UK garage"]),
      play("00:40", "Top", 128, ["UK garage", "house"]),
      play("01:30", "Down", 124),
    ],
    crowd: [
      { at: sf("23:50"), reaction: "hands" },
      { at: sf("00:20"), reaction: "fire" },
      { at: sf("00:21"), reaction: "fire" },
      { at: sf("00:45"), reaction: "fire" },
      { at: sf("01:35"), reaction: "ice" },
      { at: sf("01:36"), reaction: "ice" },
    ],
    reviews: [{ title: "Warm", artist: "Warm Artist", reaction: "down" }],
    ...overrides,
  };
}

describe("learnVenueProfile", () => {
  it("finds the peak hour from crowd taps, its tempo, what landed and what got iced", () => {
    const learned = learnVenueProfile([gig()]);
    expect(learned).toMatchObject({ gigs: 1, peak_time: "00:15", peak_bpm: { min: 125, max: 128 } });
    expect(learned.best_tracks.map((t) => [t.title, t.score])).toEqual([["Peak", 4], ["Top", 2], ["Lift", 1.5]]);
    expect(learned.iced.map((t) => [t.title, t.score])).toEqual([["Down", -4], ["Warm", -2]]);
    expect(learned.genres.map((g) => g.name)).toEqual(["UK garage", "house"]);
  });

  it("weighs a batch of taps (Phase 5 logs one event per guest batch) like that many single taps", () => {
    const batched = gig({
      crowd: [
        { at: sf("23:50"), reaction: "hands" },
        { at: sf("00:20"), reaction: "fire", count: 2 },
        { at: sf("00:45"), reaction: "fire" },
        { at: sf("01:35"), reaction: "ice", count: 2 },
      ],
    });
    expect(learnVenueProfile([batched])).toEqual(learnVenueProfile([gig()]));
  });

  it("falls back to the planned peak time when nobody tapped", () => {
    const learned = learnVenueProfile([gig({ crowd: [] })]);
    expect(learned).toMatchObject({ peak_time: "00:28", peak_bpm: { min: 127, max: 128 } });
  });

  it("takes medians across gigs, through midnight", () => {
    const late = gig({
      gig: { id: "g2", timezone: LA, peak_time: null },
      plays: [play("01:00", "Late", 130), play("01:20", "Later", 132)],
      crowd: [{ at: sf("01:05"), reaction: "fire" }],
      reviews: [],
    });
    const early = gig({
      gig: { id: "g3", timezone: LA, peak_time: null },
      plays: [play("23:00", "Early", 122)],
      crowd: [{ at: sf("23:05"), reaction: "fire" }],
      reviews: [],
    });
    const learned = learnVenueProfile([gig(), late, early]);
    expect(learned.gigs).toBe(3);
    expect(learned.peak_time).toBe("00:15");
    expect(learned.peak_bpm).toEqual({ min: 125, max: 128 });
  });

  it("counts a track across gigs, and ignores gigs with nothing logged", () => {
    const again = gig({ gig: { id: "g2", timezone: LA, peak_time: null }, plays: [play("00:10", "Peak", 127)], crowd: [{ at: sf("00:11"), reaction: "fire" }], reviews: [{ title: "Peak", artist: "Peak Artist", reaction: "fire" }] });
    const empty = gig({ gig: { id: "g3", timezone: LA, peak_time: null }, plays: [], crowd: [], reviews: [] });
    const learned = learnVenueProfile([gig(), again, empty]);
    expect(learned.gigs).toBe(2);
    expect(learned.best_tracks[0]).toMatchObject({ title: "Peak", score: 9, spotify_id: "sp-Peak", bpm: 127 });
  });

  it("finds a daytime peak around noon, and takes the median round the clock across gigs", () => {
    // An afternoon set in San Francisco: the crowd peaks either side of noon.
    const at = (hhmm: string) => {
      const [h, m] = hhmm.split(":").map(Number);
      return new Date(Date.UTC(2026, 11, 6, h + 8, m)).toISOString();
    };
    const day = (id: string, a: string, b: string): GigLog => ({
      gig: { id, timezone: LA, peak_time: null },
      plays: [
        { at: at("10:00"), title: "Warm", artist: "A", spotify_id: null, bpm: 118, camelot: null, genres: [] },
        { at: at(a), title: "Lift", artist: "A", spotify_id: null, bpm: 122, camelot: null, genres: [] },
        { at: at(b), title: "Peak", artist: "A", spotify_id: null, bpm: 124, camelot: null, genres: [] },
      ],
      crowd: [
        { at: at(a), reaction: "fire" },
        { at: at(b), reaction: "fire" },
      ],
      reviews: [],
    });
    expect(learnVenueProfile([day("d1", "11:55", "12:05")]).peak_time).toBe("12:00");
    expect(learnVenueProfile([day("d1", "11:40", "11:50"), day("d2", "12:10", "12:20")]).peak_time).toBe("12:00");
  });

  it("fills in a track first seen in a review from a later play of it", () => {
    // The newest gig only reviewed "Peak"; an older gig has its play, with id, BPM and key.
    const reviewedOnly = gig({ gig: { id: "g2", timezone: LA, peak_time: null }, plays: [], crowd: [], reviews: [{ title: "Peak", artist: "Peak Artist", reaction: "fire" }] });
    const learned = learnVenueProfile([reviewedOnly, gig()]);
    expect(learned.best_tracks.find((t) => t.title === "Peak")).toMatchObject({ spotify_id: "sp-Peak", bpm: 127, camelot: "8A" });
  });

  it("is empty before any reviewed gig", () => {
    expect(learnVenueProfile([])).toEqual({ gigs: 0, peak_time: null, peak_bpm: null, genres: [], best_tracks: [], iced: [] });
  });
});

const venue = toVenue({
  id: "v1",
  name: "The Blue Light",
  city: "San Francisco",
  room_size: 150,
  typical_crowd: "Friday regulars, here for UKG and house.",
  usual_start: "22:00:00",
  usual_end: "02:00:00",
  residency: true,
  profile: { works: "Vocal garage after midnight", avoid: "Hard techno" },
});

describe("updateVenueSchema", () => {
  it("takes a peak BPM override as a pair or not at all, since one end alone would be ignored", () => {
    const profile = (p: Record<string, unknown>) => updateVenueSchema.safeParse({ profile: p });
    expect(profile({ peak_bpm_min: 125 }).success).toBe(false);
    expect(profile({ peak_bpm_min: null, peak_bpm_max: 128 }).success).toBe(false);
    expect(profile({ peak_bpm_min: 125, peak_bpm_max: 128 }).success).toBe(true);
    expect(profile({ peak_bpm_min: null, peak_bpm_max: null, works: "Vocal garage" }).success).toBe(true);
    expect(profile({ peak_bpm_min: 130, peak_bpm_max: 120 }).success).toBe(false);
  });
});

describe("effectiveProfile", () => {
  it("lets the DJ's read of the room win, field by field", () => {
    const learned = learnVenueProfile([gig()]);
    expect(effectiveProfile({}, learned)).toMatchObject({ peak_bpm: { min: 125, max: 128 }, genres: ["UK garage", "house"] });
    expect(effectiveProfile({ peak_bpm_min: 126, peak_bpm_max: 130, genres: ["2-step"] }, learned)).toMatchObject({
      peak_bpm: { min: 126, max: 130 },
      genres: ["2-step"],
      peak_time: "00:15",
    });
    // A half-set range doesn't override.
    expect(effectiveProfile({ peak_bpm_min: 126, peak_bpm_max: null }, learned).peak_bpm).toEqual({ min: 125, max: 128 });
  });
});

describe("briefFromVenue", () => {
  it("opens the brief with the room, crowd, hours, peak, what works and what got iced", () => {
    const profile = effectiveProfile(venue.profile, learnVenueProfile([gig()]));
    expect(briefFromVenue(venue, profile)).toBe(
      "The Blue Light, San Francisco, a room of about 150 (residency). Crowd: Friday regulars, here for UKG and house. " +
        "Usual set: 22:00–02:00. Peaks around 00:15 at 125–128 BPM. Works here: UK garage and house. Vocal garage after midnight. " +
        "Crowd favourites: Peak Artist – Peak, Top Artist – Top and Lift Artist – Lift. Avoid: Hard techno. " +
        "Iced here before: Down Artist – Down and Warm Artist – Warm."
    );
  });

  it("says only what's known", () => {
    const bare = toVenue({ id: "v2", name: "Question Mark Tavern", residency: true });
    expect(briefFromVenue(bare, effectiveProfile(bare.profile, learnVenueProfile([])))).toBe("Question Mark Tavern (residency).");
  });
});

describe("briefWithVenue", () => {
  const opening = ["The Blue Light, San Francisco.", "Crowd: Friday regulars.", "Works here: UK garage."];

  it("puts the venue's opening in front of the DJ's brief", () => {
    expect(briefWithVenue("", opening)).toBe(opening.join(" "));
    expect(briefWithVenue("  Rooftop vibes  ", opening)).toBe(`${opening.join(" ")}\n\nRooftop vibes`);
  });

  it("stays within the brief's 4,000 characters, cutting the opening at a sentence, never the DJ's text", () => {
    const long = ["The Blue Light, San Francisco.", `Crowd: ${"regulars who love garage, ".repeat(70)}end.`, `Avoid: ${"hard techno, ".repeat(70)}end.`];
    expect(long.join(" ").length).toBeGreaterThan(2000);
    const own = "x".repeat(2500);
    const out = briefWithVenue(own, long)!;
    expect(out.length).toBeLessThanOrEqual(4000);
    expect(out.endsWith(`\n\n${own}`)).toBe(true);
    expect(out.startsWith("The Blue Light, San Francisco.")).toBe(true);
    expect(out.split("\n\n")[0].endsWith(".")).toBe(true);
    expect(hasVenueOpening(out, long)).toBe(true);
    expect(briefWithVenue("y".repeat(3990), long)).toBeNull();
  });

  it("tells venues apart by their whole room sentence, abbreviations and all", () => {
    const stLouis = toVenue({ id: "v3", name: "St. Louis Hall", city: "St. Louis" });
    const stPaul = toVenue({ id: "v4", name: "St. Paul Club", city: "St. Paul" });
    const empty = effectiveProfile({}, learnVenueProfile([]));
    const added = briefWithVenue("", venueBriefSentences(stLouis, empty))!;
    expect(hasVenueOpening(added, venueBriefSentences(stLouis, empty))).toBe(true);
    expect(hasVenueOpening(added, venueBriefSentences(stPaul, empty))).toBe(false);
    // Text the DJ wrote above it later doesn't make the card offer the venue again.
    expect(hasVenueOpening(`Bring the vinyl.\n\n${added}`, venueBriefSentences(stLouis, empty))).toBe(true);
  });
});

describe("orderForVenue", () => {
  it("drops tracks iced here and puts the room's peak tempo first, otherwise keeping the engine's order", () => {
    const profile = effectiveProfile({}, learnVenueProfile([gig()]));
    const picks = [
      { name: "Slow One", artist: "A", bpm: 118 },
      { name: "Down (Extended Mix)", artist: "Down Artist", bpm: 126 },
      { name: "Fits", artist: "B", bpm: 126 },
      { name: "Unknown", artist: "C", bpm: null },
      { name: "Also Fits", artist: "D", bpm: 129 },
    ];
    expect(orderForVenue(picks, profile).map((p) => p.name)).toEqual(["Fits", "Also Fits", "Slow One", "Unknown"]);
  });
});
