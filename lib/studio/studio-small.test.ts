import { afterEach, describe, expect, it, vi } from "vitest";
import { saveStatus } from "@/lib/rmx/status";
import { minutesSeconds } from "@/lib/studio/naming";
import { playsDeck, previewVoice } from "@/lib/studio/use-preview";

afterEach(() => vi.unstubAllGlobals());

describe("minutesSeconds", () => {
  it("rounds to whole seconds before splitting, so nothing reads x:60", () => {
    expect(minutesSeconds(239.6)).toBe("4:00");
    // 32 bars at 129 BPM.
    expect(minutesSeconds(32 * (240 / 129))).toBe("1:00");
    expect(minutesSeconds(65.2)).toBe("1:05");
    expect(minutesSeconds(0)).toBe("0:00");
  });
});

describe("playsDeck", () => {
  it("recognises the deck's full track and its stems, and only that deck's", () => {
    expect(playsDeck("Track A:full", "Track A")).toBe(true);
    expect(playsDeck("Track A:vocals", "Track A")).toBe(true);
    expect(playsDeck("Track B:full", "Track A")).toBe(false);
    expect(playsDeck(null, "Track A")).toBe(false);
  });
});

describe("saveStatus", () => {
  it("doesn't throw when storage is full, so Done / Dismiss / Restore still take effect", () => {
    vi.stubGlobal("localStorage", {
      setItem: () => {
        throw new DOMException("quota", "QuotaExceededError");
      },
    });
    expect(() => saveStatus({ "extend-1": "done" })).not.toThrow();
  });
});

describe("previewVoice", () => {
  /** A Web Audio stand-in that counts contexts and the sources started on them. */
  function fakeAudio() {
    const counts = { contexts: 0, started: 0, stopped: 0, closed: 0 };
    vi.stubGlobal(
      "AudioContext",
      class {
        destination = {};
        constructor() {
          counts.contexts++;
        }
        resume = async () => undefined;
        close = async () => void counts.closed++;
        createBuffer = () => ({ copyToChannel: () => undefined });
        createBufferSource = () => ({
          connect: () => undefined,
          start: () => void counts.started++,
          stop: () => void counts.stopped++,
        });
      }
    );
    return counts;
  }
  const audio = { left: new Float32Array(4), right: new Float32Array(4) };

  it("plays one thing at a time", () => {
    const counts = fakeAudio();
    const playing: (string | null)[] = [];
    const voice = previewVoice((key) => playing.push(key));
    voice.play("a:full", audio, 44100);
    voice.play("b:vocals", audio, 44100, { start: 1, end: 2 });
    expect(counts).toMatchObject({ contexts: 1, started: 2, stopped: 1 });
    expect(playing).toEqual(["a:full", "b:vocals"]);
  });

  it("stays silent once disposed, so a render finishing after the Studio closes doesn't start a loop", () => {
    const counts = fakeAudio();
    const playing: (string | null)[] = [];
    const voice = previewVoice((key) => playing.push(key));
    voice.play("a:full", audio, 44100);
    voice.dispose(); // the Studio unmounts while a mashup preview is still rendering
    voice.play("mashup", audio, 44100, { start: 0, end: 8 }); // the render lands
    expect(counts).toMatchObject({ contexts: 1, started: 1, stopped: 1, closed: 1 });
    expect(playing).toEqual(["a:full"]);
  });
});

