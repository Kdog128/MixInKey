import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("openPreview", () => {
  it("says when its element wouldn't play, and `start` tries again", async () => {
    vi.doMock("@/lib/waveform", () => ({ previewBytes: async () => new ArrayBuffer(8) }));
    const node = () => ({ connect: (next: unknown) => next, disconnect: () => {} });
    vi.stubGlobal("AudioContext", function () {
      return { state: "running", destination: {}, resume: async () => {}, addEventListener: () => {}, createAnalyser: node, createMediaElementSource: node };
    });
    let allowed = false;
    vi.stubGlobal("Audio", function () {
      return { loop: false, pause: () => {}, play: () => (allowed ? Promise.resolve() : Promise.reject(new DOMException("Not allowed", "NotAllowedError"))) };
    });
    const { openPreview } = await import("@/lib/visualizer/audio");
    const input = await openPreview({ id: "t1", title: "Speed Trap", artist: "X" }, { audible: true });
    // The context runs, but the element refused: the source mustn't claim to be on.
    expect(input?.playing).toBe(false);
    allowed = true;
    expect(await input?.start?.()).toBe(true);
  });
});
