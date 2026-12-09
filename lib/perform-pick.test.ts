import { describe, expect, it } from "vitest";
import { parsePerformMode, parsePerformPick, performHref, performPickKey } from "@/lib/perform-pick";

const GIG = "b1000000-0000-4000-8000-000000000001";

describe("perform pick", () => {
  it("reads a gig, a saved set or the working set from the URL; a gig wins", () => {
    expect(parsePerformPick({ gig: GIG, set: "local" })).toEqual({ kind: "gig", id: GIG });
    expect(parsePerformPick({ set: ["local"] })).toEqual({ kind: "local" });
    expect(parsePerformPick({ set: GIG })).toEqual({ kind: "set", id: GIG });
    expect(parsePerformPick({ set: "nope", gig: "1" })).toBeNull();
  });

  it("writes it back, with the working set's name and Perform mode when asked", () => {
    expect(performHref({ kind: "gig", id: GIG })).toBe(`/perform?gig=${GIG}`);
    expect(performHref({ kind: "local" }, " Friday ", { perform: true })).toBe("/perform?set=local&name=Friday&mode=perform");
    expect(performHref({ kind: "set", id: GIG }, "ignored")).toBe(`/perform?set=${GIG}`);
    expect(performPickKey({ kind: "set", id: GIG })).toBe(`set:${GIG}`);
  });

  it("opens Perform mode only for mode=perform", () => {
    expect(parsePerformMode({ mode: "perform" })).toBe(true);
    expect(parsePerformMode({ mode: ["perform"] })).toBe(true);
    expect(parsePerformMode({ mode: "chill" })).toBe(false);
    expect(parsePerformMode({})).toBe(false);
  });
});
