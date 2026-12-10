import { describe, expect, it } from "vitest";
import { snapshotTrack, type PerformLogEvent } from "@/lib/perform/model";
import { initialPerformState, perform, toPerformTrack, type PerformAction, type PerformTrack } from "@/lib/perform/state";
import { readSetLog, readSnapshot, type LogEvent } from "@/lib/review/log";
import { buildSetReview, summarizeSet, wheelSteps } from "@/lib/review/review";
import { parseMusicalKeyString } from "@/lib/camelot";
import type { SetlistTrack } from "@/lib/setlist";

const row = (name: string, bpm: number | null = 124, camelot: string | null = "8A"): SetlistTrack => ({
  spotify_id: `id-${name}`,
  position: 0,
  name,
  artist: `${name} artist`,
  album: "",
  image: null,
  bpm,
  original_bpm: bpm,
  musical_key: null,
  camelot_label: camelot,
  duration_ms: 300_000,
});

const PLAN = [row("A", 122, "8A"), row("B", 123, "8A"), row("C", 125, "9A"), row("D", 127, "9A"), row("E", 126, "10A")];
const MIN = 60_000;

/** Drives Perform mode's state machine one action per `gap` ms (default 5 minutes); returns the session and its log. */
function played(actions: PerformAction[], { plan = PLAN, gap = 5 * MIN }: { plan?: SetlistTrack[]; gap?: number } = {}) {
  let state = initialPerformState(plan);
  let ids = 0;
  let at = Date.parse("2026-12-05T22:00:00Z");
  const events: PerformLogEvent[] = [];
  for (const action of actions) {
    const result = perform(state, action, { at, newId: () => `e${++ids}` });
    state = result.state;
    events.push(...result.events);
    if (action.type === "next" || action.type === "end") at += gap;
  }
  return { session: { plan: plan.map(snapshotTrack), ended_at: null }, events };
}

const next = { type: "next" } as const;
const end = { type: "end" } as const;
const offPlan = (name: string, bpm = 126, camelot = "9A"): PerformAction => ({ type: "off_plan", track: toPerformTrack(row(name, bpm, camelot), `off-${name}`, { source: "bench", reason: null }) });
const request = (name: string, position: number): PerformAction => ({
  type: "request",
  track: { ...toPerformTrack(row(name, 125, "9A"), `request-${name}`), request: { id: `req-${name}`, guest: "Sam" } } as PerformTrack & { request: { id: string; guest: string | null } },
  position,
  score: 81,
});
const crowd = (position: number, counts: { fire?: number; ice?: number; hands?: number }, at: string): LogEvent => ({
  type: "crowd_reaction",
  at,
  position,
  source: "crowd",
  spotify_id: null,
  track: null,
  payload: { counts: { fire: 0, ice: 0, hands: 0, ...counts } },
});
const names = (tracks: { track: { name: string } }[]) => tracks.map((t) => t.track.name).join("");

describe("readSetLog", () => {
  it("replays the played sequence with start times and lengths", () => {
    const { session, events } = played([next, next, next, end]);
    const log = readSetLog(session, events);
    expect(names(log.played)).toBe("ABC");
    expect(log.played.map((p) => p.offset)).toEqual([0, 5 * MIN, 10 * MIN]);
    expect(log.played.map((p) => p.ms)).toEqual([5 * MIN, 5 * MIN, 5 * MIN]);
    expect(log.played.map((p) => p.plan_index)).toEqual([0, 1, 2]);
    expect(log.ended_at).toBe(log.started_at! + 15 * MIN);
  });

  it("drops what Back un-started and keeps the first start", () => {
    const { session, events } = played([next, next, { type: "back" }, next, end]);
    const log = readSetLog(session, events);
    expect(names(log.played)).toBe("AB");
    expect(log.played[1].offset).toBe(10 * MIN);
  });

  it("marks off-plan picks and requests, and matches the rest to the plan", () => {
    const { session, events } = played([next, offPlan("X"), next, request("R", 2), next, next, end]);
    const log = readSetLog(session, events);
    expect(names(log.played)).toBe("AXRB");
    expect(log.played.map((p) => p.source)).toEqual(["plan", "off_plan", "request", "plan"]);
    expect(log.played[1].picked_from).toBe("bench");
    expect(log.played[2].request).toEqual({ id: "req-R", guest: "Sam" });
    expect(log.played[3].plan_index).toBe(1);
    expect(log.requests).toEqual([expect.objectContaining({ id: "req-R", guest: "Sam", score: 81, played: true })]);
  });

  it("reads the outbox's epoch-ms events in any order and the session's end when the log has none", () => {
    const { session, events } = played([next, next]);
    const log = readSetLog({ ...session, ended_at: "2026-12-05T22:12:00Z" }, [...events].reverse());
    expect(names(log.played)).toBe("AB");
    expect(log.played[1].ms).toBe(7 * MIN);
  });

  it("gives the last track of an open log its planned length", () => {
    const { session, events } = played([next]);
    expect(readSetLog(session, events).played[0].ms).toBe(300_000);
  });

  it("reads a stored plan that isn't a list as no plan instead of throwing", () => {
    const { events } = played([next, next, end]);
    const log = readSetLog({ plan: {} as never }, events);
    expect(log.plan).toEqual([]);
    expect(log.played.map((p) => p.source)).toEqual(["off_plan", "off_plan"]);
  });

  it("is empty for an empty log", () => {
    const log = readSetLog({ plan: [] }, []);
    expect(log).toMatchObject({ played: [], started_at: null, ended_at: null, requests: [], reactions: { fire: 0, ice: 0, hands: 0 } });
  });

  it("sums crowd taps per played track and over the set", () => {
    const { session, events } = played([next, next, end]);
    const log = readSetLog(session, [...events, crowd(0, { fire: 2 }, "2026-12-05T22:01:00Z"), crowd(1, { fire: 3, hands: 1 }, "2026-12-05T22:06:00Z"), crowd(1, { ice: 1 }, "2026-12-05T22:07:00Z")]);
    expect(log.played.map((p) => p.reactions)).toEqual([
      { fire: 2, ice: 0, hands: 0 },
      { fire: 3, ice: 1, hands: 1 },
    ]);
    expect(log.reactions).toEqual({ fire: 5, ice: 1, hands: 1 });
  });
});

describe("buildSetReview", () => {
  it("lays the plan out in time with each slot's fate", () => {
    const { session, events } = played([next, { type: "skip" }, next, next, end]);
    const review = buildSetReview(readSetLog(session, events));
    expect(review.planned.map((s) => [s.track.name, s.offset, s.fate, s.played_position])).toEqual([
      ["A", 0, "played", 0],
      ["B", 5 * MIN, "skipped", null],
      ["C", 10 * MIN, "played", 1],
      ["D", 15 * MIN, "played", 2],
      ["E", 20 * MIN, "unplayed", null],
    ]);
    expect(review.length).toEqual({ planned_ms: 25 * MIN, played_ms: 15 * MIN });
    expect(review.counts).toMatchObject({ planned: 5, played: 3, skipped: 1, unplayed: 1, as_planned: 1, reordered: 1 });
  });

  it("doesn't count a skipped request or off-plan pick as a skipped plan entry, even for the same track", () => {
    const { session, events } = played([next, request("C", 1), { type: "skip" }, offPlan("D"), { type: "skip" }, next, end]);
    const log = readSetLog(session, events);
    expect(log.skipped.map((s) => [s.track?.name, s.source])).toEqual([
      ["C", "request"],
      ["D", "off_plan"],
    ]);
    const review = buildSetReview(log);
    expect(review.planned.map((s) => [s.track.name, s.fate])).toEqual([
      ["A", "played"],
      ["B", "played"],
      ["C", "unplayed"],
      ["D", "unplayed"],
      ["E", "unplayed"],
    ]);
    expect(review.counts).toMatchObject({ played: 2, skipped: 0, unplayed: 3 });
  });

  it("badges every transition and says how it came about", () => {
    const { session, events } = played([next, offPlan("X", 126, "9A"), next, next, { type: "swap" }, next, end]);
    const review = buildSetReview(readSetLog(session, events));
    expect(names(review.played)).toBe("AXBD");
    expect(review.transitions.map((t) => [t.kind, t.badge?.label ?? null])).toEqual([
      ["off_plan", "Building Energy"],
      ["reordered", "Wind Down"],
      ["reordered", "Building Energy"],
    ]);
    expect(review.transitions[0].planned).toMatchObject({ track: { name: "B" }, badge: { label: "Smooth Mix" } });
    expect(review.transitions[2].planned).toMatchObject({ track: { name: "C" } });
    expect(review.counts).toMatchObject({ off_plan: 1, swapped: 1 });
  });

  it("names the transitions with the biggest crowd response", () => {
    const { session, events } = played([next, next, next, next, end]);
    const taps = [crowd(1, { fire: 2 }, "2026-12-05T22:06:00Z"), crowd(2, { fire: 6, hands: 3 }, "2026-12-05T22:11:00Z"), crowd(3, { fire: 1, ice: 4 }, "2026-12-05T22:16:00Z")];
    const review = buildSetReview(readSetLog(session, [...events, ...taps]));
    expect(review.reactions.top.map((t) => [t.from, t.to, t.response, t.lift])).toEqual([
      [1, 2, 9, 7],
      [0, 1, 2, 2],
    ]);
    expect(review.reactions.total).toEqual({ fire: 9, ice: 4, hands: 3 });
  });

  it("walks the key journey round the wheel", () => {
    const { session, events } = played([next, next, next, next, next, end]);
    const { keys } = buildSetReview(readSetLog(session, events));
    expect(keys.journey.map((k) => k.camelot)).toEqual(["8A", "8A", "9A", "9A", "10A"]);
    expect(keys.moves.map((m) => [m.from, m.to, m.steps, m.relation])).toEqual([
      ["8A", "8A", 0, "same"],
      ["8A", "9A", 1, "compatible"],
      ["9A", "9A", 0, "same"],
      ["9A", "10A", 1, "compatible"],
    ]);
    expect(wheelSteps(parseMusicalKeyString("2A")!, parseMusicalKeyString("11A")!)).toBe(-3);
    expect(wheelSteps(parseMusicalKeyString("1B")!, parseMusicalKeyString("7B")!)).toBe(6);
  });

  it("draws planned and played curves on one energy scale", () => {
    const { session, events } = played([next, offPlan("X", 130, "9A"), next, end]);
    const { curve } = buildSetReview(readSetLog(session, events));
    expect(curve.planned.map((p) => p.bpm)).toEqual([122, 123, 125, 127, 126]);
    expect(curve.played.map((p) => [p.bpm, p.energy])).toEqual([
      [122, 0],
      [130, 1],
    ]);
    expect(curve.planned[3].energy).toBeCloseTo(5 / 8);
    expect(curve.planned.map((p) => p.phase)).toEqual(["building", "building", "building", "peak", "peak"]);
  });

  it("copes with tracks missing BPM or key", () => {
    const plan = [row("A", null, null), row("B", 124, null), row("C", 124, "8A")];
    const { session, events } = played([next, next, next, end], { plan });
    const review = buildSetReview(readSetLog(session, events));
    expect(review.transitions.map((t) => t.badge)).toEqual([null, null]);
    expect(review.keys).toEqual({ journey: [{ position: 2, offset: 10 * MIN, camelot: "8A" }], moves: [] });
    expect(review.curve.played.map((p) => p.energy)).toEqual([null, 0.5, 0.5]);
  });

  it("handles a set that was all off-plan", () => {
    const started = (name: string, bpm: number, camelot: string, position: number, at: string): LogEvent => ({
      type: "track_started",
      at,
      position,
      spotify_id: `id-${name}`,
      track: snapshotTrack(row(name, bpm, camelot)),
      payload: {},
    });
    const events = [started("X", 124, "8A", 0, "2026-12-05T22:00:00Z"), started("Y", 125, "8B", 1, "2026-12-05T22:04:00Z")];
    const review = buildSetReview(readSetLog({ plan: [], ended_at: "2026-12-05T22:10:00Z" }, events));
    expect(review.counts).toMatchObject({ planned: 0, played: 2, off_plan: 2, as_planned: 0 });
    expect(review.transitions[0]).toMatchObject({ kind: "off_plan", planned: null, badge: { label: "Smooth Mix" } });
    expect(review.length.played_ms).toBe(10 * MIN);
  });

  it("is empty for an empty log", () => {
    const review = buildSetReview(readSetLog({ plan: [] }, []));
    expect(review).toMatchObject({ planned: [], played: [], transitions: [], length: { planned_ms: 0, played_ms: 0 }, reactions: { top: [] } });
  });
});

describe("summarizeSet", () => {
  it("sums a set up in a line", () => {
    const { session, events } = played([next, offPlan("X"), next, request("R", 2), next, end]);
    const log = readSetLog(session, [...events, crowd(1, { fire: 3, ice: 1 }, "2026-12-05T22:06:00Z")]);
    expect(summarizeSet(log)).toEqual({ played: 3, planned: 5, played_ms: 15 * MIN, off_plan: 1, requests: 1, taps: 4 });
    expect(summarizeSet(readSetLog({ plan: [] }, []))).toEqual({ played: 0, planned: 0, played_ms: 0, off_plan: 0, requests: 0, taps: 0 });
  });
});

describe("readSnapshot", () => {
  it("reads other writers' track shapes (title / camelot) as snapshots", () => {
    expect(readSnapshot({ spotify_id: "x", title: "Umoya", artist: "Lagos Heat", bpm: 124, camelot: "9A" })).toEqual({
      spotify_id: "x",
      name: "Umoya",
      artist: "Lagos Heat",
      image: null,
      bpm: 124,
      camelot_label: "9A",
      duration_ms: null,
    });
    expect(readSnapshot({ title: "no id" })).toBeNull();
    expect(readSnapshot(null)).toBeNull();
  });
});
