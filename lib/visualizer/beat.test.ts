import { describe, expect, it } from "vitest";
import { BeatTracker } from "@/lib/visualizer/beat";
import { beatPeriodMs, clockPhase, type BeatClock } from "@/lib/visualizer/clock";
import { analyserModel, OnsetDetector, spectralFlux } from "@/lib/visualizer/dsp";

const RATE = 44100;
const FFT = 2048;
const HOP = 512;
const BIN_HZ = RATE / FFT;
/** The bins the engine reads the kick from (below 150 Hz). */
const KICK_BINS = Math.ceil(150 / BIN_HZ);

/** A seeded PRNG so the "room noise" is the same every run. */
function rand(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * `seconds` of four-on-the-floor kicks at `bpm` (first kick at `offsetMs`):
 * a 120 → 45 Hz sweep with a 120 ms decay, open hats on the off-beats and a
 * little noise. Returns the samples and the kick times (ms).
 */
function kicks(bpm: number, seconds: number, { offsetMs = 0, hats = true, noise = 0.01, until = Infinity } = {}) {
  const out = new Float32Array(Math.round(seconds * RATE));
  const period = 60000 / bpm;
  const times: number[] = [];
  const r = rand(7);
  for (let t = offsetMs; t < Math.min(seconds * 1000, until); t += period) times.push(t);
  for (const t of times) {
    const start = Math.round((t / 1000) * RATE);
    let phase = 0;
    for (let i = 0; i < 0.3 * RATE && start + i < out.length; i++) {
      const s = i / RATE;
      phase += (2 * Math.PI * (45 + 75 * Math.exp(-s / 0.04))) / RATE;
      out[start + i] += 0.9 * Math.exp(-s / 0.12) * Math.sin(phase);
    }
    if (hats) {
      // Noise through a first difference: a bright, high-passed hat, as mixed.
      const hat = Math.round(((t + period / 2) / 1000) * RATE);
      let last = 0;
      for (let i = 0; i < 0.05 * RATE && hat + i < out.length; i++) {
        const n = r() * 2 - 1;
        out[hat + i] += 0.15 * Math.exp(-i / RATE / 0.015) * (n - last);
        last = n;
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] += noise * (r() * 2 - 1);
  return { samples: out, times };
}

/** Frames of the signal → `{ at, flux }`, one every hop, `at` at the frame's end (when the analyser would see it). */
function fluxes(samples: Float32Array) {
  const out: { at: number; flux: number }[] = [];
  let prev: Float32Array = new Float32Array(FFT / 2);
  const smoothed = new Float32Array(FFT / 2);
  for (let end = FFT; end <= samples.length; end += HOP) {
    const levels = analyserModel(samples.subarray(end - FFT, end), smoothed);
    out.push({ at: (end / RATE) * 1000, flux: spectralFlux(prev, levels, KICK_BINS) });
    prev = levels;
  }
  return out;
}

function onsets(samples: Float32Array) {
  const detector = new OnsetDetector();
  return fluxes(samples).flatMap(({ at, flux }) => (detector.push(flux, at).onset ? [{ at, flux }] : []));
}

const nearest = (t: number, times: number[]) => Math.min(...times.map((k) => Math.abs(k - t)));

describe("OnsetDetector on synthetic kicks", () => {
  it("finds every kick at 124 BPM (hats and noise in between) and nothing else", () => {
    const { samples, times } = kicks(124, 8, { offsetMs: 250 });
    const found = onsets(samples);
    // Every kick whose frame ends inside the signal.
    const expected = times.filter((t) => t < 8000 - (FFT / RATE) * 1000);
    expect(found.length).toBeGreaterThanOrEqual(expected.length - 1);
    expect(found.length).toBeLessThanOrEqual(expected.length + 1);
    // The analyser sees a kick when its frame ends: within a frame (46 ms) of the kick.
    for (const { at } of found) expect(nearest(at, times)).toBeLessThan((FFT / RATE) * 1000);
  });

  it("finds nothing in room noise", () => {
    const { samples } = kicks(124, 6, { until: 0, noise: 0.05 });
    expect(onsets(samples)).toEqual([]);
  });
});

describe("BeatTracker", () => {
  /** Runs the tracker over the signal's frames from `clock`; returns the beats and the last frame. */
  function track(samples: Float32Array, clock: BeatClock) {
    const tracker = new BeatTracker(clock, 0);
    const detector = new OnsetDetector();
    const beats: { at: number; source: string }[] = [];
    let last = tracker.update(0, false);
    const frames: { at: number; source: string; confidence: number }[] = [];
    for (const { at, flux } of fluxes(samples)) {
      last = tracker.update(at, detector.push(flux, at).onset);
      frames.push({ at, source: last.source, confidence: last.confidence });
      if (last.beat) beats.push({ at, source: last.source });
    }
    return { beats, last, frames, tracker };
  }

  it("locks a 120 BPM clock onto kicks at 124 BPM, in tempo and phase", () => {
    const { samples, times } = kicks(124, 12, { offsetMs: 137 });
    const { beats, last, tracker } = track(samples, { bpm: 120, origin: 0 });
    expect(last.source).toBe("audio");
    expect(last.confidence).toBeGreaterThanOrEqual(0.5);
    expect(tracker.clock.bpm).toBeCloseTo(124, 0);
    // In the last 4 s every beat lands within a frame-and-a-bit of a kick (the analyser's latency).
    const late = beats.filter((b) => b.at > 8000);
    expect(late.length).toBeGreaterThanOrEqual(7);
    for (const b of late) expect(nearest(b.at, times)).toBeLessThan(60);
  });

  it("locks onto kicks at the clock's own tempo that fall between its beats", () => {
    // The clock was started half a beat off the kick (Next pressed between kicks): the tempo agrees, the phase doesn't.
    const { samples, times } = kicks(124, 12, { offsetMs: 30_000 / 124 });
    const { beats, last } = track(samples, { bpm: 124, origin: 0 });
    expect(last.source).toBe("audio");
    const late = beats.filter((b) => b.at > 8000);
    expect(late.length).toBeGreaterThanOrEqual(7);
    for (const b of late) expect(nearest(b.at, times)).toBeLessThan(60);
  });

  it("falls back to the clock when the kicks stop, without dropping a beat", () => {
    const { samples } = kicks(124, 16, { offsetMs: 137, until: 9000 });
    const { beats, frames } = track(samples, { bpm: 124, origin: 137 });
    expect(frames.find((f) => f.at > 8500 && f.at < 9000)?.source).toBe("audio");
    expect(frames[frames.length - 1].source).toBe("clock");
    // Beats keep coming at 124 BPM through the silence.
    const quiet = beats.filter((b) => b.at > 10000 && b.at < 15000);
    expect(quiet.length).toBeGreaterThanOrEqual(10);
    expect(quiet.length).toBeLessThanOrEqual(11);
  });

  it("with no audio at all keeps the clock's own grid", () => {
    const tracker = new BeatTracker({ bpm: 128, origin: 1000 }, 0);
    const beats: number[] = [];
    for (let at = 0; at <= 5000; at += 1000 / 60) {
      const frame = tracker.update(at, false);
      expect(frame.source).toBe("clock");
      if (frame.beat) beats.push(at);
    }
    const period = beatPeriodMs(128);
    // The grid runs back before its origin too: 62.5, 531.25, 1000 … 4750 ms — 11 beats, each in the frame after its grid time.
    expect(beats.length).toBe(11);
    beats.forEach((at, n) => {
      const grid = 1000 - 2 * period + n * period;
      expect(at - grid).toBeGreaterThanOrEqual(0);
      expect(at - grid).toBeLessThan(1000 / 60 + 1e-9);
    });
  });

  it("a new track's clock isn't pulled back to the last track's tempo by its onsets", () => {
    const tracker = new BeatTracker({ bpm: 124, origin: 0 }, 0);
    // Steady onsets at the last track's 124 BPM, but off its beat, so the clock still leads.
    const period = beatPeriodMs(124);
    for (let n = 0; n < 8; n++) tracker.update(n * period + period / 2, true);
    expect(tracker.update(8 * period, false).source).toBe("clock");
    tracker.setClock({ bpm: 132, origin: 4000 }, 4000);
    tracker.update(4000 + beatPeriodMs(132) / 3, true);
    expect(tracker.clock.bpm).toBe(132);
  });

  it("a tap (force) re-phases at once; a new track's clock is taken while the clock leads", () => {
    const tracker = new BeatTracker({ bpm: 124, origin: 0 }, 0);
    tracker.setClock({ bpm: 124, origin: 300 }, 1000, { force: true });
    expect(clockPhase(tracker.clock, 300)).toBeCloseTo(0, 6);
    tracker.setClock({ bpm: 126, origin: 2000 }, 2000);
    expect(tracker.clock).toEqual({ bpm: 126, origin: 2000 });
    expect(tracker.update(2001, false).beat).toBe(true);
  });
});
