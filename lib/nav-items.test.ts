import { describe, expect, it } from "vitest";
import { CYCLE_STAGES, cycleStageFor, cycleStepStates, GIG_STATUSES, gigHref, gigStageHref } from "@/lib/cycle";
import { getActiveNavHref, mobileNavLayout, NAV_GROUPS, NAV_ITEMS } from "@/lib/nav-items";

const GIG = "6f9a3c1e-2b7d-4e8a-9c41-0d5e7f3a1b2c";

describe("cycle", () => {
  it("has the five stages in order, one per gig status, with Play shown as Perform", () => {
    expect(CYCLE_STAGES.map((s) => s.label)).toEqual(["Dig", "Plan", "Prep", "Perform", "Review"]);
    expect(CYCLE_STAGES.map((s) => s.status)).toEqual([...GIG_STATUSES]);
    expect(cycleStageFor("played").label).toBe("Perform");
  });

  it("marks earlier stages done, the gig's stage current and later ones upcoming", () => {
    expect(cycleStepStates("digging")).toEqual(["current", "upcoming", "upcoming", "upcoming", "upcoming"]);
    expect(cycleStepStates("planned")).toEqual(["done", "current", "upcoming", "upcoming", "upcoming"]);
    expect(cycleStepStates("reviewed")).toEqual(["done", "done", "done", "done", "current"]);
  });

  it("gives each built stage a tab on the gig's page, Dig being the page itself", () => {
    expect(CYCLE_STAGES.map((s) => gigStageHref(GIG, s))).toEqual([
      `/gigs/${GIG}`,
      `/gigs/${GIG}/plan`,
      `/gigs/${GIG}/prep`,
      `/gigs/${GIG}/perform`,
      null,
    ]);
  });

  it("opens a gig on its stage's tab, or the last built one before it", () => {
    expect(gigHref({ id: GIG, status: "digging" })).toBe(`/gigs/${GIG}`);
    expect(gigHref({ id: GIG, status: "prepped" })).toBe(`/gigs/${GIG}/prep`);
    expect(gigHref({ id: GIG, status: "reviewed" })).toBe(`/gigs/${GIG}/perform`);
  });
});

describe("nav items", () => {
  it("groups Core, Gigs, Create and You, in that order", () => {
    expect(NAV_GROUPS.map((g) => [g.label, g.items.map((i) => [i.label, i.href])])).toEqual([
      [
        "Core",
        [
          ["Compatibility", "/"],
          ["Set Planner", "/setlist"],
          ["Recommendations", "/recommendations"],
          ["Favorites", "/favorites"],
          ["History", "/history"],
        ],
      ],
      ["Gigs", [["Gigs", "/gigs"]]],
      [
        "Create",
        [
          ["Studio", "/studio"],
          ["Mashups", "/mashups"],
        ],
      ],
      [
        "You",
        [
          ["Taste profile", "/taste"],
          ["Venues", "/gigs/venues"],
        ],
      ],
    ]);
    expect(NAV_ITEMS).toEqual(NAV_GROUPS.flatMap((g) => g.items));
  });

  it("loads only the Studio as a full page, for its cross-origin isolation headers", () => {
    expect(NAV_ITEMS.filter((i) => i.fullPageLoad).map((i) => i.href)).toEqual(["/studio"]);
  });

  it.each([
    ["/", "/"],
    ["/?a=1&b=2", "/"],
    ["/setlist", "/setlist"],
    ["/gigs", "/gigs"],
    [`/gigs/${GIG}`, "/gigs"],
    [`/gigs/${GIG}/prep`, "/gigs"],
    ["/gigs/new", "/gigs"],
    ["/gigsx", null],
    ["/dig", "/gigs"],
    ["/prep", "/gigs"],
    ["/perform?set=local", "/gigs"],
    ["/perform/crowd", "/gigs"],
    ["/gigs/venues", "/gigs/venues"],
    [`/gigs/venues/${GIG}`, "/gigs/venues"],
    ["/studio?task=x", "/studio"],
    ["/mashups", "/mashups"],
    ["/favorites/", "/favorites"],
    ["/history", "/history"],
    ["/taste", "/taste"],
    ["/nowhere", null],
  ])("highlights %s as %s", (path, href) => {
    expect(getActiveNavHref(path)).toBe(href);
  });
});

describe("mobileNavLayout", () => {
  it("puts Core and Gigs in the bar and the other groups in the More sheet", () => {
    const { bar, sheet } = mobileNavLayout();
    expect(bar.map((i) => i.mobileLabel)).toEqual(["Mix", "Planner", "Recs", "Favs", "History", "Gigs"]);
    expect(sheet.map((g) => [g.label, g.items.map((i) => i.label)])).toEqual([
      ["Create", ["Studio", "Mashups"]],
      ["You", ["Taste profile", "Venues"]],
    ]);
  });

  it("every nav item is reachable on a phone", () => {
    const { bar, sheet } = mobileNavLayout();
    expect([...bar, ...sheet.flatMap((g) => g.items)]).toEqual(NAV_ITEMS);
  });
});
