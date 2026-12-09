#!/usr/bin/env node
/**
 * generate-mock-audio.mjs
 *
 * Synthesizes the 30-second audio clips served by the mock Deezer preview
 * fixture (mock mode), so the in-browser Essentia.js fallback
 * (public/essentia/worker.js) has real audio to detect BPM and key from.
 *
 * Every clip is ORIGINAL audio rendered from scratch by this script: plain
 * oscillators, additive partials and seeded white noise. It uses no samples,
 * loops or copyrighted material, so the output is royalty-free and safe to
 * commit.
 *
 * Usage (from the repo root; needs Node >= 20 and `ffmpeg` on PATH, no npm
 * dependencies):
 *
 *   node scripts/generate-mock-audio.mjs
 *
 * Output: public/mock/audio/<name>.mp3 (mono, 44.1 kHz, 96 kbps, 30.0 s).
 * Intermediate 16-bit WAVs go to a scratch dir: $MOCK_AUDIO_SCRATCH, or
 * node_modules/.cache/mock-audio by default (git-ignored).
 *
 * The render is deterministic (fixed PRNG seeds, bit-exact ffmpeg flags), so
 * re-running it rewrites identical files. Verify what Essentia detects with
 * `node scripts/check-mock-audio.mjs`.
 *
 * The BPM and key in each file name are load-bearing: the checker parses
 * them, and the mock fixture refers to the files by name.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(REPO_ROOT, "public", "mock", "audio");
const SCRATCH_DIR = resolve(
  process.env.MOCK_AUDIO_SCRATCH || join(REPO_ROOT, "node_modules", ".cache", "mock-audio")
);

const SR = 44100;
const DURATION_S = 30;
const TOTAL = SR * DURATION_S;
const FADE_S = 0.02;
const TARGET_PEAK_DBFS = -1;
const MP3_BITRATE = "96k";
const MAX_BYTES = 450 * 1024;
const TWO_PI = 2 * Math.PI;

// ---------------------------------------------------------------------------
// Basics: PRNG, pitch helpers, filters
// ---------------------------------------------------------------------------

/** mulberry32: tiny deterministic PRNG returning floats in [0, 1). */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PITCH_CLASS = { C: 0, "C#": 1, D: 2, "D#": 3, E: 4, F: 5, "F#": 6, G: 7, "G#": 8, A: 9, "A#": 10, B: 11 };

/** "A3" -> MIDI note number. */
function midi(name) {
  const m = /^([A-G]#?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`Bad note name: ${name}`);
  return 12 * (Number(m[2]) + 1) + PITCH_CLASS[m[1]];
}

const hz = (note) => 440 * 2 ** (((typeof note === "string" ? midi(note) : note) - 69) / 12);

/** RBJ-cookbook biquad (direct form I). */
class Biquad {
  constructor(type, freq, q = Math.SQRT1_2) {
    const w0 = (TWO_PI * freq) / SR;
    const cos = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    let b0;
    let b1;
    let b2;
    if (type === "lowpass") {
      b0 = (1 - cos) / 2;
      b1 = 1 - cos;
      b2 = (1 - cos) / 2;
    } else if (type === "highpass") {
      b0 = (1 + cos) / 2;
      b1 = -(1 + cos);
      b2 = (1 + cos) / 2;
    } else if (type === "bandpass") {
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
    } else {
      throw new Error(`Unknown filter type ${type}`);
    }
    const a0 = 1 + alpha;
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = (-2 * cos) / a0;
    this.a2 = (1 - alpha) / a0;
    this.x1 = this.x2 = this.y1 = this.y2 = 0;
  }

  process(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

function add(buf, index, value) {
  if (index >= 0 && index < TOTAL) buf[index] += value;
}

// ---------------------------------------------------------------------------
// Drum voices (all synthesized)
// ---------------------------------------------------------------------------

/** Sine kick with a pitch drop, tuned so its tail sits on a scale tone. */
function kick(buf, t, { tune, gain = 1, decay = 0.16, punch = 3.5, rand }) {
  const start = Math.round(t * SR);
  const len = Math.round(decay * 5 * SR);
  const clickLen = Math.round(0.002 * SR);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const tt = i / SR;
    const f = tune * (1 + punch * Math.exp(-tt / 0.028));
    phase += (TWO_PI * f) / SR;
    const env = Math.min(1, tt / 0.0015) * Math.exp(-tt / decay);
    let s = Math.sin(phase) * env;
    if (i < clickLen) s += 0.25 * (rand() * 2 - 1) * (1 - i / clickLen);
    add(buf, start + i, s * gain);
  }
}

/** Filtered-noise hat. Short decay = closed, long decay = open. */
function hat(buf, t, { gain = 0.2, decay = 0.04, cutoff = 7500, rand }) {
  const start = Math.round(t * SR);
  const len = Math.round(decay * 6 * SR);
  const hp1 = new Biquad("highpass", cutoff, 0.9);
  const hp2 = new Biquad("highpass", cutoff, 0.9);
  for (let i = 0; i < len; i++) {
    const tt = i / SR;
    const env = Math.min(1, tt / 0.0008) * Math.exp(-tt / decay);
    add(buf, start + i, hp2.process(hp1.process(rand() * 2 - 1)) * env * gain);
  }
}

/** Shaker: band-passed noise with a soft attack. */
function shaker(buf, t, { gain = 0.1, decay = 0.035, rand }) {
  const start = Math.round(t * SR);
  const len = Math.round((decay * 6 + 0.01) * SR);
  const bp = new Biquad("bandpass", 6500, 1.1);
  const hp = new Biquad("highpass", 3500, 0.7);
  for (let i = 0; i < len; i++) {
    const tt = i / SR;
    const env = Math.min(1, tt / 0.008) * Math.exp(-Math.max(0, tt - 0.008) / decay);
    add(buf, start + i, hp.process(bp.process(rand() * 2 - 1)) * env * gain);
  }
}

/** Clap: three quick band-passed noise bursts and a short tail. */
function clap(buf, t, { gain = 0.4, tail = 0.09, rand }) {
  const start = Math.round(t * SR);
  const len = Math.round((0.03 + tail * 6) * SR);
  const bp = new Biquad("bandpass", 1300, 1.3);
  const hp = new Biquad("highpass", 700, 0.7);
  for (let i = 0; i < len; i++) {
    const tt = i / SR;
    let env = 0;
    for (const off of [0, 0.011, 0.022]) {
      if (tt >= off) env = Math.max(env, Math.exp(-(tt - off) / 0.004));
    }
    if (tt >= 0.026) env = Math.max(env, 0.8 * Math.exp(-(tt - 0.026) / tail));
    add(buf, start + i, hp.process(bp.process(rand() * 2 - 1)) * env * gain * 2.2);
  }
}

/** Snare: tuned body plus noise. */
function snare(buf, t, { gain = 0.45, tune = 220, rand }) {
  const start = Math.round(t * SR);
  const len = Math.round(0.35 * SR);
  const bp = new Biquad("bandpass", 3200, 0.8);
  const hp = new Biquad("highpass", 1200, 0.7);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const tt = i / SR;
    const f = tune * (1 + 0.5 * Math.exp(-tt / 0.01));
    phase += (TWO_PI * f) / SR;
    const body = Math.sin(phase) * Math.exp(-tt / 0.05) * 0.55;
    const noise = hp.process(bp.process(rand() * 2 - 1)) * Math.exp(-tt / 0.07) * 1.4;
    add(buf, start + i, (body + noise) * Math.min(1, tt / 0.0008) * gain);
  }
}

/** Conga-ish pitched blip, tuned to a scale tone. */
function conga(buf, t, { note, gain = 0.25, decay = 0.09, rand }) {
  const start = Math.round(t * SR);
  const len = Math.round(decay * 6 * SR);
  const f0 = hz(note);
  const bp = new Biquad("bandpass", 2500, 1.2);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const tt = i / SR;
    const f = f0 * (1 + 0.35 * Math.exp(-tt / 0.012));
    phase += (TWO_PI * f) / SR;
    const tone = Math.sin(phase) * Math.exp(-tt / decay);
    const slap = bp.process(rand() * 2 - 1) * Math.exp(-tt / 0.006) * 0.6;
    add(buf, start + i, (tone + slap) * Math.min(1, tt / 0.001) * gain);
  }
}

// ---------------------------------------------------------------------------
// Tonal voices: additive synthesis (no aliasing, exact pitch)
// ---------------------------------------------------------------------------

/**
 * Presets: partials are [ratio, amplitude, extraDecayTau|null]. The ADSR is
 * attack/decay time, sustain level and release time (seconds). `detune` adds a
 * second voice detuned by that many cents for a little width.
 */
const VOICES = {
  bass: { partials: [[1, 1], [2, 0.42], [3, 0.16], [4, 0.07]], a: 0.004, d: 0.18, s: 0.55, r: 0.05 },
  sub: { partials: [[1, 1], [2, 0.22], [3, 0.06]], a: 0.006, d: 0.3, s: 0.8, r: 0.06 },
  stab: { partials: [[1, 1], [2, 0.5, 0.25], [3, 0.22, 0.15], [4, 0.14, 0.1], [6, 0.05, 0.06]], a: 0.004, d: 0.16, s: 0.3, r: 0.12, detune: 6 },
  organ: { partials: [[1, 1], [2, 0.6], [3, 0.28], [4, 0.2], [6, 0.06]], a: 0.004, d: 0.1, s: 0.55, r: 0.07, detune: 4 },
  piano: { partials: [[1, 1, 1.2], [2, 0.55, 0.7], [3, 0.3, 0.45], [4, 0.2, 0.3], [5, 0.1, 0.22], [6, 0.06, 0.18], [7, 0.03, 0.14]], a: 0.002, d: 0.5, s: 0.25, r: 0.12 },
  marimba: { partials: [[1, 1, 0.45], [4, 0.3, 0.045]], a: 0.0015, d: 0.5, s: 0, r: 0.08 },
  pad: { partials: [[1, 1], [2, 0.3], [3, 0.1], [4, 0.05]], a: 0.9, d: 0.5, s: 0.9, r: 1.0, detune: 5 },
};

function note(buf, t, dur, name, voice, gain = 0.3) {
  const v = VOICES[voice];
  const start = Math.round(t * SR);
  const len = Math.round((dur + v.r * 5) * SR);
  const f0 = hz(name);
  const voices = v.detune ? [-v.detune, v.detune] : [0];
  const partials = [];
  for (const cents of voices) {
    const f = f0 * 2 ** (cents / 1200);
    for (const [ratio, amp, tau] of v.partials) {
      if (f * ratio > 16000) continue;
      partials.push({ w: (TWO_PI * f * ratio) / SR, amp: amp / voices.length, tau: tau ?? null });
    }
  }
  const releaseLevel = v.s + (1 - v.s) * Math.exp(-Math.max(0, dur - v.a) / v.d);
  for (let i = 0; i < len; i++) {
    const tt = i / SR;
    let env;
    if (tt < v.a) env = tt / v.a;
    else if (tt < dur) env = v.s + (1 - v.s) * Math.exp(-(tt - v.a) / v.d);
    else env = releaseLevel * Math.exp(-(tt - dur) / v.r);
    if (env < 1e-5 && tt > dur) break;
    let s = 0;
    for (const p of partials) {
      s += p.amp * (p.tau ? Math.exp(-tt / p.tau) : 1) * Math.sin(p.w * i);
    }
    add(buf, start + i, s * env * gain);
  }
}

const chord = (buf, t, dur, names, voice, gain) => {
  for (const n of names) {
    const g = Array.isArray(n) ? n[1] : 1;
    note(buf, t, dur, Array.isArray(n) ? n[0] : n, voice, (gain * g) / Math.sqrt(names.length));
  }
};

// ---------------------------------------------------------------------------
// Mix helpers
// ---------------------------------------------------------------------------

/** Tempo-synced feedback echo (wet signal only), with damping. */
function echo(src, delayS, feedback, damp = 0.35) {
  const d = Math.round(delayS * SR);
  const wet = new Float64Array(TOTAL);
  let lp = 0;
  for (let i = d; i < TOTAL; i++) {
    lp += damp * (src[i - d] + feedback * wet[i - d] - lp);
    wet[i] = lp;
  }
  return wet;
}

/** Build a step clock: 16 steps per bar, optional swing on odd 16ths. */
function clock(bpm, swing = 0) {
  const beat = 60 / bpm;
  const step = beat / 4;
  const bar = beat * 4;
  const bars = Math.ceil(DURATION_S / bar) + 1;
  return {
    beat,
    step,
    bars,
    at: (barIndex, s) => barIndex * bar + s * step + (Math.floor(s) % 2 === 1 ? swing * step : 0),
  };
}

// ---------------------------------------------------------------------------
// The four tracks
// ---------------------------------------------------------------------------

const TRACKS = [
  {
    file: "deep-house-122-am.mp3",
    title: "Deep house groove, 122 BPM, A minor (8A)",
    bpm: 122,
    seed: 0x8a122,
    render(drums, tonal, send, rand) {
      const c = clock(122);
      for (let b = 0; b < c.bars; b++) {
        for (const s of [0, 4, 8, 12]) kick(drums, c.at(b, s), { tune: hz("A1"), gain: 1, decay: 0.15, rand });
        for (const s of [2, 6, 10, 14]) hat(drums, c.at(b, s), { gain: 0.2, decay: 0.035, rand });
        for (const s of [1, 3, 5, 7, 9, 11, 13, 15]) shaker(drums, c.at(b, s), { gain: 0.045, rand });
        for (const s of [4, 12]) clap(drums, c.at(b, s), { gain: 0.42, rand });

        // Rolling bassline on the tonic and fifth.
        const bass =
          b % 2 === 0
            ? [[2, "A1", 1.5], [3, "A2", 0.8], [6, "A1", 1.5], [7, "E2", 0.8], [10, "A1", 1.5], [11, "A2", 0.8], [14, "E2", 1.5]]
            : [[2, "A1", 1.5], [3, "A2", 0.8], [6, "A1", 1.5], [7, "E2", 0.8], [10, "A1", 1.5], [12, "E2", 0.8], [14, "A2", 1.5]];
        for (const [s, n, len] of bass) note(tonal, c.at(b, s), len * c.step, n, "bass", 0.55);

        // Soft Am7 stabs (the 7th kept quiet so the A-minor triad dominates).
        const am7 = ["A3", "C4", "E4", ["G4", 0.45], "A4"];
        for (const s of b % 2 === 0 ? [3, 10] : [3, 6, 13]) {
          chord(tonal, c.at(b, s), 1.5 * c.step, am7, "stab", 0.36);
          chord(send, c.at(b, s), 1.5 * c.step, am7, "stab", 0.36);
        }
        // Long Am pad underneath, retriggered every 4 bars.
        if (b % 4 === 0) chord(tonal, c.at(b, 0), 16 * c.beat - 0.4, ["A2", "E3", "A3", "C4", "E4"], "pad", 0.1);
      }
      return { echoDelay: 3 * c.step, echoFeedback: 0.32, echoGain: 0.35 };
    },
  },
  {
    file: "afro-house-124-fsm.mp3",
    title: "Afro house groove, 124 BPM, F# minor (11A)",
    bpm: 124,
    seed: 0x11a124,
    render(drums, tonal, send, rand) {
      const c = clock(124);
      for (let b = 0; b < c.bars; b++) {
        for (const s of [0, 4, 8, 12]) kick(drums, c.at(b, s), { tune: hz("F#1"), gain: 1, decay: 0.15, rand });
        for (let s = 0; s < 16; s++) {
          const accent = s % 4 === 2 ? 1 : s % 2 === 1 ? 0.55 : 0.3;
          shaker(drums, c.at(b, s), { gain: 0.11 * accent, rand });
        }
        for (const s of [4, 12]) clap(drums, c.at(b, s), { gain: 0.22, tail: 0.07, rand });
        // Syncopated conga figure on F# and C#.
        const congas =
          b % 2 === 0
            ? [[3, "C#4"], [6, "F#3"], [7, "F#3"], [10, "C#4"], [14, "F#3"]]
            : [[3, "C#4"], [6, "F#3"], [9, "C#4"], [11, "F#3"], [14, "C#4"], [15, "F#3"]];
        for (const [s, n] of congas) conga(drums, c.at(b, s), { note: n, gain: 0.32, rand });

        // F# minor bass.
        const bass =
          b % 2 === 0
            ? [[0, "F#1", 2.5], [3, "F#2", 1], [6, "F#1", 1.5], [10, "C#2", 2], [14, "F#2", 1]]
            : [[0, "F#1", 2.5], [3, "F#2", 1], [6, "F#1", 1.5], [10, "A1", 1.5], [12, "C#2", 1.5], [14, "F#2", 1]];
        for (const [s, n, len] of bass) note(tonal, c.at(b, s), len * c.step, n, "bass", 0.5);

        // Marimba-like motif built on the F# minor triad.
        const motif =
          b % 2 === 0
            ? [[0, "F#4"], [3, "A4"], [6, "C#5"], [8, "F#5"], [10, "C#5"], [13, "A4"]]
            : [[0, "F#4"], [3, "A4"], [6, "C#5"], [8, "E5"], [10, "C#5"], [12, "A4"], [14, "F#4"]];
        for (const [s, n] of motif) {
          note(tonal, c.at(b, s), 1.5 * c.step, n, "marimba", 0.34);
          note(send, c.at(b, s), 1.5 * c.step, n, "marimba", 0.34);
        }
        if (b % 4 === 0) chord(tonal, c.at(b, 0), 16 * c.beat - 0.4, ["F#2", "C#3", "F#3", "A3", "C#4"], "pad", 0.11);
      }
      return { echoDelay: 3 * c.step, echoFeedback: 0.3, echoGain: 0.3 };
    },
  },
  {
    file: "disco-house-128-c.mp3",
    title: "Disco house groove, 128 BPM, C major (8B)",
    bpm: 128,
    seed: 0x8b128,
    render(drums, tonal, send, rand) {
      const c = clock(128);
      // I - IV - V - I, one bar each, with simple close voicings.
      const progression = [
        { root: ["C2", "C3"], chord: ["C4", "E4", "G4", "C5"] },
        { root: ["F1", "F2"], chord: ["C4", "F4", "A4", "C5"] },
        { root: ["G1", "G2"], chord: ["B3", "D4", "G4", "B4"] },
        { root: ["C2", "C3"], chord: ["C4", "E4", "G4", "C5"] },
      ];
      for (let b = 0; b < c.bars; b++) {
        const { root, chord: voicing } = progression[b % 4];
        for (const s of [0, 4, 8, 12]) kick(drums, c.at(b, s), { tune: hz("C2"), gain: 1, decay: 0.13, rand });
        for (const s of [2, 6, 10, 14]) hat(drums, c.at(b, s), { gain: 0.17, decay: 0.11, cutoff: 6500, rand });
        for (const s of [1, 3, 5, 7, 9, 11, 13, 15]) hat(drums, c.at(b, s), { gain: 0.06, decay: 0.025, rand });
        for (const s of [4, 12]) clap(drums, c.at(b, s), { gain: 0.38, rand });

        // Octave-jumping disco bass on the chord roots.
        for (let s = 0; s < 16; s += 2) note(tonal, c.at(b, s), 1.4 * c.step, root[(s / 2) % 2], "bass", 0.5);

        // Syncopated house-piano stabs plus a quiet sustained organ bed.
        for (const s of [0, 3, 6, 10, 12]) {
          chord(tonal, c.at(b, s), 1.6 * c.step, voicing, "piano", 0.42);
          chord(send, c.at(b, s), 1.6 * c.step, voicing, "piano", 0.42);
        }
        chord(tonal, c.at(b, 0), 4 * c.beat - 0.05, voicing.slice(0, 3), "organ", 0.08);
      }
      return { echoDelay: 3 * c.step, echoFeedback: 0.25, echoGain: 0.22 };
    },
  },
  {
    file: "ukg-shuffle-132-dm.mp3",
    title: "UK garage 2-step shuffle, 132 BPM, D minor (7A)",
    bpm: 132,
    seed: 0x7a132,
    render(drums, tonal, send, rand) {
      const swing = 0.22;
      const c = clock(132, swing);
      for (let b = 0; b < c.bars; b++) {
        // 2-step kick: 1 and the "and" of 2, with a skip into the next bar.
        for (const s of b % 2 === 0 ? [0, 6] : [0, 6, 11]) kick(drums, c.at(b, s), { tune: hz("D2"), gain: 1, decay: 0.12, punch: 3, rand });
        for (const s of [4, 12]) snare(drums, c.at(b, s), { gain: 0.5, tune: hz("A3"), rand });
        // Swung 16th hats: accents on the off-beats.
        for (let s = 0; s < 16; s++) {
          const g = s % 4 === 2 ? 0.2 : s % 2 === 0 ? 0.09 : 0.075;
          hat(drums, c.at(b, s), { gain: g, decay: s % 4 === 2 ? 0.05 : 0.025, rand });
        }

        // Sub bass on D, with the fifth and minor third as passing tones.
        const sub =
          b % 2 === 0
            ? [[0, "D2", 3], [6, "D2", 2], [10, "D2", 1.5], [14, "A1", 1.5]]
            : [[0, "D2", 3], [6, "D2", 2], [11, "F2", 1.5], [14, "A1", 1.5]];
        for (const [s, n, len] of sub) note(tonal, c.at(b, s), len * c.step, n, "sub", 0.62);

        // Dm organ stabs on swung off-beats.
        const dm = ["D4", "F4", "A4", "D5"];
        for (const s of b % 2 === 0 ? [2, 7, 10] : [3, 6, 13]) {
          chord(tonal, c.at(b, s), 1.2 * c.step, dm, "organ", 0.36);
          chord(send, c.at(b, s), 1.2 * c.step, dm, "organ", 0.36);
        }
        if (b % 4 === 0) chord(tonal, c.at(b, 0), 16 * c.beat - 0.4, ["D3", "A3", "D4", "F4", "A4"], "pad", 0.09);
      }
      return { echoDelay: 3 * c.step, echoFeedback: 0.3, echoGain: 0.28 };
    },
  },
];

// ---------------------------------------------------------------------------
// Render, normalise, write WAV, encode MP3
// ---------------------------------------------------------------------------

function render(track, targetPeakDb) {
  const rand = mulberry32(track.seed);
  const drums = new Float64Array(TOTAL);
  const tonal = new Float64Array(TOTAL);
  const send = new Float64Array(TOTAL);
  const { echoDelay, echoFeedback, echoGain } = track.render(drums, tonal, send, rand);
  const wet = echo(send, echoDelay, echoFeedback);

  const mix = new Float64Array(TOTAL);
  // DC blocker (one-pole high-pass around 15 Hz) on the summed bus.
  const r = 1 - (TWO_PI * 15) / SR;
  let x1 = 0;
  let y1 = 0;
  for (let i = 0; i < TOTAL; i++) {
    const x = drums[i] + tonal[i] + wet[i] * echoGain;
    y1 = x - x1 + r * y1;
    x1 = x;
    mix[i] = y1;
  }

  const fade = Math.round(FADE_S * SR);
  for (let i = 0; i < fade; i++) {
    const g = i / fade;
    mix[i] *= g;
    mix[TOTAL - 1 - i] *= g;
  }

  let peak = 0;
  for (let i = 0; i < TOTAL; i++) peak = Math.max(peak, Math.abs(mix[i]));
  const gain = 10 ** (targetPeakDb / 20) / peak;
  let sumSq = 0;
  for (let i = 0; i < TOTAL; i++) {
    mix[i] *= gain;
    sumSq += mix[i] * mix[i];
  }
  return { mix, rmsDb: 10 * Math.log10(sumSq / TOTAL) };
}

function wav16(samples) {
  const data = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767)));
    data.writeInt16LE(v, i * 2);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16); // fmt chunk size
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(SR, 24);
  header.writeUInt32LE(SR * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write("data", 36, "ascii");
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { maxBuffer: 256 * 1024 * 1024, ...opts });
  if (res.error) throw new Error(`${cmd} failed to start: ${res.error.message}`);
  if (res.status !== 0) throw new Error(`${cmd} exited ${res.status}: ${res.stderr?.toString().trim()}`);
  return res.stdout;
}

function encodeMp3(wavPath, mp3Path, title) {
  run("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-i", wavPath,
    "-map_metadata", "-1",
    "-metadata", `title=${title}`,
    "-metadata", "artist=MixInKey mock audio",
    "-metadata", "comment=Original synthesized audio (scripts/generate-mock-audio.mjs). No samples.",
    "-ac", "1", "-ar", String(SR),
    "-c:a", "libmp3lame", "-b:a", MP3_BITRATE,
    "-fflags", "+bitexact", "-flags:a", "+bitexact",
    mp3Path,
  ]);
}

/** Decode the MP3 back to float PCM and return its true sample peak (dBFS). */
function decodedPeakDb(mp3Path) {
  const raw = run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-i", mp3Path, "-ac", "1", "-ar", String(SR), "-f", "f32le", "-"]);
  const pcm = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 4));
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
  return { peakDb: 20 * Math.log10(peak), seconds: pcm.length / SR };
}

function main() {
  run("ffmpeg", ["-hide_banner", "-version"]);
  mkdirSync(OUT_DIR, { recursive: true });
  mkdirSync(SCRATCH_DIR, { recursive: true });
  console.log(`Rendering ${TRACKS.length} clips (${DURATION_S}s, ${SR} Hz mono) -> ${relative(process.cwd(), OUT_DIR) || "."}`);
  console.log(`Scratch WAVs: ${SCRATCH_DIR}\n`);

  const rows = [];
  for (const track of TRACKS) {
    const t0 = Date.now();
    const wavPath = join(SCRATCH_DIR, track.file.replace(/\.mp3$/, ".wav"));
    const mp3Path = join(OUT_DIR, track.file);
    // MP3 encoding can overshoot the PCM peak slightly; back off if the
    // decoded file would get within 0.1 dB of full scale.
    let target = TARGET_PEAK_DBFS;
    let result;
    for (let attempt = 0; attempt < 4; attempt++) {
      const { mix, rmsDb } = render(track, target);
      writeFileSync(wavPath, wav16(mix));
      encodeMp3(wavPath, mp3Path, track.title);
      const decoded = decodedPeakDb(mp3Path);
      result = { rmsDb, ...decoded };
      if (decoded.peakDb <= -0.1) break;
      target -= decoded.peakDb + 0.3;
    }
    const bytes = statSync(mp3Path).size;
    if (bytes > MAX_BYTES) throw new Error(`${track.file} is ${bytes} bytes (limit ${MAX_BYTES})`);
    const sha = createHash("sha256").update(readFileSync(mp3Path)).digest("hex").slice(0, 12);
    rows.push([
      track.file,
      `${track.bpm}`,
      `${(bytes / 1024).toFixed(1)} KB`,
      `${result.seconds.toFixed(2)}s`,
      `${target.toFixed(1)} dB`,
      `${result.peakDb.toFixed(2)} dB`,
      `${result.rmsDb.toFixed(1)} dB`,
      sha,
      `${((Date.now() - t0) / 1000).toFixed(1)}s`,
    ]);
  }

  const head = ["file", "bpm", "size", "decoded", "pcm peak", "mp3 peak", "rms", "sha256", "time"];
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells) => cells.map((c, i) => c.padEnd(widths[i])).join("  ");
  console.log(line(head));
  console.log(widths.map((w) => "-".repeat(w)).join("  "));
  for (const r of rows) console.log(line(r));
  console.log("\nDone. Check detection with: node scripts/check-mock-audio.mjs");
}

main();
