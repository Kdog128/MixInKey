import { afterEach, describe, expect, it, vi } from "vitest";
import { computePeaks, loadWaveform, WAVEFORM_BINS } from "@/lib/waveform";

vi.mock("@/lib/idb-store", () => ({ keyValueStore: () => ({ get: async () => undefined, set: async () => undefined }) }));

describe("computePeaks", () => {
  it("takes the loudest sample per bin across channels, scaled to the loudest bin", () => {
    const left = Float32Array.from([0.1, -0.2, 0.05, 0.4, 0, 0, -0.8, 0.2]);
    const right = Float32Array.from([0, 0.3, 0, 0, 0, 0.1, 0, 0]);
    expect([...computePeaks([left, right], 4)]).toEqual([96, 128, 32, 255]);
  });

  it("covers every sample when the length doesn't divide evenly, and pads short audio", () => {
    const samples = Float32Array.from({ length: 10 }, (_, i) => (i === 9 ? 1 : 0.5));
    const peaks = computePeaks([samples], 3);
    expect(peaks[2]).toBe(255);
    expect(computePeaks([Float32Array.from([0.5, 1])], 4)).toHaveLength(4);
  });

  it("is flat for silence and empty audio", () => {
    expect([...computePeaks([new Float32Array(100)], 5)]).toEqual([0, 0, 0, 0, 0]);
    expect(computePeaks([], 5)).toEqual(new Uint8Array(5));
    expect(computePeaks([new Float32Array(44100 * 30)])).toHaveLength(WAVEFORM_BINS);
  });
});

describe("loadWaveform", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("settles empty when reading the preview fails, and tries again next time instead of reusing the failure", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, arrayBuffer: () => Promise.reject(new Error("connection reset")) }) as unknown as Response);
    vi.stubGlobal("fetch", fetchMock);
    const source = { id: "sp-flaky", title: "Flaky", artist: "Net", preview_url: "https://cdn.example/flaky.mp3" };
    await expect(loadWaveform(source)).resolves.toBeNull();
    await expect(loadWaveform(source)).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
