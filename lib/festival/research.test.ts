import { describe, expect, it } from "vitest";
import { checkFestivalUrl, FESTIVAL_PROMPT_MARKER, festivalSearch, readFestivalAnswer } from "@/lib/festival/research";

describe("checkFestivalUrl", () => {
  it("accepts public http(s) pages and keys them without www, trailing slash, tracking or fragment", () => {
    expect(checkFestivalUrl("https://www.GoldenHourFest.com/lineup/?utm_source=ig&day=sat#fri")).toEqual({
      ok: true,
      url: "https://www.goldenhourfest.com/lineup/?utm_source=ig&day=sat",
      key: "goldenhourfest.com/lineup?day=sat",
    });
    expect(checkFestivalUrl("ra.co/events/1234567")).toMatchObject({ ok: true, url: "https://ra.co/events/1234567", key: "ra.co/events/1234567" });
    expect(checkFestivalUrl("http://example.org")).toMatchObject({ ok: true, key: "example.org" });
  });

  it.each([
    ["", /full address/],
    ["not a url at all", /full address/],
    ["festival", /isn't a public web page/],
    ["ftp://festival.com/lineup", /full address/],
    ["javascript:alert(1)", /full address/],
    ["https://user:pass@festival.com/", /usernames and passwords/],
    ["http://127.0.0.1:3000/lineup", /isn't a public web page/],
    ["http://localhost/lineup", /isn't a public web page/],
    ["https://router.local/", /isn't a public web page/],
    ["https://[::1]/", /isn't a public web page/],
    ["https://www.facebook.com/events/123", /log in/],
    ["https://m.instagram.com/festival", /log in/],
    ["https://x.com/festival/status/1", /log in/],
    [`https://festival.com/${"a".repeat(600)}`, /full address/],
  ])("refuses %s", (url, error) => {
    const check = checkFestivalUrl(url);
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.error).toMatch(error);
  });
});

describe("festivalSearch", () => {
  it("asks for the published lineup of the page, public pages only, as structured JSON", () => {
    const search = festivalSearch("https://goldenhourfest.com/lineup");
    expect(search.user.split("\n")[0]).toBe(FESTIVAL_PROMPT_MARKER);
    expect(search.user).toContain("Page: https://goldenhourfest.com/lineup");
    expect(search.system).toMatch(/Never log in/);
    expect(search.schemaName).toBe("festival_lineup");
    expect(search.schema.required).toEqual(["festival", "acts", "notes"]);
  });
});

describe("readFestivalAnswer", () => {
  it("cleans acts like a pasted lineup, keeps day and stage, dedupes and keeps cited pages", () => {
    const page = readFestivalAnswer(
      {
        festival: { name: "Golden Hour Weekender", dates: "11–13 July 2026", location: "Oakland, CA" },
        acts: [
          { name: "Amani Sol b2b Zuri Nkosana", day: "Friday", stage: "Main Stage" },
          { name: "Kayla Strand (live)", day: "Saturday", stage: null },
          { name: "KAYLA STRAND", day: "Sunday", stage: null },
          { name: "", day: null, stage: null },
          { name: 42 },
          "nonsense",
        ],
        notes: "From the festival's lineup page.",
      },
      ["https://goldenhourfest.com/lineup", "javascript:void(0)"]
    );
    expect(page).toEqual({
      name: "Golden Hour Weekender",
      dates: "11–13 July 2026",
      location: "Oakland, CA",
      acts: [
        { name: "Amani Sol b2b Zuri Nkosana", artists: ["Amani Sol", "Zuri Nkosana"], day: "Friday", stage: "Main Stage" },
        { name: "Kayla Strand", artists: ["Kayla Strand"], day: "Saturday", stage: null },
      ],
      truncated: 0,
      notes: "From the festival's lineup page.",
      sources: ["https://goldenhourfest.com/lineup"],
    });
  });

  it("answers an empty lineup for anything else", () => {
    expect(readFestivalAnswer(null)).toMatchObject({ name: null, acts: [], notes: null });
    expect(readFestivalAnswer({ acts: "x" }).acts).toEqual([]);
  });
});
