import { describe, expect, it } from "vitest";
import {
  createGigSchema,
  currentGig,
  formatGigDate,
  formatGigTimes,
  localIsoDate,
  splitGigsByDate,
  toGig,
  updateGigSchema,
  type Gig,
} from "@/lib/gigs/model";

const SET_ID = "6f9a3c1e-2b7d-4e8a-9c41-0d5e7f3a1b2c";

describe("createGigSchema", () => {
  it("needs a name and trims it", () => {
    expect(createGigSchema.parse({ name: "  Blue Light Friday " })).toEqual({ name: "Blue Light Friday" });
    expect(createGigSchema.safeParse({}).success).toBe(false);
    expect(createGigSchema.safeParse({ name: "   " }).error?.issues[0].message).toBe("Give the gig a name");
    expect(createGigSchema.safeParse({ name: "x".repeat(201) }).success).toBe(false);
  });

  it("accepts a date, times (stored as HH:MM), notes and a real time zone", () => {
    expect(
      createGigSchema.parse({
        name: "Rooftop",
        gig_date: "2026-12-26",
        start_time: "14:00:00",
        end_time: "20:00",
        peak_time: null,
        timezone: "America/Los_Angeles",
        venue_notes: " Small roof ",
        vibe_notes: "",
        brief: "Day party",
      })
    ).toEqual({
      name: "Rooftop",
      gig_date: "2026-12-26",
      start_time: "14:00",
      end_time: "20:00",
      peak_time: null,
      timezone: "America/Los_Angeles",
      venue_notes: "Small roof",
      vibe_notes: "",
      brief: "Day party",
    });
  });

  it("rejects impossible dates and times, unknown zones and unknown keys", () => {
    expect(createGigSchema.safeParse({ name: "x", gig_date: "2026-02-30" }).success).toBe(false);
    expect(createGigSchema.safeParse({ name: "x", start_time: "24:00" }).success).toBe(false);
    expect(createGigSchema.safeParse({ name: "x", timezone: "Mars/Olympus" }).success).toBe(false);
    expect(createGigSchema.safeParse({ name: "x", client_id: "someone-else" }).success).toBe(false);
    expect(createGigSchema.safeParse({ name: "x", status: "played" }).success).toBe(false);
  });
});

describe("updateGigSchema", () => {
  it("takes any subset of fields plus status and set links", () => {
    expect(updateGigSchema.parse({ status: "prepped" })).toEqual({ status: "prepped" });
    expect(updateGigSchema.parse({ link_set_id: SET_ID, vibe_notes: "warm" })).toEqual({
      link_set_id: SET_ID,
      vibe_notes: "warm",
    });
  });

  it("rejects an empty patch, unknown statuses and non-uuid set ids", () => {
    expect(updateGigSchema.safeParse({}).error?.issues[0].message).toBe("Nothing to update");
    expect(updateGigSchema.safeParse({ status: "draft" }).success).toBe(false);
    expect(updateGigSchema.safeParse({ link_set_id: "1" }).success).toBe(false);
    expect(updateGigSchema.safeParse({ name: "" }).success).toBe(false);
  });
});

describe("toGig", () => {
  it("maps a DB row: HH:MM times, empty strings for null notes, unknown status → digging", () => {
    const gig = toGig({
      id: "g1",
      name: "Blue Light Friday",
      brief: "",
      brief_settings: { popularity: 40 },
      gig_date: "2026-12-11",
      start_time: "22:00:00",
      end_time: "02:00:00",
      peak_time: null,
      timezone: "America/Los_Angeles",
      venue_notes: null,
      vibe_notes: "Garage",
      status: "planned",
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-02T00:00:00Z",
    });
    expect(gig).toMatchObject({
      start_time: "22:00",
      end_time: "02:00",
      peak_time: null,
      venue_notes: "",
      vibe_notes: "Garage",
      status: "planned",
      brief_settings: { popularity: 40 },
      sets: [],
    });
    expect(toGig({ id: "g2", status: "draft", brief_settings: [] })).toMatchObject({ status: "digging", brief_settings: {} });
  });
});

const gig = (id: string, gig_date: string | null, created_at = "2026-12-01T00:00:00Z") =>
  ({ id, gig_date, created_at }) as Gig;

describe("splitGigsByDate", () => {
  it("lists upcoming soonest first with undated last, and past most recent first", () => {
    const { upcoming, past } = splitGigsByDate(
      [
        gig("undated-old", null, "2026-11-01T00:00:00Z"),
        gig("later", "2026-12-26"),
        gig("today", "2026-12-09"),
        gig("undated-new", null, "2026-12-05T00:00:00Z"),
        gig("last-month", "2026-11-14"),
        gig("yesterday", "2026-12-08"),
      ],
      "2026-12-09"
    );
    expect(upcoming.map((g) => g.id)).toEqual(["today", "later", "undated-new", "undated-old"]);
    expect(past.map((g) => g.id)).toEqual(["yesterday", "last-month"]);
  });
});

describe("currentGig", () => {
  it("is the next gig to play, else the last one played, else none", () => {
    expect(currentGig([gig("yesterday", "2026-12-08"), gig("undated", null), gig("later", "2026-12-26")], "2026-12-09")?.id).toBe("later");
    expect(currentGig([gig("last-month", "2026-11-14"), gig("yesterday", "2026-12-08")], "2026-12-09")?.id).toBe("yesterday");
    expect(currentGig([], "2026-12-09")).toBeNull();
  });
});

describe("display helpers", () => {
  it("formats the date as written, with no time-zone shift", () => {
    expect(formatGigDate("2026-12-11", "en-US")).toBe("Fri, Dec 11, 2026");
    expect(formatGigDate(null)).toBeNull();
  });

  it("formats the time span and the peak", () => {
    expect(formatGigTimes({ start_time: "22:00", end_time: "02:00", peak_time: "00:30" })).toBe("22:00–02:00 · peak 00:30");
    expect(formatGigTimes({ start_time: "22:00", end_time: null, peak_time: null })).toBe("from 22:00");
    expect(formatGigTimes({ start_time: null, end_time: "04:00", peak_time: null })).toBe("until 04:00");
    expect(formatGigTimes({ start_time: null, end_time: null, peak_time: "01:00" })).toBe("peak 01:00");
    expect(formatGigTimes({ start_time: null, end_time: null, peak_time: null })).toBeNull();
  });

  it("gives today's local date", () => {
    expect(localIsoDate(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});
