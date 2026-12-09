import { describe, expect, it } from "vitest";
import { formatMinutes, gigMoment, venueClock } from "@/lib/perform/peak";

const NIGHT = { start_time: "22:00", end_time: "02:00", peak_time: "00:30" };
const at = (clock: string) => {
  const [h, m] = clock.split(":").map(Number);
  return h * 60 + m;
};

describe("gigMoment", () => {
  it("counts down to the peak hour, through it, then to the end", () => {
    expect(gigMoment(NIGHT, at("22:45"))).toEqual({ phase: "before_peak", minutes: 105 });
    expect(gigMoment(NIGHT, at("00:30"))).toEqual({ phase: "peak", minutes: 60 });
    expect(gigMoment(NIGHT, at("01:10"))).toEqual({ phase: "peak", minutes: 20 });
    expect(gigMoment(NIGHT, at("01:30"))).toEqual({ phase: "after_peak", minutes: 30 });
  });

  it("outside the night: before the start or after the end, whichever is nearer", () => {
    expect(gigMoment(NIGHT, at("21:30"))).toEqual({ phase: "before_start", minutes: 30 });
    expect(gigMoment(NIGHT, at("03:15"))).toEqual({ phase: "after_end", minutes: 75 });
    expect(gigMoment(NIGHT, at("12:00"))).toEqual({ phase: "after_end", minutes: 600 });
    expect(gigMoment(NIGHT, at("13:00"))).toEqual({ phase: "before_start", minutes: 540 });
  });

  it("works without a peak or an end, and needs a start", () => {
    expect(gigMoment({ start_time: "14:00", end_time: "20:00", peak_time: null }, at("15:00"))).toEqual({ phase: "open", minutes: 300 });
    expect(gigMoment({ start_time: "14:00", end_time: null, peak_time: "17:00" }, at("18:30"))).toEqual({ phase: "after_peak", minutes: null });
    expect(gigMoment({ start_time: "14:00", end_time: null, peak_time: null }, at("12:30"))).toEqual({ phase: "before_start", minutes: 90 });
    expect(gigMoment({ start_time: null, end_time: "02:00", peak_time: "00:30" }, at("23:00"))).toBeNull();
  });
});

describe("venueClock", () => {
  const gig = { ...NIGHT, gig_date: "2026-12-11", timezone: "America/Los_Angeles" };
  // 2026-12-11 23:15 in San Francisco is 07:15 UTC on the 12th.
  const friday2315 = Date.parse("2026-12-12T07:15:00Z");

  it("is the real wall clock in the gig's zone on the night, including past midnight", () => {
    expect(venueClock(gig, friday2315, null)).toEqual({ minutes: at("23:15"), live: true });
    expect(venueClock(gig, Date.parse("2026-12-12T09:40:00Z"), null)).toEqual({ minutes: at("01:40"), live: true });
    expect(venueClock({ ...gig, gig_date: null }, friday2315, null)).toEqual({ minutes: at("23:15"), live: true });
  });

  it("on any other day it is a rehearsal clock: the gig's start plus the set's time", () => {
    const wednesday = Date.parse("2026-12-10T05:30:00Z");
    expect(venueClock(gig, wednesday, null)).toEqual({ minutes: at("22:00"), live: false });
    expect(venueClock(gig, wednesday, wednesday - 150 * 60_000)).toEqual({ minutes: at("00:30"), live: false });
    // The small hours after the night aren't the night if they're past the end... nor on the wrong date.
    expect(venueClock(gig, Date.parse("2026-12-13T09:40:00Z"), null)?.live).toBe(false);
    expect(venueClock({ ...gig, start_time: null }, wednesday, null)).toBeNull();
  });

  it("falls back to this device's zone when the gig's zone is unknown or invalid", () => {
    expect(venueClock({ ...gig, gig_date: null, timezone: "Not/AZone" }, friday2315, null)?.live).toBe(true);
  });
});

describe("formatMinutes", () => {
  it("reads naturally", () => {
    expect(formatMinutes(45)).toBe("45 min");
    expect(formatMinutes(120)).toBe("2 h");
    expect(formatMinutes(65)).toBe("1 h 05 min");
    expect(formatMinutes(-3)).toBe("0 min");
  });
});
