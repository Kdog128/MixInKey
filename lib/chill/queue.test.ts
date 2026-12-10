import { describe, expect, it } from "vitest";
import { chillTrack, fitsNow, playedIds, queuedCount, refill, ROLLING_AHEAD } from "@/lib/chill/queue";
import { mixBadge } from "@/lib/mix-badges";
import { initialPerformState, perform, requestStep, type PerformState } from "@/lib/perform/state";
import { scoreRequest } from "@/lib/requests/score";
import type { FitCandidate } from "@/lib/plan/fits";
import type { SetlistTrack } from "@/lib/setlist";

const row = (name: string, bpm: number, camelot: string): SetlistTrack => ({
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

const fit = (name: string, bpm: number, camelot: string, source: FitCandidate["source"] = "pool"): FitCandidate => ({
  spotify_id: `id-${name}`,
  title: name,
  artist: `${name} artist`,
  artwork_url: null,
  bpm,
  camelot,
  duration_ms: 30_000,
  source,
  reason: `${name} fits`,
});

let ids = 0;
const ctx = (at = 1_000) => ({ at, newId: () => `e${++ids}` });

function playing(tracks: SetlistTrack[], nexts = 1): PerformState {
  let state = initialPerformState(tracks);
  for (let i = 0; i < nexts; i++) state = perform(state, { type: "next" }, ctx()).state;
  return state;
}

const names = (state: PerformState) => state.order.map((t) => t.name).join(" ");

// A wheel walk from 8A at 124: 8A/9A/8B blend, 2B clashes, 140 is too fast.
const CANDIDATES = [fit("nine", 125, "9A"), fit("clash", 124, "2B"), fit("fast", 140, "8A"), fit("same", 124, "8A", "bench"), fit("ten", 126, "10A"), fit("eleven", 127, "11A", "recs")];

describe("chill queue", () => {
  it("counts what's still to come after now playing", () => {
    expect(queuedCount(initialPerformState([row("a", 124, "8A"), row("b", 124, "8A")]))).toBe(2);
    expect(queuedCount(playing([row("a", 124, "8A"), row("b", 124, "8A")]))).toBe(1);
    expect(queuedCount(playing([row("a", 124, "8A"), row("b", 124, "8A")], 2))).toBe(0);
  });

  it("ranks what fits now playing: Perfect Match first, no Hard Transitions, nothing already in the session", () => {
    const state = playing([row("a", 124, "8A"), row("same", 124, "8A")]);
    const picks = fitsNow(state, CANDIDATES).map((p) => p.track.title);
    expect(picks[0]).toBe("nine");
    expect(picks).not.toContain("same");
    expect(picks).not.toContain("clash");
    expect(picks).not.toContain("fast");
    expect(fitsNow(initialPerformState([row("a", 124, "8A")]), CANDIDATES)).toEqual([]);
  });

  it("leaves out iced tracks", () => {
    const state = playing([row("a", 124, "8A")]);
    expect(fitsNow(state, CANDIDATES, { feedback: { "id-nine": "ice" } }).map((p) => p.track.title)).not.toContain("nine");
  });

  it("refills to ROLLING_AHEAD queued tracks, each chained from the one before, logged as queued (source auto)", () => {
    const state = playing([row("a", 124, "8A")]);
    const { state: next, events } = refill(state, CANDIDATES, ctx());
    expect(queuedCount(next)).toBe(ROLLING_AHEAD);
    expect(names(next)).toBe("a same nine ten");
    for (let i = 1; i < next.order.length; i++) expect(mixBadge(next.order[i - 1], next.order[i])?.tone).not.toBe("hard");
    expect(events.map((e) => [e.type, e.source, e.position])).toEqual([
      ["queued", "auto", 1],
      ["queued", "auto", 2],
      ["queued", "auto", 3],
    ]);
    expect(events[0].payload).toMatchObject({ reason: "same fits", off_plan: "bench" });
  });

  it("does nothing while the queue is full, before the session starts or after it ends", () => {
    const full = playing([row("a", 124, "8A"), row("b", 124, "8A"), row("c", 124, "8A"), row("d", 124, "8A")]);
    expect(refill(full, CANDIDATES, ctx()).events).toEqual([]);
    expect(refill(initialPerformState([row("a", 124, "8A")]), CANDIDATES, ctx()).events).toEqual([]);
    const ended = perform(playing([row("a", 124, "8A")]), { type: "end" }, ctx()).state;
    expect(refill(ended, CANDIDATES, ctx()).events).toEqual([]);
  });

  it("stops when nothing fits, and never queues a track twice or one that was skipped", () => {
    let state = playing([row("a", 124, "8A"), row("nine", 125, "9A"), row("b", 124, "8A")]);
    state = perform(state, { type: "skip" }, ctx()).state; // "nine" leaves the set
    expect(playedIds(state)).toContain("id-nine");
    const { state: next } = refill(state, [fit("nine", 125, "9A"), fit("same", 124, "8A")], ctx());
    expect(names(next)).toBe("a b same");
    expect(refill(playing([row("a", 124, "8A")]), [fit("clash", 124, "2B")], ctx()).events).toEqual([]);
  });

  it("makes a queue entry from a candidate with its source and reason", () => {
    expect(chillTrack(fit("nine", 125, "9A", "recs"))).toMatchObject({ key: "rec:id-nine", spotify_id: "id-nine", name: "nine", bpm: 125, camelot_label: "9A", off_plan: { source: "recs", reason: "nine fits" } });
  });
});

describe("chill queue: guest requests", () => {
  // What Chill mode does on Accept: the request queue's score, then the shared request step.
  const accept = (state: PerformState, r: ReturnType<typeof request>) => requestStep(r, scoreRequest(state.order, state.starts.length, r.track));
  const request = (name: string, bpm: number, camelot: string) => ({
    id: `req-${name}`,
    guest_name: "Sam",
    track: { ...row(name, bpm, camelot), preview_url: null },
  });

  it("slots an accepted request at its best place in the queue and logs request_accepted with its score", () => {
    // Playing 8A; queued: 8A, then a jump to 11A, then 11A. An 11A request blends best next to its own key.
    const state = playing([row("a", 124, "8A"), row("b", 124, "8A"), row("c", 126, "11A"), row("d", 126, "11A")]);
    const step = accept(state, request("r", 126, "11A"));
    expect(step).toMatchObject({ type: "request", position: 2, track: { key: "request:req-r", request: { id: "req-r", guest: "Sam" }, spotify_id: "id-r" } });
    expect(step.score).toBeGreaterThan(0);
    const { state: next, events } = perform(state, step, ctx());
    expect(names(next)).toBe("a b r c d");
    expect(events[0]).toMatchObject({ type: "request_accepted", position: 2, payload: { request_id: "req-r", guest: "Sam", score: step.score } });
  });

  it("puts a request that blends with now playing up next", () => {
    const state = playing([row("a", 124, "8A"), row("b", 130, "3B")]);
    expect(accept(state, request("r", 124, "8A")).position).toBe(1);
  });
});
