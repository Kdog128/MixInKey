import { describe, expect, it } from "vitest";
import { analyserLevels, bandLevels, BANDS, fft, magnitudes, rms, spectralFlux } from "@/lib/visualizer/dsp";

const RATE = 44100;
const N = 2048;
const BIN_HZ = RATE / N;

const sine = (hz: number, amp = 1, n = N) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / RATE));
const sum = (...xs: Float32Array[]) => xs[0].map((_, i) => xs.reduce((a, x) => a + x[i], 0));

describe("fft / magnitudes", () => {
  it("puts a sine's energy in its bin at about its amplitude", () => {
    const hz = 50 * BIN_HZ; // exactly on bin 50
    const spectrum = magnitudes(sine(hz, 0.5));
    const peak = spectrum.indexOf(Math.max(...spectrum));
    expect(peak).toBe(50);
    expect(spectrum[50]).toBeCloseTo(0.5, 1);
    expect(spectrum[200]).toBeLessThan(0.001);
  });

  it("matches a direct DFT on a small random frame", () => {
    const n = 16;
    const x = Array.from({ length: n }, (_, i) => Math.sin(i * 1.7) + 0.3 * Math.cos(i * 0.4));
    const re = Float64Array.from(x);
    const im = new Float64Array(n);
    fft(re, im);
    for (let k = 0; k < n; k++) {
      let r = 0;
      let j = 0;
      for (let t = 0; t < n; t++) {
        r += x[t] * Math.cos((-2 * Math.PI * k * t) / n);
        j += x[t] * Math.sin((-2 * Math.PI * k * t) / n);
      }
      expect(re[k]).toBeCloseTo(r, 9);
      expect(im[k]).toBeCloseTo(j, 9);
    }
  });

  it("refuses a frame that isn't a power of two", () => {
    expect(() => magnitudes(new Float32Array(1000))).toThrow();
  });
});

describe("bandLevels", () => {
  it("splits a mix of a kick tone, a chord tone and a hat tone into bass, low-mid and high", () => {
    const bassOnly = bandLevels(magnitudes(sine(60)), BIN_HZ);
    expect(bassOnly.bass).toBeGreaterThan(10 * bassOnly.lowMid);
    expect(bassOnly.bass).toBeGreaterThan(10 * bassOnly.high);

    const mid = bandLevels(magnitudes(sine(440)), BIN_HZ);
    expect(mid.lowMid).toBeGreaterThan(10 * mid.bass);
    expect(mid.lowMid).toBeGreaterThan(10 * mid.high);

    const high = bandLevels(magnitudes(sine(8000)), BIN_HZ);
    expect(high.high).toBeGreaterThan(10 * high.lowMid);

    const all = bandLevels(magnitudes(sum(sine(60), sine(440), sine(8000))), BIN_HZ);
    for (const band of ["bass", "lowMid", "high"] as const) expect(all[band]).toBeGreaterThan(0);
  });

  it("covers the documented edges", () => {
    expect(BANDS.bass[1]).toBe(BANDS.lowMid[0]);
    expect(BANDS.lowMid[1]).toBe(BANDS.high[0]);
  });

  it("reads analyser bytes as 0–1", () => {
    const out = analyserLevels([0, 255, 51], new Float32Array(3));
    expect(out[0]).toBe(0);
    expect(out[1]).toBe(1);
    expect(out[2]).toBeCloseTo(0.2);
  });
});

describe("rms and spectral flux", () => {
  it("rms of a full-scale sine is 1/√2; silence is 0", () => {
    expect(rms(sine(1000, 1, 4410))).toBeCloseTo(Math.SQRT1_2, 2);
    expect(rms(new Float32Array(64))).toBe(0);
    expect(rms([])).toBe(0);
  });

  it("flux counts only rises, per bin, below the cut-off", () => {
    expect(spectralFlux([0, 0, 0, 0], [0, 1, 1, 0])).toBeCloseTo(2 / 3);
    expect(spectralFlux([0, 1, 1, 0], [0, 0, 0, 0])).toBe(0);
    expect(spectralFlux([0, 0, 0, 0], [0, 1, 1, 1], 2)).toBe(1);
  });
});
