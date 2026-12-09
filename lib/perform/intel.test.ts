import { describe, expect, it } from "vitest";
import { PHASE_COLORS } from "@/lib/arc-colors";
import { liveFatigue, setPeak, setTimeline } from "@/lib/perform/intel";
import { initialPerformState, perform, type PerformState } from "@/lib/perform/state";
import { DEFAULT_THRESHOLDS } from "@/lib/plan/pacing";
import type { SetlistTrack } from "@/lib/setlist";

const MIN = 60_000;
const row = (name: string, bpm: number, camelot: string, minutes = 5): SetlistTrack => ({
  spotify_id: `id-${name}`,
  position: 0,
  name,
  artist: "",
  album: "",
  image: null,
  bpm,
  original_bpm: bpm,
  musical_key: null,
  camelot_label: camelot,
  duration_ms: minutes * MIN,
});

/** Warm-up 120–123, a peak at 130–131, a comedown. */
const SET = [
  row("W1", 120, "8A"),
  row("W2", 121, "9A"),
  row("W3", 123, "10A"),
  row("P1", 130, "4A"),
  row("P2", 131, "5A"),
  row("P3", 131, "6A"),
  row("P4", 130, "7A"),
  row("D1", 124, "8A"),
];

/** Plays the first `starts.length` tracks, starting at the given minutes. */
function playing(minutes: number[], tracks = SET): PerformState {
  let state = initialPerformState(tracks);
  for (const m of minutes) state = perform(state, { type: "next" }, { at: m * MIN, newId: () => "id" }).state;
  return state;
}

describe("setTimeline", () => {
  it("lays the plan out in time with the colour language before the set starts", () => {
    const timeline = setTimeline(initialPerformState(SET), 0);
    expect(timeline.tracks.map((t) => t.phase)).toEqual(["building", "building", "building", "peak", "peak", "peak", "peak", "comedown"]);
    expect(timeline.tracks[3]).toMatchObject({ startMs: 15 * MIN, endMs: 20 * MIN, color: PHASE_COLORS.peak });
    expect(timeline).toMatchObject({ totalMs: 40 * MIN, nowMs: 0, here: 0 });
  });

  it("uses real start times for played tracks and marks where we are", () => {
    // W1 ran 7 minutes, W2 started at 7 and is 2 minutes in.
    const timeline = setTimeline(playing([0, 7]), 9 * MIN);
    expect(timeline.tracks[0]).toMatchObject({ startMs: 0, endMs: 7 * MIN });
    expect(timeline.tracks[1]).toMatchObject({ startMs: 7 * MIN, endMs: 12 * MIN });
    expect(timeline.tracks[2].startMs).toBe(12 * MIN);
    expect(timeline.totalMs).toBe(42 * MIN);
    expect(timeline.here).toBeCloseTo(9 / 42);
  });

  it("stretches an overrunning track to now, and stops at the end when the set ends", () => {
    expect(setTimeline(playing([0]), 8 * MIN).tracks[0].endMs).toBe(8 * MIN);
    const ended = perform(playing([0, 5]), { type: "end" }, { at: 8 * MIN, newId: () => "e" }).state;
    expect(setTimeline(ended, 99 * MIN)).toMatchObject({ totalMs: 8 * MIN, nowMs: 8 * MIN, here: 1 });
  });
});

describe("setPeak", () => {
  it("counts down to the first peak track, is 0 during the peak and null after it", () => {
    expect(setPeak(playing([0]), 2 * MIN)).toEqual({ phase: "building", peakInMs: 13 * MIN });
    expect(setPeak(playing([0, 5, 10, 15]), 16 * MIN)).toEqual({ phase: "peak", peakInMs: 0 });
    expect(setPeak(playing([0, 5, 10, 15, 20, 25, 30, 35]), 36 * MIN)).toEqual({ phase: "comedown", peakInMs: null });
    expect(setPeak(initialPerformState(SET), 0)).toEqual({ phase: null, peakInMs: 15 * MIN });
  });
});

describe("liveFatigue", () => {
  it("flags a peak run that is still going, timed by how long tracks actually played", () => {
    // The peak started at 15 min; 3 peak tracks have played 6 minutes each and the 4th is 1 minute in.
    const state = playing([0, 5, 10, 15, 21, 27, 33]);
    const alerts = liveFatigue(state, 34 * MIN, DEFAULT_THRESHOLDS);
    expect(alerts.map((a) => [a.kind, a.from, a.to, a.title])).toEqual([["set", 3, 6, "19 min at peak"]]);
    expect(alerts[0].contrast?.({ bpm: 122 })).toBe(true);
  });

  it("judges peak energy against the whole set, so a warm-up is never its own peak", () => {
    // 21 minutes of warm-up at 120–123: the played tracks alone would call 122+ the peak.
    expect(liveFatigue(playing([0, 7, 14]), 21 * MIN, DEFAULT_THRESHOLDS).filter((a) => a.kind === "set")).toEqual([]);
  });

  it("only reports runs that reach the playing track, and never time alerts", () => {
    const sameKey = Array.from({ length: 7 }, (_, i) => row(`K${i}`, 120 + (i % 2) * 8, "8A"));
    const state = playing([0, 5, 10, 15, 20, 25], sameKey);
    expect(liveFatigue(state, 27 * MIN, DEFAULT_THRESHOLDS).map((a) => a.kind)).toEqual(["key"]);
    // The same 30-minute run, but a key change is playing now: it's over, so it isn't live.
    const moved = playing([0, 5, 10, 15, 20, 25, 30], [...sameKey.slice(0, 6), row("Far", 124, "2B")]);
    expect(liveFatigue(moved, 31 * MIN, DEFAULT_THRESHOLDS)).toEqual([]);
    expect(liveFatigue(initialPerformState(SET), 0, DEFAULT_THRESHOLDS)).toEqual([]);
  });
});
