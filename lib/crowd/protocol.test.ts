import { describe, expect, it } from "vitest";
import { PHASE_COLORS } from "@/lib/arc-colors";
import {
  connectedScreens,
  crowdChannelName,
  crowdLink,
  crowdState,
  djLink,
  INITIAL_CROWD_LINK,
  SERVER_DJ,
  LOST_MS,
  parseCrowdMessage,
  parseCrowdState,
  pollDelay,
  REMOTE_LOST_MS,
  type CrowdLink,
  type CrowdMessage,
  type CrowdState,
  type DjLink,
} from "@/lib/crowd/protocol";
import { initialPerformState, perform, type PerformState } from "@/lib/perform/state";
import type { SetlistTrack } from "@/lib/setlist";
import { DEFAULT_VISUALIZER } from "@/lib/visualizer/settings";

const MIN = 60_000;
const row = (name: string, bpm: number, camelot: string): SetlistTrack => ({
  spotify_id: `id-${name}`,
  position: 0,
  name,
  artist: `${name} artist`,
  album: "",
  image: `https://covers.test/${name}.jpg`,
  bpm,
  original_bpm: bpm,
  musical_key: null,
  camelot_label: camelot,
  duration_ms: 5 * MIN,
});

const SET = [row("W1", 120, "8A"), row("W2", 123, "9A"), row("P1", 130, "4A"), row("P2", 131, "5A"), row("D1", 124, "8A")];

function playing(minutes: number[]): PerformState {
  let state = initialPerformState(SET);
  for (const m of minutes) state = perform(state, { type: "next" }, { at: m * MIN, newId: () => "id" }).state;
  return state;
}

const clock = { bpm: 130, origin: 10 * MIN };
const options = { rev: 3, showTrack: true, clock, visuals: { ...DEFAULT_VISUALIZER, deviceId: "my-mic" } };

describe("crowdState", () => {
  it("carries now playing, the key, the beat, the energy and the arc colours", () => {
    const state = crowdState(playing([0, 5, 10]), 12 * MIN, options);
    expect(state.track).toEqual({ name: "P1", artist: "P1 artist", image: "https://covers.test/P1.jpg", bpm: 130, camelot: "4A" });
    expect(state.camelot).toBe("4A");
    expect(state.clock).toEqual(clock);
    expect(state.phase).toBe("peak");
    expect(state.energy).toBeCloseTo(10 / 11);
    expect(state.arc).toHaveLength(5);
    expect(state.arc[2].color).toBe(PHASE_COLORS.peak);
    expect(state.arc[0].from).toBe(0);
    expect(state.arc[4].to).toBeCloseTo(1);
    expect(state.here).toBeCloseTo(12 / 25);
    expect(state.live).toBe(true);
    expect(state.rev).toBe(3);
  });

  it("hides the track when the DJ doesn't show it, but the ring still knows the key; never sends the input device", () => {
    const state = crowdState(playing([0]), MIN, { ...options, showTrack: false });
    expect(state.track).toBeNull();
    expect(state.camelot).toBe("8A");
    expect(state.visuals).toEqual({ preset: "wheel", source: "clock", safe: true });
    expect(state.preview).toBeNull();
    expect(JSON.stringify(state)).not.toContain("my-mic");
  });

  it("names the preview only while the source is preview playback (it is audible then anyway)", () => {
    const state = crowdState(playing([0]), MIN, { ...options, showTrack: false, visuals: { ...options.visuals, source: "preview" } });
    expect(state.preview).toEqual({ id: "id-W1", title: "W1", artist: "W1 artist", duration_ms: 5 * MIN });
    expect(parseCrowdState(JSON.parse(JSON.stringify(state)))?.preview).toEqual(state.preview);
  });

  it("before the set and after it, nothing plays and the beat is off", () => {
    const before = crowdState(initialPerformState(SET), 0, options);
    expect(before.track).toBeNull();
    expect(before.clock).toBeNull();
    expect(before.live).toBe(false);
    const ended = perform(playing([0, 5]), { type: "end" }, { at: 7 * MIN, newId: () => "id" }).state;
    expect(crowdState(ended, 8 * MIN, options).live).toBe(false);
  });

  it("round-trips through JSON and rejects junk", () => {
    const state = crowdState(playing([0, 5]), 6 * MIN, options);
    expect(parseCrowdState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(parseCrowdState({ rev: "1" })).toBeNull();
    expect(parseCrowdState(null)).toBeNull();
    const sloppy = parseCrowdState({ ...state, clock: { bpm: "fast" }, phase: "party", visuals: { preset: "laser", safe: 0 } });
    expect(sloppy?.clock).toBeNull();
    expect(sloppy?.phase).toBe("building");
    expect(sloppy?.visuals.safe).toBe(true);
  });
});

describe("messages", () => {
  it("parses the four message types and nothing else", () => {
    const state = crowdState(playing([0]), MIN, options);
    expect(parseCrowdMessage({ type: "hello", from: "crowd", id: "c1", at: 1 })).toEqual({ type: "hello", from: "crowd", id: "c1", at: 1 });
    expect(parseCrowdMessage({ type: "state", from: "dj", id: "d1", at: 1, state })?.type).toBe("state");
    expect(parseCrowdMessage({ type: "state", from: "crowd", id: "c1", at: 1, state })).toBeNull();
    expect(parseCrowdMessage({ type: "state", from: "dj", id: "d1", at: 1, state: {} })).toBeNull();
    expect(parseCrowdMessage({ type: "shout", from: "dj", id: "d1", at: 1 })).toBeNull();
    expect(parseCrowdMessage({ type: "hello", from: "dj", id: 7, at: 1 })).toBeNull();
    expect(parseCrowdMessage("hello")).toBeNull();
  });

  it("names the channel after the set's link", () => {
    expect(crowdChannelName("gig:abc")).toBe("mixinkey-crowd:gig:abc");
  });
});

describe("the crowd screen's link", () => {
  const S = (rev: number): CrowdState => crowdState(playing([0]), MIN, { ...options, rev });
  const msg = (m: Partial<CrowdMessage> & Pick<CrowdMessage, "type">): CrowdMessage => ({ from: "dj", id: "dj-1", at: 0, ...m }) as CrowdMessage;
  const run = (events: Parameters<typeof crowdLink>[1][], from: CrowdLink = INITIAL_CROWD_LINK) => events.reduce(crowdLink, from);

  it("waits, connects on the DJ's state, keeps the newest state and ignores other crowd screens", () => {
    let link = run([{ type: "tick", at: 0 }]);
    expect(link.status).toBe("waiting");
    link = run([{ type: "message", message: msg({ type: "state", state: S(2) }), at: 100 }], link);
    expect(link).toMatchObject({ status: "connected", dj: "dj-1", seenAt: 100 });
    expect(link.state?.rev).toBe(2);
    link = run([{ type: "message", message: msg({ type: "state", state: S(1) }), at: 200 }], link);
    expect(link.state?.rev).toBe(2);
    expect(run([{ type: "message", message: { type: "hello", from: "crowd", id: "c2", at: 0 }, at: 300 }], link)).toBe(link);
  });

  it("is lost after silence, connected again on a heartbeat, closed on the DJ's bye, back on its hello", () => {
    let link = run([{ type: "message", message: msg({ type: "state", state: S(1) }), at: 0 }]);
    link = run([{ type: "tick", at: LOST_MS - 1 }], link);
    expect(link.status).toBe("connected");
    // Through the server the heartbeat is slower: the same silence is still connected.
    expect(run([{ type: "tick", at: LOST_MS + 1, lostMs: REMOTE_LOST_MS }], link).status).toBe("connected");
    link = run([{ type: "tick", at: LOST_MS + 1 }], link);
    expect(link.status).toBe("lost");
    // The last state stays on screen while lost or closed.
    expect(link.state?.rev).toBe(1);
    link = run([{ type: "message", message: msg({ type: "heartbeat" }), at: LOST_MS + 500 }], link);
    expect(link.status).toBe("connected");
    link = run([{ type: "message", message: msg({ type: "bye" }), at: LOST_MS + 600 }], link);
    expect(link.status).toBe("closed");
    expect(link.state?.rev).toBe(1);
    // Another window's bye isn't ours.
    expect(run([{ type: "message", message: msg({ type: "bye", id: "dj-9" }), at: 0 }], { ...link, status: "connected" }).status).toBe("connected");
    // A reloaded DJ screen is a new id: its state replaces ours whatever its rev.
    link = run([{ type: "message", message: msg({ type: "state", id: "dj-2", state: S(0) }), at: LOST_MS + 900 }], link);
    expect(link).toMatchObject({ status: "connected", dj: "dj-2" });
    expect(link.state?.rev).toBe(0);
  });

  it("on another device, takes what the server serves even when the DJ reloaded and its rev started again", () => {
    const viaServer = (state: CrowdState, at: number) => ({ type: "message" as const, message: msg({ type: "state", id: SERVER_DJ, state }), at });
    let link = run([viaServer(S(480), 0)]);
    // The DJ reloads Perform mode: its counter restarts, and the server now holds only the new screen's snapshots.
    link = run([viaServer(S(1), 10_000)], link);
    expect(link.state?.rev).toBe(1);
    link = run([viaServer(S(2), 20_000)], link);
    expect(link).toMatchObject({ status: "connected", dj: SERVER_DJ });
    expect(link.state?.rev).toBe(2);
  });

  it("on another device, a slow poll that lands after a newer one doesn't roll the screen back", () => {
    const viaServer = (state: CrowdState, at: number) => ({ type: "message" as const, message: msg({ type: "state", id: SERVER_DJ, state }), at });
    // Each answer's `at` is when the DJ published that snapshot; the second answer is about an earlier moment.
    const link = run([viaServer(S(5), 20_000), viaServer(S(4), 15_000)]);
    expect(link.state?.rev).toBe(5);
    expect(link.seenAt).toBe(20_000);
  });
});

describe("the DJ screen's link", () => {
  const crowd = (type: CrowdMessage["type"], id: string): CrowdMessage => ({ type, from: "crowd", id, at: 0 }) as CrowdMessage;

  it("counts crowd screens by heartbeat, forgets them on bye or silence", () => {
    let link: DjLink = {};
    link = djLink(link, { type: "message", message: crowd("hello", "c1"), at: 0 });
    link = djLink(link, { type: "message", message: crowd("heartbeat", "c2"), at: 1000 });
    expect(connectedScreens(link, 1000)).toBe(2);
    link = djLink(link, { type: "message", message: crowd("bye", "c1"), at: 1500 });
    expect(connectedScreens(link, 1500)).toBe(1);
    expect(connectedScreens(link, 1000 + LOST_MS + 1)).toBe(0);
    link = djLink(link, { type: "tick", at: 1000 + LOST_MS + 1 });
    expect(link).toEqual({});
    // DJ messages (another DJ tab) don't count as screens.
    expect(djLink(link, { type: "message", message: { type: "hello", from: "dj", id: "d", at: 0 }, at: 0 })).toBe(link);
    expect(djLink(link, { type: "message", message: crowd("bye", "never-seen"), at: 0 })).toBe(link);
  });
});

describe("pollDelay", () => {
  const mid = () => 0.5;
  it("polls every 3 s, every 20 s with Realtime, and backs off to 30 s on errors", () => {
    expect(pollDelay(0, { random: mid })).toBe(3000);
    expect(pollDelay(0, { realtime: true, random: mid })).toBe(20_000);
    expect(pollDelay(1, { random: mid })).toBe(6000);
    expect(pollDelay(2, { random: mid })).toBe(12_000);
    expect(pollDelay(9, { random: mid })).toBe(30_000);
    expect(pollDelay(0, { random: () => 0 })).toBe(2700);
    expect(pollDelay(0, { random: () => 1 })).toBe(3300);
  });
});
