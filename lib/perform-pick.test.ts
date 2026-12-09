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

  it("writes it back, with the working set's name and the full-screen mode when asked", () => {
    expect(performHref({ kind: "gig", id: GIG })).toBe(`/perform?gig=${GIG}`);
    expect(performHref({ kind: "local" }, " Friday ", { mode: "perform" })).toBe("/perform?set=local&name=Friday&mode=perform");
    expect(performHref({ kind: "gig", id: GIG }, null, { mode: "chill" })).toBe(`/perform?gig=${GIG}&mode=chill`);
    expect(performHref({ kind: "set", id: GIG }, "ignored")).toBe(`/perform?set=${GIG}`);
    expect(performPickKey({ kind: "set", id: GIG })).toBe(`set:${GIG}`);
  });

  it("opens Perform mode for mode=perform and Chill mode for mode=chill, nothing else", () => {
    expect(parsePerformMode({ mode: "perform" })).toBe("perform");
    expect(parsePerformMode({ mode: ["perform"] })).toBe("perform");
    expect(parsePerformMode({ mode: "chill" })).toBe("chill");
    expect(parsePerformMode({ mode: "crowd" })).toBeNull();
    expect(parsePerformMode({})).toBeNull();
  });
});
