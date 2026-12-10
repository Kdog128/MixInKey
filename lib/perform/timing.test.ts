import { describe, expect, it } from "vitest";
import { initialPerformState, perform, toPerformTrack, type PerformState } from "@/lib/perform/state";
import { BLEND_BARS, blendBars, formatDuration, mixCue, setClock, trackMs } from "@/lib/perform/timing";
import type { SetlistTrack } from "@/lib/setlist";

const MIN = 60_000;
const row = (name: string, bpm: number | null, camelot: string | null, minutes: number | null): SetlistTrack => ({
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
  duration_ms: minutes == null ? 0 : minutes * MIN,
});
const track = (r: SetlistTrack) => toPerformTrack(r, r.name, null);

const SET = [row("A", 120, "8A", 5), row("B", 121, "8A", 4), row("C", 128, "3B", null)];

function started(at: number[]): PerformState {
  let state = initialPerformState(SET);
  for (const t of at) state = perform(state, { type: "next" }, { at: t, newId: () => "id" }).state;
  return state;
}

describe("trackMs", () => {
  it("uses the planned length, or the planner's 6-minute estimate", () => {
    expect(trackMs({ duration_ms: 240_000 })).toBe(240_000);
    expect(trackMs({ duration_ms: 0 })).toBe(6 * MIN);
    expect(trackMs({})).toBe(6 * MIN);
  });
});

describe("setClock", () => {
  it("before the set: the whole plan remains", () => {
    expect(setClock(initialPerformState(SET), 0)).toEqual({ elapsedMs: 0, remainingMs: 15 * MIN, totalMs: 15 * MIN, progress: 0, trackElapsedMs: 0 });
  });

  it("counts played tracks as they played and the rest as planned", () => {
    // A played 6 minutes (1 over plan), B has played 1 of its 4.
    const clock = setClock(started([0, 6 * MIN]), 7 * MIN);
    expect(clock).toMatchObject({ elapsedMs: 7 * MIN, trackElapsedMs: MIN, remainingMs: 3 * MIN + 6 * MIN, totalMs: 16 * MIN });
    expect(clock.progress).toBeCloseTo(7 / 16);
  });

  it("an overrunning track adds nothing to the remaining time; an ended set has none", () => {
    expect(setClock(started([0]), 9 * MIN).remainingMs).toBe(10 * MIN);
    const ended = perform(started([0, MIN]), { type: "end" }, { at: 3 * MIN, newId: () => "e" }).state;
    expect(setClock(ended, 60 * MIN)).toMatchObject({ elapsedMs: 3 * MIN, remainingMs: 0, progress: 1 });
  });
});

describe("mix cue", () => {
  it("blends longer the easier the transition: bars by mix badge tone", () => {
    expect(blendBars(SET[0], SET[1])).toBe(BLEND_BARS.good); // Smooth Mix
    expect(blendBars(SET[1], SET[2])).toBe(BLEND_BARS.hard); // +7 BPM, keys clash
    expect(blendBars(SET[0], row("X", null, null, 5))).toBe(BLEND_BARS.unknown);
    expect(blendBars(SET[0], null)).toBe(0);
  });

  it("waits, then says mix now, then counts the overrun", () => {
    const [a, b] = [track(SET[0]), track(SET[1])];
    // 32 bars at 120 BPM = 64 s before the end of a 5-minute track.
    const wait = mixCue(a, b, 2 * MIN);
    expect(wait).toMatchObject({ state: "wait", ms: 3 * MIN - 64_000, cueAtMs: 5 * MIN - 64_000, durationMs: 5 * MIN, bars: 32 });
    expect(mixCue(a, b, 4.5 * MIN)).toMatchObject({ state: "mix", ms: 0.5 * MIN });
    expect(mixCue(a, b, 5.25 * MIN)).toMatchObject({ state: "over", ms: 0.25 * MIN });
    expect(mixCue(a, null, MIN)).toMatchObject({ state: "end", ms: 4 * MIN });
  });

  it("never blends over more than 40% of a short track", () => {
    const short = track(row("S", 60, "8A", 1));
    expect(mixCue(short, track(SET[0]), 0).cueAtMs).toBe(0.6 * MIN);
  });

  it("counts the bars a shortened blend really has", () => {
    // A 2-minute radio edit at 120 BPM (2 s bars) into a Smooth Mix: 32 bars would be 64 s, but the blend stops at 48 s.
    const [edit, into] = [track(row("Radio edit", 120, "8A", 2)), track(row("Into", 120, "8A", 5))];
    expect(blendBars(edit, into)).toBe(32);
    expect(mixCue(edit, into, 0)).toMatchObject({ cueAtMs: 72_000, bars: 24 });
    // Uncapped, it's the badge's count.
    expect(mixCue(track(row("Full", 120, "8A", 5)), into, 0).bars).toBe(32);
  });
});

describe("formatDuration", () => {
  it("minutes and seconds, hours when needed, never negative", () => {
    expect(formatDuration(65_400)).toBe("1:05");
    expect(formatDuration(3_723_000)).toBe("1:02:03");
    expect(formatDuration(-5)).toBe("0:00");
  });
});
