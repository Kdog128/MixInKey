import { describe, expect, it } from "vitest";
import type { TrackSnapshot } from "@/lib/perform/model";
import { readSetLog, type LogEvent } from "@/lib/review/log";
import { moveKind, parseCamelot, peakAt, setLengthMs, setPatterns, type ReviewedSet } from "@/lib/review/patterns";

const MIN = 60_000;
const T0 = Date.parse("2026-11-20T22:00:00Z");

const snap = (id: string, bpm: number | null = 124, key: string | null = "8A", artist = `Artist ${id}`): TrackSnapshot => ({
  spotify_id: id,
  name: `Track ${id}`,
  artist,
  image: null,
  bpm,
  camelot_label: key,
  duration_ms: 5 * MIN,
});

interface Step {
  track: TrackSnapshot;
  source?: "plan" | "off_plan" | "request";
  reactions?: { fire?: number; ice?: number; hands?: number };
}

/** A played set: every step plays 5 minutes; plan = the planned steps (plus `extraPlan`). */
function played(steps: Step[], { extraPlan = [] as TrackSnapshot[], noPlan = false } = {}) {
  const events: LogEvent[] = [];
  steps.forEach((step, position) => {
    const at = T0 + position * 5 * MIN;
    const payload =
      step.source === "off_plan" ? { off_plan: "pool" } : step.source === "request" ? { request_id: `req-${position}` } : {};
    if (step.source === "request") {
      events.push({ type: "request_accepted", at: at - MIN, position, spotify_id: step.track.spotify_id, track: step.track, payload: { request_id: `req-${position}`, guest: "Sam", score: 80 } });
    }
    events.push({ type: "track_started", at, position, spotify_id: step.track.spotify_id, track: step.track, payload });
    if (step.reactions) {
      events.push({ type: "crowd_reaction", at: at + MIN, position, spotify_id: step.track.spotify_id, track: null, source: "crowd", payload: { counts: { fire: 0, ice: 0, hands: 0, ...step.reactions } } });
    }
  });
  events.push({ type: "session_ended", at: T0 + steps.length * 5 * MIN, position: null, spotify_id: null, track: null, payload: {} });
  const plan = noPlan ? [] : [...steps.filter((s) => (s.source ?? "plan") === "plan").map((s) => s.track), ...extraPlan];
  return readSetLog({ plan }, events);
}

const reviewed = (gig: string, steps: Step[], extra: Partial<ReviewedSet> & { noPlan?: boolean } = {}): ReviewedSet => {
  const { noPlan, ...rest } = extra;
  return { gig_id: gig, name: gig, date: null, rating: null, log: played(steps, { noPlan }), pool: [], iced: [], ...rest };
};

/** 15 planned tracks (75 minutes) ramping 120 → 134 BPM; `peakLate` puts the fastest at the end, else in the first third. */
function rampSteps(prefix: string, { peakLate = true, offPlanLate = 0 } = {}): Step[] {
  const bpms = peakLate ? [120, 121, 122, 122, 123, 124, 124, 125, 126, 127, 128, 130, 132, 133, 134] : [122, 126, 130, 133, 134, 132, 128, 126, 125, 124, 124, 123, 123, 122, 122];
  const keys = ["8A", "9A", "9A", "10A", "8A", "9A", "8A", "9A", "10A", "11A", "8A", "9A", "8A", "9A", "10A"];
  return bpms.map((bpm, i) => ({
    track: snap(`${prefix}${i}`, bpm, keys[i]),
    source: i >= 15 - offPlanLate ? "off_plan" : "plan",
  }));
}

describe("helpers", () => {
  it("parses Camelot labels and classifies moves", () => {
    expect(parseCamelot("8a")).toEqual({ n: 8, letter: "A" });
    expect(parseCamelot("13A")).toBeNull();
    expect(parseCamelot(null)).toBeNull();
    expect(moveKind("8A", "9A")).toBe("up");
    expect(moveKind("12A", "1A")).toBe("up");
    expect(moveKind("1B", "12B")).toBe("down");
    expect(moveKind("8A", "8B")).toBe("relative");
    expect(moveKind("8A", "8A")).toBe("same");
    expect(moveKind("8A", "10A")).toBe("jump");
    expect(moveKind("8A", "x")).toBeNull();
  });

  it("measures the set and where its peak lands", () => {
    const late = played(rampSteps("a"));
    expect(setLengthMs(late)).toBe(75 * MIN);
    expect(peakAt(late)).toBeGreaterThan(0.8);
    expect(peakAt(played(rampSteps("b", { peakLate: false })))).toBeLessThan(0.35);
    expect(peakAt(played([{ track: snap("x", null) }, { track: snap("y", null) }]))).toBeNull();
    expect(setLengthMs(readSetLog({ plan: [] }, []))).toBe(0);
  });
});

describe("setPatterns", () => {
  it("returns empty stats and no insights for no sets", () => {
    const p = setPatterns([]);
    expect(p).toMatchObject({ set_count: 0, played_count: 0, keys: [], bpm_ramp: null, insights: [] });
    expect(p.off_plan).toMatchObject({ sets: 0, played: 0, rate: 0 });
  });

  it("ignores sets where nothing was played", () => {
    const empty: ReviewedSet = { gig_id: "e", name: "e", date: null, rating: 5, log: readSetLog({ plan: [snap("p")] }, []), pool: [], iced: [] };
    expect(setPatterns([empty, empty]).set_count).toBe(0);
  });

  it("computes stats from one set but says nothing until there are two", () => {
    const p = setPatterns([reviewed("g1", rampSteps("a", { offPlanLate: 3 }))]);
    expect(p.set_count).toBe(1);
    expect(p.keys.slice(0, 2)).toMatchObject([{ key: "9A", count: 6 }, { key: "8A", count: 5 }]);
    expect(p.bpm_ramp).toMatchObject({ sets: 1, start: 120, peak: 134, end: 134 });
    expect(p.off_plan.picks).toBe(3);
    expect(p.insights).toEqual([]);
  });

  it("finds when the DJ leaves the plan: the last 20 minutes, strong from 3 sets", () => {
    const sets = ["a", "b", "c"].map((g) => reviewed(g, rampSteps(g, { offPlanLate: 2 })));
    const p = setPatterns(sets);
    expect(p.off_plan).toMatchObject({ sets: 3, played: 45, picks: 6, requests: 0, edges_are_minutes: true });
    expect(p.off_plan.by_time.late).toMatchObject({ played: 12, off_plan: 6, rate: 0.5 });
    expect(p.off_plan.by_time.early.rate).toBe(0);
    const when = p.insights.find((i) => i.id === "off-plan-when")!;
    expect(when).toMatchObject({ title: "You leave the plan most in the last 20 minutes.", strength: "strong" });
    expect(when.evidence).toBe("From 3 sets, 6 off-plan tracks.");
    expect(when.body).toContain("50% of the tracks you play in the last 20 minutes weren't planned");
    expect(p.insights.find((i) => i.id === "off-plan-rate")!.title).toBe("About 1 in 8 tracks you play wasn't in the plan.");
  });

  it("doesn't name a time to leave the plan below 5 off-plan tracks, or without a clear lead", () => {
    const few = setPatterns(["a", "b"].map((g) => reviewed(g, rampSteps(g, { offPlanLate: 2 }))));
    expect(few.insights.some((i) => i.id === "off-plan-when")).toBe(false);
    // Off-plan as often at the start as at the end: no bucket leads.
    const even = (g: string) => rampSteps(g).map((s, i) => ({ ...s, source: ([1, 7, 13].includes(i) ? "off_plan" : "plan") as Step["source"] }));
    const p = setPatterns(["a", "b", "c"].map((g) => reviewed(g, even(g))));
    expect(p.off_plan.picks).toBe(9);
    expect(p.off_plan.by_time.early.rate).toBe(p.off_plan.by_time.late.rate);
    expect(p.insights.some((i) => i.id === "off-plan-when")).toBe(false);
  });

  it("handles off-plan-only sets: a plan nobody followed counts, a set without a plan doesn't", () => {
    const allOff = (g: string) => rampSteps(g).map((s) => ({ ...s, source: "off_plan" as const }));
    const withPlan = setPatterns(["a", "b"].map((g) => reviewed(g, allOff(g), { log: played(allOff(g), { extraPlan: [snap("never")] }) })));
    expect(withPlan.off_plan).toMatchObject({ sets: 2, played: 30, picks: 30, rate: 1 });
    expect(withPlan.insights.find((i) => i.id === "off-plan-rate")!.title).toBe("You leave the plan a lot: 100% of what you play wasn't planned.");
    const chill = setPatterns(["a", "b"].map((g) => reviewed(g, allOff(g), { noPlan: true })));
    expect(chill.off_plan).toMatchObject({ sets: 0, played: 0 });
    expect(chill.insights.some((i) => i.id.startsWith("off-plan"))).toBe(false);
  });

  it("copes with missing BPM and keys", () => {
    const blind = (g: string) => Array.from({ length: 6 }, (_, i) => ({ track: snap(`${g}${i}`, null, null) }));
    const p = setPatterns(["a", "b", "c"].map((g) => reviewed(g, blind(g))));
    expect(p).toMatchObject({ keys: [], keyed_moves: 0, bpm_ramp: null });
    expect(p.insights.map((i) => i.id)).toEqual(["off-plan-rate"]);
    expect(p.insights[0].title).toBe("You stick to the plan.");
  });

  it("names home keys, favourite moves and the tempo ramp — early from 2 sets, strong from 3", () => {
    const two = setPatterns(["a", "b"].map((g) => reviewed(g, rampSteps(g))));
    const home = two.insights.find((i) => i.id === "home-keys")!;
    expect(home).toMatchObject({ title: "Your home keys are 9A and 8A.", strength: "early" });
    expect(home.evidence).toMatch(/^From 2 sets so far, .* — an early read\.$/);
    const three = setPatterns(["a", "b", "c"].map((g) => reviewed(g, rampSteps(g))));
    expect(three.insights.find((i) => i.id === "home-keys")!.strength).toBe("strong");
    expect(three.move_kinds.up).toBeGreaterThan(three.move_kinds.down);
    expect(three.key_moves[0]).toMatchObject({ from: "8A", to: "9A", count: 15 });
    expect(three.insights.find((i) => i.id === "key-moves")!.title).toBe("You mostly mix one step up the wheel.");
    const ramp = three.insights.find((i) => i.id === "bpm-ramp")!;
    expect(ramp.title).toMatch(/^You build from 120 to 134 BPM and peak about 9\d% of the way in\.$/);
    expect(three.insights.every((i, k, all) => k === 0 || all[k - 1].strength === "strong" || i.strength === "early")).toBe(true);
  });

  it("finds go-to tracks and artists across sets", () => {
    const anthem = snap("anthem", 126, "9A", "Dex Carrow, Kayla Strand");
    const setWith = (g: string) => [{ track: anthem }, { track: snap(`${g}1`, 126, "9A", "Kayla Strand") }, { track: snap(`${g}2`) }];
    const p = setPatterns(["a", "b", "c"].map((g) => reviewed(g, setWith(g))));
    expect(p.top_tracks[0]).toMatchObject({ spotify_id: "anthem", sets: 3, plays: 3 });
    expect(p.top_artists[0]).toMatchObject({ name: "Kayla Strand", sets: 3, plays: 6 });
    expect(p.insights.find((i) => i.id === "go-to-track")).toMatchObject({ title: "“Track anthem” is your go-to: it was in 3 of 3 sets.", strength: "strong" });
    expect(p.insights.find((i) => i.id === "go-to-artist")!.title).toBe("You play Kayla Strand more than anyone.");
  });

  it("names a tied artist only when they too span 2 or more sets", () => {
    // Kayla: 2 tracks in each of 2 sets (4 plays). Rook: 4 tracks, all in set c.
    const kayla = (g: string) => [{ track: snap(`${g}k1`, 126, "9A", "Kayla Strand") }, { track: snap(`${g}k2`, 126, "9A", "Kayla Strand") }];
    const rook = ["r1", "r2", "r3", "r4"].map((id) => ({ track: snap(id, 126, "9A", "Rook") }));
    const p = setPatterns([reviewed("a", kayla("a")), reviewed("b", kayla("b")), reviewed("c", rook)]);
    expect(p.top_artists.slice(0, 2)).toMatchObject([{ name: "Kayla Strand", sets: 2, plays: 4 }, { name: "Rook", sets: 1, plays: 4 }]);
    const card = p.insights.find((i) => i.id === "go-to-artist")!;
    expect(card.title).toBe("Kayla Strand is your most-played artist across sets.");
    expect(card.body).not.toContain("Rook");

    const both = setPatterns([reviewed("a", [...kayla("a"), ...rook.slice(0, 2)]), reviewed("b", [...kayla("b"), ...rook.slice(2)])]);
    expect(both.insights.find((i) => i.id === "go-to-artist")!.title).toBe("Your most-played artists are Kayla Strand and Rook.");
  });

  it("finds tracks iced every time (crowd or Dig) and pool tracks never played", () => {
    const cold = snap("cold");
    const setWith = (g: string, reactions: Step["reactions"]) => [{ track: snap(`${g}1`) }, { track: cold, reactions }, { track: snap(`${g}2`) }];
    const pool = [
      { spotify_id: "shelf", title: "Shelf Life", artist: "Nobody" },
      { spotify_id: "a1", title: "Track a1", artist: "Artist a1" },
    ];
    const p = setPatterns([
      reviewed("a", setWith("a", { ice: 4, fire: 1 }), { pool, iced: ["digged"] }),
      reviewed("b", setWith("b", { ice: 3 }), { pool, iced: ["digged"], log: played(setWith("b", { ice: 3 }), { extraPlan: [snap("digged")] }) }),
    ]);
    expect(p.always_iced.map((t) => [t.spotify_id, t.cold_plays, t.dig_ices])).toEqual([
      ["cold", 2, 0],
      ["digged", 0, 2],
    ]);
    const iced = p.insights.find((i) => i.id === "always-iced")!;
    expect(iced).toMatchObject({ title: "“Track cold” and 1 other track get iced every time.", strength: "early" });
    expect(iced.body).toContain("the crowd went cold every time (2 plays)");
    expect(p.never_played).toEqual([{ spotify_id: "shelf", title: "Shelf Life", artist: "Nobody", pools: 2 }]);
    expect(p.insights.find((i) => i.id === "never-played")!.title).toBe("“Shelf Life” keeps making your pool but never gets played.");

    const warmOnce = setPatterns([reviewed("a", setWith("a", { ice: 4 })), reviewed("b", setWith("b", { fire: 3, ice: 1 }))]);
    expect(warmOnce.always_iced).toEqual([]);
  });

  it("compares ratings: 5-star sets peak later (early with 2 a side, strong with 3)", () => {
    const sets = (n: number) => [
      ...Array.from({ length: n }, (_, i) => reviewed(`hi${i}`, rampSteps(`hi${i}`), { rating: 5 })),
      ...Array.from({ length: n }, (_, i) => reviewed(`lo${i}`, rampSteps(`lo${i}`, { peakLate: false }), { rating: 2 + (i % 2) })),
    ];
    const early = setPatterns(sets(2));
    const peak = early.insights.find((i) => i.id === "rating-peak")!;
    expect(peak).toMatchObject({ title: "Your 5-star sets peak later.", strength: "early" });
    expect(peak.evidence).toBe("Only 4 rated sets to compare so far — an early read.");
    expect(early.ratings).toMatchObject({ rated: 4, high: 2, low: 2 });
    expect(early.insights.some((i) => i.id === "rating-length")).toBe(false);
    const strong = setPatterns(sets(3));
    expect(strong.insights.find((i) => i.id === "rating-peak")).toMatchObject({ strength: "strong", evidence: "From 3 highly rated and 3 lower rated sets." });
    expect(strong.insights[0].id).toBe("rating-peak");
  });

  it("compares ratings the other way, with mixed 4s and 5s", () => {
    const p = setPatterns([
      reviewed("a", rampSteps("a", { peakLate: false }), { rating: 4 }),
      reviewed("b", rampSteps("b", { peakLate: false }), { rating: 5 }),
      reviewed("c", rampSteps("c"), { rating: 1 }),
      reviewed("d", rampSteps("d"), { rating: 3 }),
    ]);
    expect(p.insights.find((i) => i.id === "rating-peak")!.title).toBe("Your best-rated sets (4–5 stars) peak earlier.");
  });

  it("needs 2 rated sets on each side", () => {
    const p = setPatterns([
      reviewed("a", rampSteps("a"), { rating: 5 }),
      reviewed("b", rampSteps("b"), { rating: 5 }),
      reviewed("c", rampSteps("c", { peakLate: false }), { rating: 2 }),
      reviewed("d", rampSteps("d", { peakLate: false })),
    ]);
    expect(p.ratings.comparisons).toEqual([]);
    expect(p.insights.some((i) => i.id.startsWith("rating-"))).toBe(false);
  });

  it("caps the cards at 8", () => {
    const anthem = snap("anthem", 126, "9A");
    const sets = Array.from({ length: 6 }, (_, i) =>
      reviewed(`g${i}`, [...rampSteps(`g${i}`, { peakLate: i < 3, offPlanLate: 2 }), { track: anthem }], { rating: i < 3 ? 5 : 2, pool: [{ spotify_id: "shelf", title: "Shelf", artist: "X" }] })
    );
    expect(setPatterns(sets).insights.length).toBeLessThanOrEqual(8);
  });
});
