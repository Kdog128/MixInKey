import { describe, expect, it } from "vitest";
import { CYCLE_STAGES, cycleStageFor, cycleStepStates, GIG_STATUSES } from "@/lib/cycle";
import { CYCLE_NAV_ITEMS, getActiveNavHref, mobileNavLayout, NAV_GROUPS, NAV_ITEMS } from "@/lib/nav-items";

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
});

describe("nav items", () => {
  it("groups the core tools first, then gigs, create and you", () => {
    expect(NAV_GROUPS.map((g) => [g.label, g.items.map((i) => i.label)])).toEqual([
      ["Core", ["Compatibility", "Set Planner", "Recommendations", "Favorites", "History"]],
      ["Gigs", ["Gigs", "Prep", "Perform", "Review"]],
      ["Create", ["Studio", "Mashups"]],
      ["You", ["Taste profile", "Venues", "Festival Match", "Settings"]],
    ]);
    expect(NAV_ITEMS.map((i) => i.href)).toEqual([
      "/",
      "/setlist",
      "/recommendations",
      "/favorites",
      "/history",
      "/gigs",
      "/prep",
      "/perform",
      "/review",
      "/studio",
      "/mashups",
      "/taste",
      "/gigs/venues",
      "/festival",
      "/settings",
    ]);
  });

  it("only shows stages that have a route", () => {
    const built = CYCLE_STAGES.filter((s) => s.href).map((s) => s.label);
    expect(CYCLE_NAV_ITEMS).toHaveLength(built.length);
    expect(built).toEqual(["Dig", "Plan", "Prep", "Perform", "Review"]);
  });

  it.each([
    ["/", "/"],
    ["/?a=1&b=2", "/"],
    ["/gigs", "/gigs"],
    ["/gigs/6f9a3c1e-2b7d-4e8a-9c41-0d5e7f3a1b2c", "/gigs"],
    ["/gigs/venues", "/gigs/venues"],
    ["/gigs/venues/6f9a3c1e-2b7d-4e8a-9c41-0d5e7f3a1b2c", "/gigs/venues"],
    ["/gigsx", null],
    ["/setlist", "/setlist"],
    ["/prep", "/prep"],
    ["/perform?set=local", "/perform"],
    ["/studio?task=x", "/studio"],
    ["/favorites/", "/favorites"],
    ["/history", "/history"],
    ["/taste", "/taste"],
    ["/mashups", "/mashups"],
    ["/review", "/review"],
    ["/gigs/6f9a3c1e-2b7d-4e8a-9c41-0d5e7f3a1b2c/review", "/review"],
    ["/gigs/6f9a3c1e-2b7d-4e8a-9c41-0d5e7f3a1b2c/reviewer", "/gigs"],
    ["/review/graveyard", "/review"],
    ["/festival", "/festival"],
    ["/settings", "/settings"],
    ["/nowhere", null],
  ])("highlights %s as %s", (path, href) => {
    expect(getActiveNavHref(path)).toBe(href);
  });
});

describe("mobileNavLayout", () => {
  it("puts Mix, Set, Gigs and Perform in the bar and everything else in More", () => {
    const { bar, sheet } = mobileNavLayout();
    expect(bar.map((i) => i.mobileLabel)).toEqual(["Mix", "Set", "Gigs", "Perform"]);
    expect(sheet.map((i) => i.label)).toEqual([
      "Recommendations",
      "Favorites",
      "History",
      "Prep",
      "Review",
      "Studio",
      "Mashups",
      "Taste profile",
      "Venues",
      "Festival Match",
      "Settings",
    ]);
  });

  it("every nav item is reachable on a phone", () => {
    const { bar, sheet } = mobileNavLayout();
    expect([...bar, ...sheet].map((i) => i.href).sort()).toEqual(NAV_ITEMS.map((i) => i.href).sort());
  });
});
