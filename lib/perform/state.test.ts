import { describe, expect, it } from "vitest";
import { initialPerformState, perform, playingIndex, runningOrderMark, toPerformTrack, upNextIndex, type PerformAction, type PerformState } from "@/lib/perform/state";
import type { SetlistTrack } from "@/lib/setlist";

const row = (name: string, bpm = 124, camelot = "8A"): SetlistTrack => ({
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

const SET = ["A", "B", "C", "D", "E"].map((n) => row(n));

/** Runs steps one second apart; returns the final state and every event. */
function run(actions: PerformAction[], state = initialPerformState(SET), source?: "manual" | "controller") {
  let ids = 0;
  const events = [];
  let at = 1_000_000;
  for (const action of actions) {
    at += 1000;
    const result = perform(state, action, { at, newId: () => `e${++ids}`, source });
    state = result.state;
    events.push(...result.events);
  }
  return { state, events };
}

const names = (state: PerformState) => state.order.map((t) => t.name).join("");

describe("perform state", () => {
  it("starts with nothing playing and the first track up next", () => {
    const state = initialPerformState(SET);
    expect(playingIndex(state)).toBeNull();
    expect(upNextIndex(state)).toBe(0);
    expect(state.order.map((t) => t.key)).toEqual(["plan-0", "plan-1", "plan-2", "plan-3", "plan-4"]);
  });

  it("next starts the set (logging the session start) and then advances", () => {
    const { state, events } = run([{ type: "next" }, { type: "next" }]);
    expect(playingIndex(state)).toBe(1);
    expect(state.starts).toEqual([1_001_000, 1_002_000]);
    expect(events.map((e) => [e.type, e.position, e.from_position])).toEqual([
      ["session_started", null, null],
      ["track_started", 0, null],
      ["track_started", 1, 0],
    ]);
    expect(events[1]).toMatchObject({ id: "e2", at: 1_001_000, source: "manual", spotify_id: "id-A", track: { name: "A", bpm: 124, camelot_label: "8A", duration_ms: 300_000 } });
    expect(events[0].payload).toEqual({ tracks: 5 });
  });

  it("marks the running order Playing / Next only while the set is going", () => {
    const going = run([{ type: "next" }, { type: "next" }]).state;
    expect(going.order.map((_, i) => runningOrderMark(going, i))).toEqual(["Played", "Playing", "Next", null, null]);
    const ended = perform(going, { type: "end" }, { at: 2e6, newId: () => "x" }).state;
    expect(ended.endedAt).not.toBeNull();
    // An ended set has played what it played; nothing is playing or next.
    expect(ended.order.map((_, i) => runningOrderMark(ended, i))).toEqual(["Played", "Played", null, null, null]);
  });

  it("next on the last track does nothing", () => {
    const five = run(Array(5).fill({ type: "next" }));
    const sixth = perform(five.state, { type: "next" }, { at: 2e6, newId: () => "x" });
    expect(sixth.state).toBe(five.state);
    expect(sixth.events).toEqual([]);
    expect(upNextIndex(five.state)).toBeNull();
  });

  it("back undoes the last advance: the previous track plays on from when it started", () => {
    const { state, events } = run([{ type: "next" }, { type: "next" }, { type: "next" }, { type: "back" }]);
    expect(playingIndex(state)).toBe(1);
    expect(state.starts).toEqual([1_001_000, 1_002_000]);
    expect(events.at(-1)).toMatchObject({ type: "back", position: 1, from_position: 2, track: { name: "B" } });
    expect(run([{ type: "next" }, { type: "back" }]).events.map((e) => e.type)).toEqual(["session_started", "track_started"]);
  });

  it("swap trades up next with the track after it", () => {
    const { state, events } = run([{ type: "next" }, { type: "swap" }]);
    expect(names(state)).toBe("ACBDE");
    expect(events.at(-1)).toMatchObject({ type: "swapped", position: 1, from_position: 2, track: { name: "C" }, payload: { displaced: { name: "B" } } });
    // Before the set starts the first two trade places.
    expect(names(run([{ type: "swap" }]).state)).toBe("BACDE");
    // With one track left there is nothing to swap with.
    const end = run([...Array(4).fill({ type: "next" }), { type: "swap" }]);
    expect(end.events.filter((e) => e.type === "swapped")).toEqual([]);
  });

  it("play_next brings a later track up next; earlier positions are refused", () => {
    const { state, events } = run([{ type: "next" }, { type: "play_next", position: 4 }]);
    expect(names(state)).toBe("AEBCD");
    expect(events.at(-1)).toMatchObject({ type: "swapped", position: 1, from_position: 4, payload: { displaced: { name: "B" } } });
    expect(run([{ type: "next" }, { type: "next" }, { type: "play_next", position: 1 }]).events.at(-1)?.type).toBe("track_started");
  });

  it("skip takes up next out of the set", () => {
    const { state, events } = run([{ type: "next" }, { type: "skip" }, { type: "next" }]);
    expect(names(state)).toBe("ACDE");
    expect(state.skipped.map((t) => t.name)).toEqual(["B"]);
    expect(events.slice(-2).map((e) => [e.type, e.position, e.track?.name])).toEqual([
      ["skipped", 1, "B"],
      ["track_started", 1, "C"],
    ]);
  });

  it("go_to forward skips what's in between; backward is back; from the controller it carries deck and confidence", () => {
    const start = run([{ type: "next" }]).state;
    const jumped = perform(start, { type: "go_to", position: 3 }, { at: 5e6, newId: () => "j", source: "controller", deck: 2, confidence: 0.8 });
    expect(names(jumped.state)).toBe("ADE");
    expect(playingIndex(jumped.state)).toBe(1);
    expect(jumped.events.map((e) => [e.type, e.position, e.track?.name, e.source, e.deck, e.confidence])).toEqual([
      ["skipped", 1, "B", "controller", 2, 0.8],
      ["skipped", 1, "C", "controller", 2, 0.8],
      ["track_started", 1, "D", "controller", 2, 0.8],
    ]);
    const back = perform(run([{ type: "next" }, { type: "next" }, { type: "next" }]).state, { type: "go_to", position: 0 }, { at: 6e6, newId: () => "b" });
    expect(playingIndex(back.state)).toBe(0);
    expect(back.events.map((e) => e.type)).toEqual(["back"]);
    // Before the set: going to 2 skips the first two and starts there.
    const cold = run([{ type: "go_to", position: 2 }]);
    expect(cold.events.map((e) => e.type)).toEqual(["skipped", "skipped", "session_started", "track_started"]);
    expect(names(cold.state)).toBe("CDE");
    // The playing position and positions past the end change nothing.
    expect(perform(start, { type: "go_to", position: 0 }, { at: 1, newId: () => "n" }).events).toEqual([]);
    expect(perform(start, { type: "go_to", position: 9 }, { at: 1, newId: () => "n" }).events).toEqual([]);
  });

  it("off_plan puts a pick in as up next (only once the set has started)", () => {
    const pick = toPerformTrack(row("X", 125, "9A"), "off-1", { source: "pool", reason: "Fits the brief" });
    expect(run([{ type: "off_plan", track: pick }]).events).toEqual([]);
    const { state, events } = run([{ type: "next" }, { type: "off_plan", track: pick }, { type: "next" }]);
    expect(names(state)).toBe("AXBCDE");
    expect(events.slice(-2).map((e) => [e.type, e.position, e.track?.name, e.payload])).toEqual([
      ["off_plan", 1, "X", { reason: "Fits the brief", off_plan: "pool" }],
      ["track_started", 1, "X", { off_plan: "pool" }],
    ]);
  });

  it("end closes the set with a summary, and nothing changes after it", () => {
    const pick = toPerformTrack(row("X"), "off-1", { source: "bench", reason: null });
    const { state, events } = run([{ type: "next" }, { type: "skip" }, { type: "off_plan", track: pick }, { type: "next" }, { type: "end" }, { type: "next" }]);
    expect(state.endedAt).toBe(1_005_000);
    expect(events.at(-1)).toMatchObject({ type: "session_ended", payload: { played: 2, skipped: 1, off_plan: 1, unplayed: 3 } });
    expect(run([{ type: "end" }]).events).toEqual([]);
  });

  it("keeps the played tracks at the front of the order through every step", () => {
    const pick = toPerformTrack(row("X"), "off-1", { source: "recs", reason: null });
    const { state } = run([{ type: "next" }, { type: "swap" }, { type: "next" }, { type: "off_plan", track: pick }, { type: "skip" }, { type: "play_next", position: 4 }, { type: "next" }, { type: "back" }, { type: "next" }]);
    expect(state.order.slice(0, state.starts.length).map((t) => t.name)).toEqual(["A", "C", "E"]);
    expect(names(state)).toBe("ACEBD");
  });
});

describe("perform state: guest requests", () => {
  const request = (name: string, bpm: number, camelot: string) => ({ ...toPerformTrack(row(name, bpm, camelot), `request-${name}`), request: { id: `req-${name}`, guest: "Sam" } });

  it("slots an accepted request at its position and logs request_accepted with the request id, score and guest", () => {
    const { state, events } = run([{ type: "next" }, { type: "next" }, { type: "request", track: request("R", 125, "8A"), position: 3, score: 88 }]);
    expect(names(state)).toBe("ABCRDE");
    expect(events.at(-1)).toMatchObject({ type: "request_accepted", position: 3, spotify_id: "id-R", payload: { request_id: "req-R", score: 88, guest: "Sam" } });
  });

  it("never puts a request before up next or past the end, and needs the set running", () => {
    expect(names(run([{ type: "next" }, { type: "next" }, { type: "request", track: request("R", 125, "8A"), position: 0, score: null }]).state)).toBe("ABRCDE");
    expect(names(run([{ type: "next" }, { type: "request", track: request("R", 125, "8A"), position: 99, score: null }]).state)).toBe("ABCDER");
    expect(run([{ type: "request", track: request("R", 125, "8A"), position: 1, score: null }]).events).toEqual([]);
  });

  it("tags the request's own track_started and counts played requests at the end", () => {
    const { events } = run([{ type: "next" }, { type: "request", track: request("R", 125, "8A"), position: 1, score: 90 }, { type: "next" }, { type: "end" }]);
    expect(events.find((e) => e.type === "track_started" && e.spotify_id === "id-R")).toMatchObject({ payload: { request_id: "req-R" } });
    expect(events.at(-1)).toMatchObject({ type: "session_ended", payload: { played: 2, requests: 1 } });
  });
});

describe("perform state: queue (Chill mode)", () => {
  it("appends a track at the end and logs queued with its source and reason, once the set runs", () => {
    const rec = toPerformTrack(row("Q", 125, "9A"), "rec:Q", { source: "recs", reason: "Similar" });
    const { state, events } = run([{ type: "next" }, { type: "queue", track: rec }]);
    expect(names(state)).toBe("ABCDEQ");
    expect(events.at(-1)).toMatchObject({ type: "queued", position: 5, spotify_id: "id-Q", payload: { reason: "Similar", off_plan: "recs" } });
    expect(run([{ type: "queue", track: rec }]).events).toEqual([]);
  });
});
