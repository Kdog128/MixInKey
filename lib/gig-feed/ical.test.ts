import { describe, expect, it } from "vitest";
import { escapeText, foldLine, gigFeedToICal } from "@/lib/gig-feed/ical";
import type { FeedGig, GigFeed } from "@/lib/gig-feed/model";

const gig = (overrides: Partial<FeedGig> = {}): FeedGig => ({
  id: "5d0c7a52-3f7e-4b1e-9a43-2a1f6c9e8b10",
  title: "Blue Light Friday",
  date: "2026-12-11",
  start_time: "22:00",
  end_time: "02:00",
  timezone: "America/Los_Angeles",
  starts_at: "2026-12-11T22:00:00-08:00",
  ends_at: "2026-12-12T02:00:00-08:00",
  venue: "The Blue Light",
  flyer_url: "https://example.com/flyer.jpg",
  tracklist_url: null,
  recording_url: null,
  updated_at: "2026-12-09T20:12:34.567Z",
  ...overrides,
});

const feed = (upcoming: FeedGig[], past: FeedGig[] = [], title = "DJ KYN"): GigFeed => ({
  version: 1,
  title,
  ical_url: "https://x.test/feeds/t/gigs.ics",
  generated_at: "2026-12-09T21:30:00.000Z",
  upcoming,
  past,
});

/** Unfolded lines, for reading values back. */
const lines = (ics: string) => ics.replace(/\r\n /g, "").split("\r\n");

describe("gigFeedToICal", () => {
  it("writes a calendar with one event per dated gig, CRLF line endings, times in UTC", () => {
    const ics = gigFeedToICal(feed([gig()]));
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/\n/);
    expect(lines(ics)).toEqual([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//MixInKey//Gigs feed//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "X-WR-CALNAME:DJ KYN — gigs",
      "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
      "X-PUBLISHED-TTL:PT1H",
      "BEGIN:VEVENT",
      "UID:5d0c7a52-3f7e-4b1e-9a43-2a1f6c9e8b10@mixinkey",
      "DTSTAMP:20261209T201234Z",
      "DTSTART:20261212T060000Z",
      "DTEND:20261212T100000Z",
      "SUMMARY:Blue Light Friday",
      "LOCATION:The Blue Light",
      "DESCRIPTION:Flyer: https://example.com/flyer.jpg",
      "URL:https://example.com/flyer.jpg",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ]);
  });

  it("makes untimed gigs all-day events and leaves undated ones out", () => {
    const ics = lines(
      gigFeedToICal(
        feed([gig({ starts_at: null, ends_at: null, start_time: null, end_time: null, date: "2026-12-31" }), gig({ id: "tba", date: null, starts_at: null, ends_at: null })])
      )
    );
    expect(ics).toContain("DTSTART;VALUE=DATE:20261231");
    expect(ics).toContain("DTEND;VALUE=DATE:20270101");
    expect(ics.filter((l) => l === "BEGIN:VEVENT")).toHaveLength(1);
    expect(ics.some((l) => l.startsWith("UID:tba"))).toBe(false);
  });

  it("links past gigs to their tracklist and recording", () => {
    const past = gig({
      flyer_url: null,
      tracklist_url: "https://mixinkey.test/tracklist/tok",
      recording_url: "https://www.mixcloud.com/djkyn/set/",
    });
    const ics = lines(gigFeedToICal(feed([], [past])));
    expect(ics).toContain("URL:https://mixinkey.test/tracklist/tok");
    expect(ics).toContain("DESCRIPTION:Tracklist: https://mixinkey.test/tracklist/tok\\nRecording: https://www.mixcloud.com/djkyn/set/");
  });

  it("keeps a floating time when the zone is unknown, and an open end when there's no end time", () => {
    const ics = lines(gigFeedToICal(feed([gig({ timezone: null, starts_at: "2026-12-11T22:00:00", ends_at: null, end_time: null })])));
    expect(ics).toContain("DTSTART:20261211T220000");
    expect(ics.some((l) => l.startsWith("DTEND"))).toBe(false);
  });

  it("escapes text and names an untitled calendar plainly", () => {
    const ics = lines(gigFeedToICal(feed([gig({ title: "Kyn; b2b Ama, all night\\long", venue: "Bar\nUpstairs" })], [], "")));
    expect(ics).toContain("X-WR-CALNAME:Gigs");
    expect(ics).toContain("SUMMARY:Kyn\\; b2b Ama\\, all night\\\\long");
    expect(ics).toContain("LOCATION:Bar\\nUpstairs");
  });
});

describe("escapeText and foldLine", () => {
  it("escapes backslash first, then ; , and newlines", () => {
    expect(escapeText("a\\;b,c\r\nd")).toBe("a\\\\\\;b\\,c\\nd");
  });

  it("folds at 75 octets without splitting a UTF-8 character", () => {
    const line = `SUMMARY:${"é".repeat(60)}`;
    const folded = foldLine(line).split("\r\n");
    expect(folded.length).toBeGreaterThan(1);
    for (const [i, part] of folded.entries()) {
      expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
      if (i > 0) expect(part.startsWith(" ")).toBe(true);
    }
    expect(folded.map((part, i) => (i ? part.slice(1) : part)).join("")).toBe(line);
    expect(foldLine("SHORT:line")).toBe("SHORT:line");
  });
});
