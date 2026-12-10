import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.resetModules();
});

describe("resumeAudio", () => {
  it("doesn't wait for a click that hasn't happened: it answers not running after RESUME_WAIT_MS", async () => {
    vi.useFakeTimers();
    // Chrome without a user gesture: resume() stays pending until the next click.
    vi.stubGlobal("AudioContext", class {
      state = "suspended";
      resume = () => new Promise(() => {});
    });
    const { resumeAudio, RESUME_WAIT_MS } = await import("@/lib/visualizer/audio");
    const answer = vi.fn();
    void resumeAudio().then(answer);
    await vi.advanceTimersByTimeAsync(RESUME_WAIT_MS);
    expect(answer).toHaveBeenCalledWith(false);
  });

  it("resumes WebKit's interrupted context too (after a call or backgrounding on an iPhone)", async () => {
    vi.stubGlobal("AudioContext", class {
      state = "interrupted";
      resume = async () => void (this.state = "running");
    });
    const { resumeAudio, audioSuspended } = await import("@/lib/visualizer/audio");
    expect(await resumeAudio()).toBe(true);
    expect(audioSuspended()).toBe(false);
  });

  it("says running once the browser lets it resume", async () => {
    vi.stubGlobal("AudioContext", class {
      state = "suspended";
      resume = async () => void (this.state = "running");
    });
    const { resumeAudio } = await import("@/lib/visualizer/audio");
    expect(await resumeAudio()).toBe(true);
  });
});
