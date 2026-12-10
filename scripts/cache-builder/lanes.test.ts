import { describe, expect, it } from "vitest";
import { laneFor, ownRecord } from "./build";
import { isLaneName, LANE_NAMES, laneQuotas } from "./lanes";

describe("laneQuotas", () => {
  it("splits a round 60/25/15 across core, neighbour and crowd lanes", () => {
    const q = laneQuotas(400, LANE_NAMES);
    expect(q.house + q["tech house"] + q["uk garage"] + q["afro house"]).toBe(240);
    expect(q["melodic house"] + q.disco + q.amapiano + q["bass house"]).toBe(100);
    expect(q.crowd).toBe(60);
  });

  it("still adds tracks when the round is too small to split", () => {
    const q = laneQuotas(2, LANE_NAMES);
    expect(Object.values(q).reduce((a, b) => a + b, 0)).toBe(2);
    expect(q.house).toBe(2);
  });

  it("gives a --genres selection the whole round", () => {
    expect(laneQuotas(300, ["uk garage", "afro house"])).toMatchObject({ "uk garage": 150, "afro house": 150, house: 0, crowd: 0 });
  });
});

describe("isLaneName", () => {
  it("accepts lanes and nothing inherited", () => {
    expect(isLaneName("uk garage")).toBe(true);
    expect(isLaneName("constructor")).toBe(false);
    expect(isLaneName("toString")).toBe(false);
  });
});

describe("laneFor", () => {
  it("keeps the discovery lane when tags agree or say nothing", () => {
    expect(laneFor(["house", "uk garage"], "uk garage")).toBe("uk garage");
    expect(laneFor([], "afro house")).toBe("afro house");
  });

  it("moves an artist whose tags point elsewhere", () => {
    expect(laneFor(["2-step", "uk garage"], "house")).toBe("uk garage");
    expect(laneFor(["dance-pop", "pop"], "house")).toBe("crowd");
    expect(laneFor(["afro house"], "melodic house")).toBe("afro house");
  });
});

describe("ownRecord", () => {
  it("keeps the artist's own releases and remixes, not features or samples", () => {
    expect(ownRecord({ title: "Reasons", artists: ["Earth, Wind & Fire"] }, "Earth, Wind & Fire")).toBe(true);
    expect(ownRecord({ title: "Holidays (feat. Earth, Wind & Fire)", artists: ["Meghan Trainor", "Earth, Wind & Fire"] }, "Earth, Wind & Fire")).toBe(false);
    expect(ownRecord({ title: "Let's Go Dumb Crasy", artists: ["Big Boogie", "Earth, Wind & Fire"] }, "Earth, Wind & Fire")).toBe(false);
    expect(ownRecord({ title: "Bad Dreams - HUGEL Remix", artists: ["Teddy Swims", "HUGEL"] }, "HUGEL")).toBe(true);
    expect(ownRecord({ title: "Despair", artists: ["Someone", "Air"] }, "Air")).toBe(false);
    expect(ownRecord({ title: "Playground Love (Air Remix)", artists: ["Someone", "Air"] }, "Air")).toBe(true);
  });
});
