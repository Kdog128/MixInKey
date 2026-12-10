import { afterEach, describe, expect, it, vi } from "vitest";
import { choosePlayback } from "@/lib/chill/playback";
import { spotifyPlaybackFlag, spotifyPlaybackToken } from "@/lib/chill/spotify";

describe("choosing Chill mode's playback", () => {
  it("plays previews, quietly, without the flag", () => {
    expect(choosePlayback({ flag: false, token: "t" })).toEqual({ kind: "preview", note: null });
  });

  it("plays previews with a note when the flag is on but nobody signed in to Spotify", () => {
    expect(choosePlayback({ flag: true, token: null })).toMatchObject({ kind: "preview", note: expect.stringMatching(/Premium/) });
  });

  it("uses Spotify with the flag and a streaming token", () => {
    expect(choosePlayback({ flag: true, token: "t" })).toEqual({ kind: "spotify", token: "t" });
  });

  it("has no Spotify token until Phase 7's sign-in, and reads the flag from NEXT_PUBLIC_SPOTIFY_PLAYBACK", async () => {
    expect(await spotifyPlaybackToken()).toBeNull();
    const before = process.env.NEXT_PUBLIC_SPOTIFY_PLAYBACK;
    process.env.NEXT_PUBLIC_SPOTIFY_PLAYBACK = "1";
    expect(spotifyPlaybackFlag()).toBe(true);
    process.env.NEXT_PUBLIC_SPOTIFY_PLAYBACK = "0";
    expect(spotifyPlaybackFlag()).toBe(false);
    process.env.NEXT_PUBLIC_SPOTIFY_PLAYBACK = before;
  });
});

/** Just enough of the DOM and Web Audio for `PreviewPlayback`: an `<audio>` element and an AudioContext whose clock the test moves. */
function fakeAudio({ resume = async () => undefined as void }: { resume?: () => Promise<void> } = {}) {
  const automation: Array<[string, number, number?]> = [];
  const param = {
    cancelScheduledValues: (t: number) => void automation.push(["cancel", t]),
    setValueAtTime: (v: number, t: number) => void automation.push(["set", t, v]),
    linearRampToValueAtTime: (v: number, t: number) => void automation.push(["ramp", t, v]),
  };
  const node = () => ({ connect: (next: unknown) => next, disconnect: () => {} });
  const ctx = {
    state: "running" as AudioContextState,
    currentTime: 0,
    destination: {},
    resume,
    createMediaElementSource: node,
    createGain: () => ({ ...node(), gain: param }),
    createAnalyser: () => node(),
  };
  const element = Object.assign(new EventTarget(), {
    currentTime: 0,
    duration: 30,
    paused: true,
    src: "",
    preload: "",
    hidden: false,
    dataset: {} as Record<string, string>,
    play: async () => void (element.paused = false),
    pause: () => void (element.paused = true),
    remove: () => {},
  });
  vi.stubGlobal("AudioContext", function () {
    return ctx;
  });
  vi.stubGlobal("document", { createElement: () => element, body: { append: () => {} } });
  return { ctx, element, automation };
}

describe("PreviewPlayback", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.resetModules();
  });

  const track = { id: "t1", title: "Speed Trap", artist: "X", duration_ms: 30_000 };

  async function engine(audio = fakeAudio()) {
    vi.resetModules();
    vi.doMock("@/lib/waveform", () => ({ previewBytes: async () => new ArrayBuffer(8) }));
    const { PreviewPlayback } = await import("@/lib/chill/playback");
    return { playback: new PreviewPlayback(), ...audio };
  }

  it("paused in the last seconds, the fade out holds where it got to and finishes after resume instead of running on silently", async () => {
    const { playback, ctx, element, automation } = await engine();
    expect(await playback.play(track)).toBe("playing");

    // 0.6 s left: the fade out runs from 1 to 0 over the next 0.6 s of the AudioContext's clock.
    ctx.currentTime = 40;
    element.currentTime = 29.4;
    element.dispatchEvent(new Event("timeupdate"));
    expect(automation.slice(-2)).toEqual([["set", 40, 1], ["ramp", 40.6, 0]]);

    // Paused halfway through it, then resumed a minute later.
    ctx.currentTime = 40.3;
    playback.pause();
    expect(automation.at(-1)?.[0]).toBe("set");
    expect(automation.at(-1)?.[2]).toBeCloseTo(0.5);
    ctx.currentTime = 100;
    expect(await playback.resume()).toBe("playing");
    const [set, ramp] = automation.slice(-2);
    expect(set[1]).toBe(100);
    expect(set[2]).toBeCloseTo(0.5);
    expect(ramp[0]).toBe("ramp");
    expect(ramp[1]).toBeCloseTo(100.6);
    expect(ramp[2]).toBe(0);
  });

  it("offers tap to start when the browser holds the AudioContext until a click, instead of loading forever", async () => {
    vi.useFakeTimers();
    const audio = fakeAudio({ resume: () => new Promise(() => {}) });
    audio.ctx.state = "suspended";
    const { playback } = await engine(audio);
    const status = vi.fn();
    void playback.play(track).then(status);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(status).toHaveBeenCalledWith("needs-click");
  });
});
