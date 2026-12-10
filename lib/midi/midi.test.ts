import { afterEach, describe, expect, it, vi } from "vitest";
import { ddj400 } from "@/lib/midi/ddj-400.fixture";
import { listenToInput, watchPorts } from "@/lib/midi/web-midi";
import {
  DDJ_400,
  LEARN_CONTROLS,
  bindingFromMessage,
  builtInMapping,
  describeBinding,
  emptyLearnedMapping,
  isCompleteMapping,
  learnFrom,
  loadLearnedMapping,
  parseMidi,
  readControl,
  saveLearnedMapping,
  withBinding,
  type ControlEvent,
  type ControllerMapping,
} from "@/lib/midi/mapping";
import {
  OVERRUN_MS,
  applyControl,
  confidenceLabel,
  deckLevel,
  initialMixer,
  readLive,
  type MixerState,
} from "@/lib/midi/mixer";
import {
  applyEvent,
  describePerformEvent,
  initialSync,
  refresh,
  remapSync,
  restartSync,
  setNowPlaying,
  upNext,
  type PerformEvent,
  type SetInfo,
  type SyncState,
} from "@/lib/midi/sync";

const controls = (mapping: ControllerMapping, frames: number[][]) =>
  frames.map((f) => readControl(mapping, parseMidi(f)!)).filter((e): e is ControlEvent => e != null);

describe("parseMidi", () => {
  it("reads notes, note-offs, velocity-0 releases and CCs on every channel", () => {
    expect(parseMidi([0x90, 0x0b, 0x7f])).toEqual({ kind: "note", channel: 0, number: 11, value: 127 });
    expect(parseMidi([0x81, 0x0c, 0x40])).toEqual({ kind: "note", channel: 1, number: 12, value: 0 });
    expect(parseMidi([0x91, 0x0b, 0x00])!.value).toBe(0);
    expect(parseMidi([0xb6, 0x1f, 0x40])).toEqual({ kind: "cc", channel: 6, number: 31, value: 64 });
  });

  it("ignores SysEx, pitch bend and short frames", () => {
    expect(parseMidi([0xf0, 0x00, 0x40, 0x05, 0xf7])).toBeNull();
    expect(parseMidi([0xe0, 0x00, 0x40])).toBeNull();
    expect(parseMidi([0x90, 0x0b])).toBeNull();
  });
});

describe("DDJ-400 mapping", () => {
  it.each([1, 2] as const)("reads deck %i play, cue, load and channel fader", (deck) => {
    expect(controls(DDJ_400, ddj400.play(deck))).toEqual([
      { control: "play", deck, pressed: true },
      { control: "play", deck, pressed: false },
    ]);
    expect(controls(DDJ_400, ddj400.cueDown(deck))).toEqual([{ control: "cue", deck, pressed: true }]);
    expect(controls(DDJ_400, ddj400.load(deck))[0]).toEqual({ control: "load", deck, pressed: true });
    expect(controls(DDJ_400, ddj400.fader(deck, 127))).toEqual([{ control: "fader", deck, value: 1 }]);
  });

  it("reads the crossfader and skips the LSB half of 14-bit faders", () => {
    expect(controls(DDJ_400, ddj400.crossfader(0))).toEqual([{ control: "crossfader", value: 0 }]);
    expect(controls(DDJ_400, [[0xb0, 0x33, 0x55]])).toEqual([]);
  });

  it("leaves shifted buttons unmapped, so SHIFT+PLAY isn't a play press", () => {
    expect(controls(DDJ_400, ddj400.shiftPlay(1))).toEqual([]);
  });

  it("covers every control the inference reads", () => {
    expect(isCompleteMapping(DDJ_400)).toBe(true);
  });

  it("is picked by port name", () => {
    expect(builtInMapping("DDJ-400")).toBe(DDJ_400);
    expect(builtInMapping("PIONEER DDJ-400 MIDI 1")).toBe(DDJ_400);
    expect(builtInMapping("XDJ-XZ")).toBeNull();
  });
});

describe("learn mode", () => {
  it("records a button press and skips its release", () => {
    const down = parseMidi([0x92, 0x10, 0x7f])!;
    const up = parseMidi([0x92, 0x10, 0x00])!;
    expect(bindingFromMessage("play", 1, up)).toBeNull();
    expect(bindingFromMessage("play", 1, down)).toEqual({ control: "play", deck: 1, kind: "note", channel: 2, number: 16 });
    expect(bindingFromMessage("fader", 2, parseMidi([0xb3, 0x07, 0x00])!)).not.toBeNull();
  });

  it("learns a whole note-based controller, press and release, without losing Load", () => {
    // A generic controller: buttons are notes (press 127, release 0), faders and crossfader are CCs.
    const deckChannel = { 1: 0, 2: 1 } as const;
    const button = { play: 11, cue: 12, load: 70 } as const;
    const fader = { 1: 19, 2: 20 } as const;
    let mapping = emptyLearnedMapping("Generic");
    let armed: number | null = 0;
    const send = (frame: number[]) => {
      if (armed == null) return;
      const step = learnFrom(mapping, armed, parseMidi(frame)!);
      if (step) ({ mapping, next: armed } = step);
    };
    for (const deck of [1, 2] as const) {
      for (const control of ["play", "cue", "load"] as const) {
        send([0x90 | deckChannel[deck], button[control], 0x7f]);
        send([0x90 | deckChannel[deck], button[control], 0x00]);
      }
      send([0xb6, fader[deck], 0x50]);
    }
    send([0xb6, 31, 0x40]);
    expect(armed).toBeNull();
    expect(isCompleteMapping(mapping)).toBe(true);
    expect(mapping.bindings.filter((b) => b.control === "load")).toEqual([
      { control: "load", deck: 1, kind: "note", channel: 0, number: 70 },
      { control: "load", deck: 2, kind: "note", channel: 1, number: 70 },
    ]);
    expect(mapping.bindings.find((b) => b.control === "fader" && b.deck === 1)).toMatchObject({ kind: "cc", number: 19 });
  });

  it("never binds a note release, whatever is armed", () => {
    expect(bindingFromMessage("fader", 1, parseMidi([0x90, 70, 0x00])!)).toBeNull();
    expect(bindingFromMessage("crossfader", null, parseMidi([0x80, 70, 0x40])!)).toBeNull();
    expect(bindingFromMessage("fader", 1, parseMidi([0xb6, 19, 0x00])!)).not.toBeNull();
  });

  it("reads a learned note button as pressed at any velocity", () => {
    const mapping = withBinding(emptyLearnedMapping("Pads"), { control: "play", deck: 1, kind: "note", channel: 0, number: 11 });
    expect(readControl(mapping, parseMidi([0x90, 11, 40])!)).toEqual({ control: "play", deck: 1, pressed: true });
    expect(readControl(mapping, parseMidi([0x90, 11, 0])!)).toEqual({ control: "play", deck: 1, pressed: false });
  });

  it("treats a CC button as pressed above half travel", () => {
    const mapping = withBinding(emptyLearnedMapping("X"), {
      control: "cue", deck: 2, kind: "cc", channel: 0, number: 40,
    });
    expect(readControl(mapping, parseMidi([0xb0, 40, 127])!)).toEqual({ control: "cue", deck: 2, pressed: true });
    expect(readControl(mapping, parseMidi([0xb0, 40, 0])!)).toEqual({ control: "cue", deck: 2, pressed: false });
  });

  it("replaces a control's old binding and frees a message bound elsewhere", () => {
    let mapping = emptyLearnedMapping("Generic");
    mapping = withBinding(mapping, { control: "play", deck: 1, kind: "note", channel: 0, number: 1 });
    mapping = withBinding(mapping, { control: "play", deck: 1, kind: "note", channel: 0, number: 2 });
    mapping = withBinding(mapping, { control: "cue", deck: 1, kind: "note", channel: 0, number: 2 });
    expect(mapping.bindings).toEqual([{ control: "cue", deck: 1, kind: "note", channel: 0, number: 2 }]);
  });

  it("is complete only when every control is bound", () => {
    let mapping = emptyLearnedMapping("Generic");
    LEARN_CONTROLS.forEach(({ control, deck }, i) => {
      expect(isCompleteMapping(mapping)).toBe(false);
      mapping = withBinding(mapping, { control, deck, kind: "cc", channel: 0, number: i });
    });
    expect(isCompleteMapping(mapping)).toBe(true);
  });

  it("describes bindings with 1-based channels", () => {
    expect(describeBinding({ kind: "note", channel: 0, number: 11 })).toBe("Note 11 · ch 1");
    expect(describeBinding({ kind: "cc", channel: 6, number: 31 })).toBe("CC 31 · ch 7");
  });

  describe("storage", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("round-trips through localStorage and survives junk", () => {
      const store = new Map<string, string>();
      vi.stubGlobal("window", {});
      vi.stubGlobal("localStorage", {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      });
      expect(loadLearnedMapping()).toBeNull();
      saveLearnedMapping(DDJ_400);
      expect(loadLearnedMapping()).toEqual(DDJ_400);
      store.set("mixinkey-learned-midi-mapping", "{not json");
      expect(loadLearnedMapping()).toBeNull();
    });
  });
});

const run = (state: MixerState, events: ControlEvent[], at = 0) =>
  events.reduce((s, e) => applyControl(s, e, at), state);

describe("mixer transport", () => {
  it("toggles play on press only", () => {
    const playing = run(initialMixer(), controls(DDJ_400, ddj400.play(1)), 5);
    expect(playing.decks[1]).toMatchObject({ playing: true, playingSince: 5 });
    expect(run(playing, controls(DDJ_400, ddj400.play(1))).decks[1].playing).toBe(false);
  });

  it("goes back to the cue and pauses when CUE is pressed during playback", () => {
    const playing = run(initialMixer(), controls(DDJ_400, ddj400.play(1)));
    const cued = run(playing, controls(DDJ_400, [...ddj400.cueDown(1), ...ddj400.cueUp(1)]));
    expect(cued.decks[1]).toMatchObject({ playing: false, cueHeld: false, playingSince: null });
  });

  it("previews while CUE is held and stops on release", () => {
    const held = run(initialMixer(), controls(DDJ_400, ddj400.cueDown(2)));
    expect(deckLevel(held, 2)).toBeGreaterThan(0);
    expect(run(held, controls(DDJ_400, ddj400.cueUp(2))).decks[2]).toMatchObject({ playing: false, cueHeld: false });
  });

  it("keeps playing after CUE is released when PLAY was pressed during the preview", () => {
    const state = run(
      initialMixer(),
      controls(DDJ_400, [...ddj400.cueDown(1), ...ddj400.play(1), ...ddj400.cueUp(1)])
    );
    expect(state.decks[1]).toMatchObject({ playing: true, cueHeld: false, playOnRelease: false });
  });

  it("refuses LOAD on a playing deck, like Rekordbox's load lock", () => {
    const loaded = run(initialMixer(), controls(DDJ_400, ddj400.load(1)));
    expect(loaded.decks[1].loads).toBe(1);
    const playing = run(loaded, controls(DDJ_400, [...ddj400.play(1), ...ddj400.load(1)]));
    expect(playing.decks[1].loads).toBe(1);
  });
});

describe("live deck inference", () => {
  const mixer = (f1: number | null, f2: number | null, x: number | null, play: [boolean, boolean] = [true, true]): MixerState => ({
    decks: {
      1: { ...initialMixer().decks[1], playing: play[0], fader: f1, playingSince: 0 },
      2: { ...initialMixer().decks[2], playing: play[1], fader: f2, playingSince: 0 },
    },
    crossfader: x,
  });

  it("follows the crossfader with a constant-power curve", () => {
    expect(deckLevel(mixer(1, 1, 0), 2)).toBeCloseTo(0);
    expect(deckLevel(mixer(1, 1, 0), 1)).toBeCloseTo(1);
    expect(deckLevel(mixer(1, 1, 0.5), 1)).toBeCloseTo(1);
    expect(deckLevel(mixer(1, 1, 0.5), 2)).toBeCloseTo(1);
    expect(deckLevel(mixer(1, 1, 0.75), 1)).toBeCloseTo(Math.SQRT2 * Math.cos((0.75 * Math.PI) / 2));
  });

  it("is silent when paused and assumes an unread fader is up", () => {
    expect(deckLevel(mixer(1, 1, 0.5, [false, true]), 1)).toBe(0);
    expect(deckLevel(mixer(null, 1, null), 1)).toBe(1);
  });

  it("names the only audible deck with full confidence when every position is known", () => {
    expect(readLive(mixer(1, 0, 0.5), null, 0)).toMatchObject({ deck: 1, mixing: false, confidence: 1 });
    expect(readLive(mixer(0, 0, 0.5), null, 0)).toMatchObject({ deck: null, confidence: 1 });
  });

  it("holds the live deck through a blend until the other is clearly louder", () => {
    expect(readLive(mixer(1, 1, 0.5), 1, 0).deck).toBe(1);
    expect(readLive(mixer(1, 1, 0.5), 2, 0).deck).toBe(2);
    expect(readLive(mixer(0.8, 0.9, 0.5), 1, 0).deck).toBe(1);
    expect(readLive(mixer(0.5, 0.9, 0.5), 1, 0).deck).toBe(2);
  });

  it("is least sure mid-blend and with unknown positions", () => {
    const even = readLive(mixer(1, 1, 0.5), 1, 0);
    expect(even.mixing).toBe(true);
    expect(even.confidence).toBe(0.5);
    expect(readLive(mixer(null, null, null, [true, false]), null, 0).confidence).toBe(0.55);
  });

  it("drops confidence once a deck plays past its track's length", () => {
    const state = mixer(1, 0, 0.5, [true, false]);
    expect(readLive(state, 1, 300_000, { 1: 300_000 }).confidence).toBe(1);
    expect(readLive(state, 1, 300_000 + OVERRUN_MS + 1, { 1: 300_000 }).confidence).toBe(0.35);
  });

  it("labels confidence", () => {
    expect([0.9, 0.75, 0.6, 0.45, 0.3].map(confidenceLabel)).toEqual(["High", "High", "Medium", "Medium", "Low"]);
  });
});

describe("set sync", () => {
  const set: SetInfo = { length: 3, durationAt: () => 360_000 };

  function play(steps: Array<[number, number[][]]>, start: SyncState = initialSync()) {
    let sync = start;
    const events: PerformEvent[] = [];
    for (const [at, frames] of steps) {
      for (const control of controls(DDJ_400, frames)) {
        const result = applyEvent(sync, control, at, set);
        sync = result.sync;
        events.push(...result.events);
      }
    }
    return { sync, events };
  }

  const brief = (events: PerformEvent[]) =>
    events.map((e) => [e.type, e.at, e.deck, e.position, e.from] as const);

  it("follows a full blend from deck 1 to deck 2 and loads the next track", () => {
    const { sync, events } = play([
      [0, [...ddj400.crossfader(64), ...ddj400.fader(1, 127), ...ddj400.fader(2, 0)]],
      [100, ddj400.load(1)],
      [200, ddj400.load(2)],
      [1_000, ddj400.play(1)],
      [60_000, ddj400.play(2)],
      [62_000, ddj400.fader(2, 64)],
      [64_000, ddj400.fader(2, 127)],
      [66_000, ddj400.fader(1, 40)],
      [68_000, ddj400.fader(1, 0)],
      [69_000, ddj400.play(1)],
      [70_000, ddj400.load(1)],
    ]);
    expect(brief(events)).toEqual([
      ["track_loaded", 100, 1, 0, null],
      ["track_loaded", 200, 2, 1, null],
      ["track_started", 1_000, 1, 0, null],
      ["now_playing_changed", 1_000, 1, 0, null],
      ["track_started", 62_000, 2, 1, null],
      ["transition_started", 62_000, 2, 1, 0],
      ["now_playing_changed", 66_000, 2, 1, 0],
      ["track_stopped", 68_000, 1, 0, null],
      ["transition_ended", 68_000, 2, 1, 0],
      ["track_loaded", 70_000, 1, 2, null],
    ]);
    expect(sync.now).toBe(1);
    expect(upNext(sync, set)).toBe(2);
    expect(events.every((e) => e.source === "controller")).toBe(true);
  });

  it("starts again from track 1 after a restart, with the faders where they are", () => {
    const played = play([
      [0, [...ddj400.crossfader(64), ...ddj400.fader(1, 127), ...ddj400.fader(2, 0)]],
      [100, [...ddj400.load(1), ...ddj400.load(2), ...ddj400.play(1)]],
      [1_000, [...ddj400.play(2), ...ddj400.fader(2, 127)]],
      [2_000, [...ddj400.fader(1, 0), ...ddj400.play(1)]],
    ]).sync;
    expect(played.now).toBe(1);

    const { sync, events } = play([[3_000, [...ddj400.load(1), ...ddj400.fader(1, 127), ...ddj400.play(1)]], [4_000, ddj400.fader(2, 0)]], restartSync(played));
    expect(brief(events).filter(([type]) => type !== "transition_started" && type !== "transition_ended" && type !== "track_stopped")).toEqual([
      ["track_loaded", 3_000, 1, 0, null],
      ["track_started", 3_000, 1, 0, null],
      ["now_playing_changed", 4_000, 1, 0, null],
    ]);
    expect(sync.now).toBe(0);
  });

  it("follows a loaded track to its new position when the running order changes", () => {
    const loaded = play([
      [0, [...ddj400.crossfader(64), ...ddj400.fader(1, 127), ...ddj400.fader(2, 0)]],
      [100, [...ddj400.load(1), ...ddj400.load(2), ...ddj400.play(1)]],
    ]).sync;
    expect(loaded.deckTrack).toEqual({ 1: 0, 2: 1 });

    // Swap: the track at 2 comes up next, so deck 2's track moves from 1 to 2.
    const swapped = remapSync(loaded, (p) => [0, 2, 1][p] ?? null);
    const { events } = play([[1_000, [...ddj400.play(2), ...ddj400.fader(2, 127)]], [2_000, ddj400.fader(1, 0)]], swapped);
    expect(brief(events).filter(([type]) => type === "track_started" || type === "now_playing_changed")).toEqual([
      ["track_started", 1_000, 2, 2, null],
      ["now_playing_changed", 2_000, 2, 2, 0],
    ]);
    // A track that left the set (skipped) no longer names a position.
    expect(remapSync(loaded, (p) => (p === 1 ? null : p)).deckTrack).toEqual({ 1: 0, 2: null });
  });

  it("advances on a hard crossfader cut", () => {
    const { sync, events } = play([
      [0, [...ddj400.crossfader(0), ...ddj400.fader(1, 127), ...ddj400.fader(2, 127)]],
      [10, [...ddj400.load(1), ...ddj400.load(2)]],
      [20, ddj400.play(1)],
      [30, ddj400.play(2)],
      [40, ddj400.crossfader(127)],
    ]);
    expect(sync.now).toBe(1);
    expect(brief(events).slice(-3)).toEqual([
      ["track_started", 40, 2, 1, null],
      ["now_playing_changed", 40, 2, 1, 0],
      ["track_stopped", 40, 1, 0, null],
    ]);
  });

  it("follows the plan when tracks were loaded before the controller connected", () => {
    const { sync, events } = play([
      [0, [...ddj400.crossfader(64), ...ddj400.fader(1, 127), ...ddj400.fader(2, 0)]],
      [10, ddj400.play(1)],
      [20, [...ddj400.play(2), ...ddj400.fader(2, 127), ...ddj400.fader(1, 0)]],
    ]);
    expect(sync.now).toBe(1);
    expect(events.filter((e) => e.type === "now_playing_changed").map((e) => e.position)).toEqual([0, 1]);
  });

  it("stops assigning tracks past the end of the set", () => {
    const { sync } = play([[0, [...ddj400.load(1), ...ddj400.load(2)]]], {
      ...initialSync(),
      now: 1,
    });
    expect(sync.deckTrack).toEqual({ 1: 2, 2: null });
  });

  it("lets a manual pick override, and the controller carries on from it", () => {
    const started = play([
      [0, [...ddj400.crossfader(64), ...ddj400.fader(1, 127), ...ddj400.fader(2, 0)]],
      [10, ddj400.play(1)],
    ]).sync;
    const manual = setNowPlaying(started, 1, 500);
    expect(manual.events).toEqual([
      { type: "now_playing_changed", at: 500, deck: 1, position: 1, from: 0, source: "manual", confidence: 1 },
    ]);
    const { sync } = play([[600, ddj400.load(2)]], manual.sync);
    expect(sync.deckTrack[2]).toBe(2);
    expect(upNext(sync, set)).toBe(2);
  });

  it("after Start set, the first deck to come up plays the picked track", () => {
    const picked = setNowPlaying(initialSync(), 0, 0).sync;
    const { sync, events } = play(
      [
        [0, [...ddj400.crossfader(64), ...ddj400.fader(1, 0), ...ddj400.fader(2, 0)]],
        [10, ddj400.play(1)],
        [20, ddj400.fader(1, 127)],
        [30_000, [...ddj400.play(2), ...ddj400.fader(2, 127), ...ddj400.fader(1, 0)]],
      ],
      picked
    );
    expect(brief(events).filter(([type]) => type === "track_started" || type === "now_playing_changed")).toEqual([
      ["track_started", 20, 1, 0, null],
      ["track_started", 30_000, 2, 1, null],
      ["now_playing_changed", 30_000, 2, 1, 0],
    ]);
    expect(sync.now).toBe(1);
  });

  it("re-reads confidence on refresh so an overrunning deck shows up", () => {
    const { sync } = play([
      [0, [...ddj400.crossfader(64), ...ddj400.fader(1, 127), ...ddj400.fader(2, 0), ...ddj400.load(1)]],
      [0, ddj400.play(1)],
    ]);
    expect(sync.reading.confidence).toBe(1);
    expect(refresh(sync, 360_000 + OVERRUN_MS + 1, set).reading.confidence).toBe(0.35);
  });

  it("describes each event for the session log", () => {
    const title = (p: number) => `#${p + 1} Track ${p + 1}`;
    const base = { at: 0, deck: 2 as const, position: 1, from: 0, source: "controller" as const, confidence: 1 };
    expect(
      (["track_loaded", "track_started", "transition_started", "now_playing_changed", "transition_ended", "track_stopped"] as const).map(
        (type) => describePerformEvent({ ...base, type }, title)
      )
    ).toEqual([
      "#2 Track 2 loaded on Deck 2",
      "#2 Track 2 started on Deck 2",
      "Blend from #1 Track 1 into #2 Track 2",
      "Now playing #2 Track 2",
      "Blend into #2 Track 2 done",
      "#2 Track 2 out on Deck 2",
    ]);
    expect(describePerformEvent({ ...base, type: "now_playing_changed", source: "manual" }, title)).toBe(
      "Now playing #2 Track 2 (set by hand)"
    );
    expect(describePerformEvent({ ...base, type: "track_started", position: null }, title)).toBe(
      "An unplanned track started on Deck 2"
    );
  });
});

describe("Web MIDI connection lifecycle", () => {
  const fakePort = () => {
    const port = { addEventListener: vi.fn(), removeEventListener: vi.fn(), close: vi.fn(() => Promise.resolve(port)) };
    return port;
  };

  it("stopping the last listener closes the port it opened", async () => {
    vi.useFakeTimers();
    try {
      const port = fakePort();
      const handle = () => undefined;
      const stop = listenToInput(port as unknown as MIDIInput, handle);
      expect(port.addEventListener).toHaveBeenCalledWith("midimessage", handle);
      stop();
      expect(port.removeEventListener).toHaveBeenCalledWith("midimessage", handle);
      await vi.runAllTimersAsync();
      expect(port.close).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("doesn't close a port that's listened to again straight away (a remount)", async () => {
    vi.useFakeTimers();
    try {
      const port = fakePort();
      listenToInput(port as unknown as MIDIInput, () => undefined)();
      const stopAgain = listenToInput(port as unknown as MIDIInput, () => undefined);
      await vi.runAllTimersAsync();
      expect(port.close).not.toHaveBeenCalled();
      stopAgain();
      await vi.runAllTimersAsync();
      expect(port.close).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stopping the device watcher detaches it, but never a newer one", () => {
    const access = { onstatechange: null as null | (() => void) };
    const refresh = () => undefined;
    const stop = watchPorts(access as unknown as MIDIAccess, refresh);
    expect(access.onstatechange).toBe(refresh);
    stop();
    expect(access.onstatechange).toBeNull();

    const first = watchPorts(access as unknown as MIDIAccess, refresh);
    const newer = () => undefined;
    watchPorts(access as unknown as MIDIAccess, newer);
    first();
    expect(access.onstatechange).toBe(newer);
  });
});
