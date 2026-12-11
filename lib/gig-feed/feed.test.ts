import { describe, expect, it } from "vitest";
import { addDays, buildGigFeed, tracklistEditable, zonedIso, type FeedSource } from "@/lib/gig-feed/feed";

const LA = "America/Los_Angeles";
// 2026-12-09 13:30 in San Francisco.
const NOW = new Date("2026-12-09T21:30:00.000Z");

let n = 0;
function source(gig: Partial<FeedSource["gig"]> = {}, publication: Partial<FeedSource["publication"]> = {}, sharedTracklistUrl: string | null = null): FeedSource {
  n += 1;
  return {
    gig: {
      id: `gig-${n}`,
      name: `Gig ${n}`,
      gig_date: "2026-12-11",
      start_time: "22:00",
      end_time: "02:00",
      timezone: LA,
      mix_url: null,
      updated_at: "2026-12-01T00:00:00.000Z",
      ...gig,
    },
    publication: {
      venue: "The Blue Light",
      show_times: true,
      flyer_url: null,
      tracklist_url: null,
      updated_at: "2026-12-02T00:00:00.000Z",
      ...publication,
    },
    sharedTracklistUrl,
  };
}

const feed = (sources: FeedSource[], now = NOW) => buildGigFeed(sources, { title: "DJ KYN", icalUrl: "https://x.test/feeds/t/gigs.ics", now });

describe("zonedIso", () => {
  it.each([
    ["2026-12-11", "22:00", LA, "2026-12-11T22:00:00-08:00"],
    ["2026-07-04", "22:00", LA, "2026-07-04T22:00:00-07:00"],
    // The night the clocks go back: 01:30 happens twice; the first (still PDT) is used.
    ["2026-11-01", "01:30", LA, "2026-11-01T01:30:00-07:00"],
    ["2026-03-08", "03:30", LA, "2026-03-08T03:30:00-07:00"],
    ["2026-12-11", "23:00", "Europe/London", "2026-12-11T23:00:00+00:00"],
    ["2026-12-11", "23:00", "Asia/Kolkata", "2026-12-11T23:00:00+05:30"],
    ["2026-12-11", "23:00", null, "2026-12-11T23:00:00"],
  ])("%s %s in %s is %s", (date, time, zone, expected) => {
    expect(zonedIso(date, time, zone)).toBe(expected);
  });

  it("is the instant the venue's clock shows that time", () => {
    expect(new Date(zonedIso("2026-12-11", "22:00", LA)).toISOString()).toBe("2026-12-12T06:00:00.000Z");
  });

  it("adds days across month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });
});

describe("buildGigFeed", () => {
  it("ends a set that runs past midnight the next morning", () => {
    const [gig] = feed([source()]).upcoming;
    expect(gig).toMatchObject({
      date: "2026-12-11",
      start_time: "22:00",
      end_time: "02:00",
      starts_at: "2026-12-11T22:00:00-08:00",
      ends_at: "2026-12-12T02:00:00-08:00",
      venue: "The Blue Light",
    });
  });

  it("splits upcoming (soonest first, undated last) from past (most recent first)", () => {
    const result = feed([
      source({ name: "Later", gig_date: "2026-12-26" }),
      source({ name: "TBA", gig_date: null }),
      source({ name: "Friday", gig_date: "2026-12-11" }),
      source({ name: "Last week", gig_date: "2026-12-03" }),
      source({ name: "Last month", gig_date: "2026-11-14" }),
    ]);
    expect(result.upcoming.map((g) => g.title)).toEqual(["Friday", "Later", "TBA"]);
    expect(result.past.map((g) => g.title)).toEqual(["Last week", "Last month"]);
    expect(result).toMatchObject({ version: 1, title: "DJ KYN", ical_url: "https://x.test/feeds/t/gigs.ics", generated_at: NOW.toISOString() });
  });

  it("orders gigs in different zones by when they really start, upcoming and past", () => {
    const ny = source({ name: "New York 20:00", gig_date: "2026-12-11", start_time: "20:00", end_time: "23:00", timezone: "America/New_York" });
    const la = source({ name: "Los Angeles 18:00", gig_date: "2026-12-11", start_time: "18:00", end_time: "21:00", timezone: LA });
    // 20:00 in New York is 17:00 in Los Angeles: an hour before the LA set.
    expect(feed([la, ny]).upcoming.map((g) => g.title)).toEqual(["New York 20:00", "Los Angeles 18:00"]);
    const later = new Date("2026-12-12T12:00:00.000Z");
    expect(feed([ny, la], later).past.map((g) => g.title)).toEqual(["Los Angeles 18:00", "New York 20:00"]);
    // Hidden times still order correctly; undated gigs stay last.
    const hidden = source({ name: "Hidden LA", gig_date: "2026-12-11", start_time: "18:00", end_time: "21:00", timezone: LA }, { show_times: false });
    const undated = source({ name: "Undated", gig_date: null, start_time: null, end_time: null });
    expect(feed([undated, hidden, ny]).upcoming.map((g) => g.title)).toEqual(["New York 20:00", "Hidden LA", "Undated"]);
  });

  it("keeps last night's set upcoming until it ends, in the venue's zone", () => {
    const lastNight = source({ gig_date: "2026-12-08", start_time: "22:00", end_time: "02:00" });
    expect(feed([lastNight], new Date("2026-12-09T09:59:00Z")).upcoming).toHaveLength(1); // 01:59 in SF
    expect(feed([lastNight], new Date("2026-12-09T10:00:00Z")).past).toHaveLength(1); // 02:00 in SF
  });

  it("without an end time, a gig is past once its day is over where it happens", () => {
    const today = source({ gig_date: "2026-12-09", start_time: "20:00", end_time: null });
    expect(feed([today]).upcoming).toHaveLength(1);
    // 00:30 on the 10th in SF (08:30 UTC).
    expect(feed([today], new Date("2026-12-10T08:30:00Z")).past).toHaveLength(1);
  });

  it("hides times when the publication says so, and shows nothing it wasn't given", () => {
    const [gig] = feed([source({}, { show_times: false, venue: null })]).upcoming;
    expect(gig).toMatchObject({ start_time: null, end_time: null, starts_at: null, ends_at: null, venue: null, date: "2026-12-11" });
    expect(Object.keys(gig).sort()).toEqual(
      [
        "date", "end_time", "ends_at", "flyer_url", "id", "recording_url", "start_time", "starts_at", "timezone", "title",
        "tracklist_url", "updated_at", "venue",
      ].sort()
    );
  });

  it("attaches tracklist and recording links only after the show, preferring the shared MixInKey tracklist", () => {
    const pasted = "https://www.1001tracklists.com/tracklist/abc";
    const shared = "https://mixinkey.test/tracklist/tok";
    const mix = "https://www.mixcloud.com/djkyn/set/";
    const result = feed([
      source({ name: "Past, pasted", gig_date: "2026-12-03", mix_url: mix }, { tracklist_url: pasted }),
      source({ name: "Past, shared", gig_date: "2026-12-02" }, { tracklist_url: pasted }, shared),
      source({ name: "Upcoming", gig_date: "2026-12-11", mix_url: mix }, { tracklist_url: pasted }, shared),
    ]);
    expect(result.past.map((g) => [g.title, g.tracklist_url, g.recording_url])).toEqual([
      ["Past, pasted", pasted, mix],
      ["Past, shared", shared, null],
    ]);
    expect(result.upcoming[0]).toMatchObject({ tracklist_url: null, recording_url: null });
  });

  it("dates a change by whichever of the gig or its publication changed last", () => {
    const [gig] = feed([source({ updated_at: "2026-12-05T00:00:00.000Z" }, { updated_at: "2026-12-04T00:00:00.000Z" })]).upcoming;
    expect(gig.updated_at).toBe("2026-12-05T00:00:00.000Z");
  });

  it("keeps floating times for a gig without a time zone", () => {
    const [gig] = feed([source({ timezone: null })]).upcoming;
    expect(gig).toMatchObject({ starts_at: "2026-12-11T22:00:00", ends_at: "2026-12-12T02:00:00" });
  });
});

describe("tracklistEditable", () => {
  it("opens the tracklist link as soon as the show is over in its own zone, even the same day", () => {
    // Ended at 13:00 in San Francisco; it's 13:30 there, still the same date.
    const gig = { gig_date: "2026-12-09", start_time: "11:00", end_time: "13:00", timezone: LA, status: "prepped" };
    expect(tracklistEditable(gig, NOW)).toBe(true);
    expect(tracklistEditable({ ...gig, end_time: "15:00" }, NOW)).toBe(false);
    expect(tracklistEditable({ ...gig, end_time: "15:00", status: "played" }, NOW)).toBe(true);
    expect(tracklistEditable({ ...gig, gig_date: null, start_time: null, end_time: null }, NOW)).toBe(false);
  });
});
