import { describe, expect, it } from "vitest";
import { CYCLE_STAGES, cycleStageFor, cycleStepStates, GIG_STATUSES } from "@/lib/cycle";
import { CYCLE_NAV_ITEMS, getActiveNavHref, mobileNavLayout, NAV_ITEMS, TOOL_NAV_ITEMS } from "@/lib/nav-items";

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
  it("leads with the built cycle stages, then the tools", () => {
    expect(NAV_ITEMS.map((i) => [i.label, i.href])).toEqual([
      ["Dig", "/gigs"],
      ["Plan", "/setlist"],
      ["Prep", "/prep"],
      ["Perform", "/perform"],
      ["Review", "/review"],
      ["Compatibility", "/"],
      ["Studio", "/studio"],
      ["Mashups", "/mashups"],
      ["Favorites", "/favorites"],
      ["Recommendations", "/recommendations"],
      ["History", "/history"],
      ["Taste", "/taste"],
      ["Festival Match", "/festival"],
      ["Settings", "/settings"],
    ]);
  });

  it("only shows stages that have a route", () => {
    const built = CYCLE_STAGES.filter((s) => s.href).map((s) => s.label);
    expect(CYCLE_NAV_ITEMS.map((i) => i.label)).toEqual(built);
    expect(built).toEqual(["Dig", "Plan", "Prep", "Perform", "Review"]);
  });

  it.each([
    ["/", "/"],
    ["/?a=1&b=2", "/"],
    ["/gigs", "/gigs"],
    ["/gigs/6f9a3c1e-2b7d-4e8a-9c41-0d5e7f3a1b2c", "/gigs"],
    ["/gigsx", null],
    ["/setlist", "/setlist"],
    ["/prep", "/prep"],
    ["/perform?set=local", "/perform"],
    ["/review", "/review"],
    ["/gigs/6f9a3c1e-2b7d-4e8a-9c41-0d5e7f3a1b2c/review", "/review"],
    ["/gigs/6f9a3c1e-2b7d-4e8a-9c41-0d5e7f3a1b2c/reviewer", "/gigs"],
    ["/studio?task=x", "/studio"],
    ["/mashups", "/mashups"],
    ["/favorites/", "/favorites"],
    ["/history", "/history"],
    ["/settings", "/settings"],
    ["/festival", "/festival"],
    ["/studio?task=abc", "/studio"],
    ["/nowhere", null],
  ])("highlights %s as %s", (path, href) => {
    expect(getActiveNavHref(path)).toBe(href);
  });
});

describe("mobileNavLayout", () => {
  it("today: all five stages in the bar; every tool in the sheet", () => {
    const { bar, sheet } = mobileNavLayout();
    expect(bar.map((i) => i.mobileLabel)).toEqual(["Dig", "Plan", "Prep", "Perform", "Review"]);
    expect(sheet.map((i) => i.label)).toEqual(["Compatibility", "Studio", "Mashups", "Favorites", "Recommendations", "History", "Taste", "Festival Match", "Settings"]);
  });

  it("with all five stages built, the bar holds the stages and every tool moves to the sheet", () => {
    const stages = CYCLE_STAGES.map((s) => ({ ...CYCLE_NAV_ITEMS[0], href: `/${s.id}`, label: s.label }));
    const { bar, sheet } = mobileNavLayout(stages, TOOL_NAV_ITEMS);
    expect(bar.map((i) => i.label)).toEqual(["Dig", "Plan", "Prep", "Perform", "Review"]);
    expect(sheet).toEqual(TOOL_NAV_ITEMS);
  });

  it("every nav item is reachable on a phone", () => {
    const { bar, sheet } = mobileNavLayout();
    expect([...bar, ...sheet].map((i) => i.href).sort()).toEqual(NAV_ITEMS.map((i) => i.href).sort());
  });
});
