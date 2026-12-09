/**
 * Synthesized preview clips for mock mode: four 30-second grooves rendered
 * in memory from oscillators, additive partials and seeded noise — original,
 * royalty-free audio, deterministic down to the sample, never stored in git.
 *
 * Used by the mock Deezer preview CDN fixture (`lib/mock/providers/deezer.ts`,
 * which feeds the in-browser Essentia fallback), the mock-only route
 * `app/api/mock/audio/[clip]/route.ts` (browser playback), and the scripts
 * `scripts/check-mock-audio.mjs` (Essentia accuracy) and
 * `scripts/generate-mock-audio.mjs` (write WAVs to listen to).
 *
 * Keep this file import-free and erasable-syntax TypeScript (no enums or
 * parameter properties): plain Node imports it from the scripts via type
 * stripping.
 *
 * Key exports: `MOCK_AUDIO_CLIPS` (intended BPM/key per clip), `MockAudioClip`,
 * `isMockAudioClip`, `renderClip` (Float32 samples), `mockClipWav` (cached
 * 16-bit WAV bytes), `SAMPLE_RATE`.
 */

export const SAMPLE_RATE = 44100;
const DURATION_S = 30;
const TOTAL = SAMPLE_RATE * DURATION_S;
const FADE_S = 0.02;
const TARGET_PEAK_DBFS = -1;
const TWO_PI = 2 * Math.PI;

/** What each clip is meant to be; the Essentia check compares detection against this. */
export const MOCK_AUDIO_CLIPS = {
  "deep-house-122-am": { bpm: 122, key: "A minor", camelot: "8A", title: "Deep house groove" },
  "afro-house-124-fsm": { bpm: 124, key: "F# minor", camelot: "11A", title: "Afro house groove" },
  "disco-house-128-c": { bpm: 128, key: "C major", camelot: "8B", title: "Disco house groove" },
  "ukg-shuffle-132-dm": { bpm: 132, key: "D minor", camelot: "7A", title: "UK garage 2-step shuffle" },
} as const;

export type MockAudioClip = keyof typeof MOCK_AUDIO_CLIPS;

export function isMockAudioClip(value: string): value is MockAudioClip {
  return Object.hasOwn(MOCK_AUDIO_CLIPS, value);
}

// ─── Basics: PRNG, pitch, filters ────────────────────────────────────────────

type Rand = () => number;

/** mulberry32: tiny deterministic PRNG returning floats in [0, 1). */
function mulberry32(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PITCH_CLASS: Record<string, number> = {
  C: 0, "C#": 1, D: 2, "D#": 3, E: 4, F: 5, "F#": 6, G: 7, "G#": 8, A: 9, "A#": 10, B: 11,
};

/** "A3" → Hz. */
function hz(name: string): number {
  const m = /^([A-G]#?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`Bad note name: ${name}`);
  return 440 * 2 ** ((12 * (Number(m[2]) + 1) + PITCH_CLASS[m[1]] - 69) / 12);
}

/** RBJ-cookbook biquad (direct form I). */
class Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
  x1 = 0;
  x2 = 0;
  y1 = 0;
  y2 = 0;

  constructor(type: "lowpass" | "highpass" | "bandpass", freq: number, q = Math.SQRT1_2) {
    const w0 = (TWO_PI * freq) / SAMPLE_RATE;
    const cos = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const [b0, b1, b2] =
      type === "lowpass"
        ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2]
        : type === "highpass"
          ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]
          : [alpha, 0, -alpha];
    const a0 = 1 + alpha;
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = (-2 * cos) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  process(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

type Buf = Float64Array;

function add(buf: Buf, index: number, value: number): void {
  if (index >= 0 && index < TOTAL) buf[index] += value;
}

// ─── Drum voices ─────────────────────────────────────────────────────────────

/** Sine kick with a pitch drop, tuned so its tail sits on a scale tone. */
function kick(buf: Buf, t: number, o: { tune: number; gain?: number; decay?: number; punch?: number; rand: Rand }): void {
  const { tune, gain = 1, decay = 0.16, punch = 3.5, rand } = o;
  const start = Math.round(t * SAMPLE_RATE);
  const len = Math.round(decay * 5 * SAMPLE_RATE);
  const clickLen = Math.round(0.002 * SAMPLE_RATE);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const tt = i / SAMPLE_RATE;
    phase += (TWO_PI * tune * (1 + punch * Math.exp(-tt / 0.028))) / SAMPLE_RATE;
    let s = Math.sin(phase) * Math.min(1, tt / 0.0015) * Math.exp(-tt / decay);
    if (i < clickLen) s += 0.25 * (rand() * 2 - 1) * (1 - i / clickLen);
    add(buf, start + i, s * gain);
  }
}

/** Filtered-noise hat. Short decay = closed, long decay = open. */
function hat(buf: Buf, t: number, o: { gain?: number; decay?: number; cutoff?: number; rand: Rand }): void {
  const { gain = 0.2, decay = 0.04, cutoff = 7500, rand } = o;
  const start = Math.round(t * SAMPLE_RATE);
  const len = Math.round(decay * 6 * SAMPLE_RATE);
  const hp1 = new Biquad("highpass", cutoff, 0.9);
  const hp2 = new Biquad("highpass", cutoff, 0.9);
  for (let i = 0; i < len; i++) {
    const tt = i / SAMPLE_RATE;
    const env = Math.min(1, tt / 0.0008) * Math.exp(-tt / decay);
    add(buf, start + i, hp2.process(hp1.process(rand() * 2 - 1)) * env * gain);
  }
}

/** Shaker: band-passed noise with a soft attack. */
function shaker(buf: Buf, t: number, o: { gain?: number; decay?: number; rand: Rand }): void {
  const { gain = 0.1, decay = 0.035, rand } = o;
  const start = Math.round(t * SAMPLE_RATE);
  const len = Math.round((decay * 6 + 0.01) * SAMPLE_RATE);
  const bp = new Biquad("bandpass", 6500, 1.1);
  const hp = new Biquad("highpass", 3500, 0.7);
  for (let i = 0; i < len; i++) {
    const tt = i / SAMPLE_RATE;
    const env = Math.min(1, tt / 0.008) * Math.exp(-Math.max(0, tt - 0.008) / decay);
    add(buf, start + i, hp.process(bp.process(rand() * 2 - 1)) * env * gain);
  }
}

/** Clap: three quick band-passed noise bursts and a short tail. */
function clap(buf: Buf, t: number, o: { gain?: number; tail?: number; rand: Rand }): void {
  const { gain = 0.4, tail = 0.09, rand } = o;
  const start = Math.round(t * SAMPLE_RATE);
  const len = Math.round((0.03 + tail * 6) * SAMPLE_RATE);
  const bp = new Biquad("bandpass", 1300, 1.3);
  const hp = new Biquad("highpass", 700, 0.7);
  for (let i = 0; i < len; i++) {
    const tt = i / SAMPLE_RATE;
    let env = 0;
    for (const off of [0, 0.011, 0.022]) {
      if (tt >= off) env = Math.max(env, Math.exp(-(tt - off) / 0.004));
    }
    if (tt >= 0.026) env = Math.max(env, 0.8 * Math.exp(-(tt - 0.026) / tail));
    add(buf, start + i, hp.process(bp.process(rand() * 2 - 1)) * env * gain * 2.2);
  }
}

/** Snare: tuned body plus noise. */
function snare(buf: Buf, t: number, o: { gain?: number; tune?: number; rand: Rand }): void {
  const { gain = 0.45, tune = 220, rand } = o;
  const start = Math.round(t * SAMPLE_RATE);
  const len = Math.round(0.35 * SAMPLE_RATE);
  const bp = new Biquad("bandpass", 3200, 0.8);
  const hp = new Biquad("highpass", 1200, 0.7);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const tt = i / SAMPLE_RATE;
    phase += (TWO_PI * tune * (1 + 0.5 * Math.exp(-tt / 0.01))) / SAMPLE_RATE;
    const body = Math.sin(phase) * Math.exp(-tt / 0.05) * 0.55;
    const noise = hp.process(bp.process(rand() * 2 - 1)) * Math.exp(-tt / 0.07) * 1.4;
    add(buf, start + i, (body + noise) * Math.min(1, tt / 0.0008) * gain);
  }
}

/** Conga-ish pitched blip, tuned to a scale tone. */
function conga(buf: Buf, t: number, o: { note: string; gain?: number; decay?: number; rand: Rand }): void {
  const { note: name, gain = 0.25, decay = 0.09, rand } = o;
  const start = Math.round(t * SAMPLE_RATE);
  const len = Math.round(decay * 6 * SAMPLE_RATE);
  const f0 = hz(name);
  const bp = new Biquad("bandpass", 2500, 1.2);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const tt = i / SAMPLE_RATE;
    phase += (TWO_PI * f0 * (1 + 0.35 * Math.exp(-tt / 0.012))) / SAMPLE_RATE;
    const tone = Math.sin(phase) * Math.exp(-tt / decay);
    const slap = bp.process(rand() * 2 - 1) * Math.exp(-tt / 0.006) * 0.6;
    add(buf, start + i, (tone + slap) * Math.min(1, tt / 0.001) * gain);
  }
}

// ─── Tonal voices: additive synthesis (no aliasing, exact pitch) ─────────────

/** Partials are [ratio, amplitude, extra decay τ?]; ADSR in seconds; `detune` adds a ±cents voice pair. */
interface Voice {
  partials: [number, number, number?][];
  a: number;
  d: number;
  s: number;
  r: number;
  detune?: number;
}

const VOICES: Record<string, Voice> = {
  bass: { partials: [[1, 1], [2, 0.42], [3, 0.16], [4, 0.07]], a: 0.004, d: 0.18, s: 0.55, r: 0.05 },
  sub: { partials: [[1, 1], [2, 0.22], [3, 0.06]], a: 0.006, d: 0.3, s: 0.8, r: 0.06 },
  stab: { partials: [[1, 1], [2, 0.5, 0.25], [3, 0.22, 0.15], [4, 0.14, 0.1], [6, 0.05, 0.06]], a: 0.004, d: 0.16, s: 0.3, r: 0.12, detune: 6 },
  organ: { partials: [[1, 1], [2, 0.6], [3, 0.28], [4, 0.2], [6, 0.06]], a: 0.004, d: 0.1, s: 0.55, r: 0.07, detune: 4 },
  piano: { partials: [[1, 1, 1.2], [2, 0.55, 0.7], [3, 0.3, 0.45], [4, 0.2, 0.3], [5, 0.1, 0.22], [6, 0.06, 0.18], [7, 0.03, 0.14]], a: 0.002, d: 0.5, s: 0.25, r: 0.12 },
  marimba: { partials: [[1, 1, 0.45], [4, 0.3, 0.045]], a: 0.0015, d: 0.5, s: 0, r: 0.08 },
  pad: { partials: [[1, 1], [2, 0.3], [3, 0.1], [4, 0.05]], a: 0.9, d: 0.5, s: 0.9, r: 1.0, detune: 5 },
};

function note(buf: Buf, t: number, dur: number, name: string, voiceName: string, gain = 0.3): void {
  const v = VOICES[voiceName];
  const start = Math.round(t * SAMPLE_RATE);
  const len = Math.round((dur + v.r * 5) * SAMPLE_RATE);
  const f0 = hz(name);
  const detunes = v.detune ? [-v.detune, v.detune] : [0];
  // Recursive sinusoids (y[n] = 2cos(w)·y[n-1] − y[n-2], starting at sin(0)) with
  // multiplicative decay: an order of magnitude cheaper than Math.sin/exp per sample.
  const specs = detunes.flatMap((cents) => {
    const f = f0 * 2 ** (cents / 1200);
    return v.partials
      .filter(([ratio]) => f * ratio <= 16000)
      .map(([ratio, amp, tau]) => ({ w: (TWO_PI * f * ratio) / SAMPLE_RATE, amp: amp / detunes.length, tau }));
  });
  const n = specs.length;
  const c = Float64Array.from(specs, (p) => 2 * Math.cos(p.w));
  const y1 = Float64Array.from(specs, (p) => -Math.sin(p.w));
  const y2 = Float64Array.from(specs, (p) => -Math.sin(2 * p.w));
  const amp = Float64Array.from(specs, (p) => p.amp);
  const decay = Float64Array.from(specs, (p) => (p.tau ? Math.exp(-1 / (p.tau * SAMPLE_RATE)) : 1));
  const releaseLevel = v.s + (1 - v.s) * Math.exp(-Math.max(0, dur - v.a) / v.d);
  const decayStep = Math.exp(-1 / (v.d * SAMPLE_RATE));
  const releaseStep = Math.exp(-1 / (v.r * SAMPLE_RATE));
  let decayed = 1;
  let released = releaseLevel;
  for (let i = 0; i < len; i++) {
    const tt = i / SAMPLE_RATE;
    let env: number;
    if (tt < v.a) env = tt / v.a;
    else if (tt < dur) {
      env = v.s + (1 - v.s) * decayed;
      decayed *= decayStep;
    } else {
      env = released;
      released *= releaseStep;
      if (env < 1e-5) break;
    }
    let s = 0;
    for (let k = 0; k < n; k++) {
      const y = c[k] * y1[k] - y2[k];
      y2[k] = y1[k];
      y1[k] = y;
      s += amp[k] * y;
      amp[k] *= decay[k];
    }
    add(buf, start + i, s * env * gain);
  }
}

/** A chord; a note may be `[name, relativeGain]`. */
function chord(buf: Buf, t: number, dur: number, names: (string | [string, number])[], voice: string, gain: number): void {
  for (const n of names) {
    const [name, g] = Array.isArray(n) ? n : [n, 1];
    note(buf, t, dur, name, voice, (gain * g) / Math.sqrt(names.length));
  }
}

// ─── Mix helpers ─────────────────────────────────────────────────────────────

/** Tempo-synced feedback echo (wet signal only), with damping. */
function echo(src: Buf, delayS: number, feedback: number, damp = 0.35): Buf {
  const d = Math.round(delayS * SAMPLE_RATE);
  const wet = new Float64Array(TOTAL);
  let lp = 0;
  for (let i = d; i < TOTAL; i++) {
    lp += damp * (src[i - d] + feedback * wet[i - d] - lp);
    wet[i] = lp;
  }
  return wet;
}

/** Step clock: 16 steps per bar, optional swing on odd 16ths. */
function clock(bpm: number, swing = 0) {
  const beat = 60 / bpm;
  const step = beat / 4;
  const bar = beat * 4;
  return {
    beat,
    step,
    bars: Math.ceil(DURATION_S / bar) + 1,
    at: (barIndex: number, s: number) => barIndex * bar + s * step + (Math.floor(s) % 2 === 1 ? swing * step : 0),
  };
}

// ─── The four grooves ────────────────────────────────────────────────────────

interface Echo {
  echoDelay: number;
  echoFeedback: number;
  echoGain: number;
}

type Score = [step: number, note: string, len?: number];

interface Recipe {
  seed: number;
  render(drums: Buf, tonal: Buf, send: Buf, rand: Rand): Echo;
}

const RECIPES: Record<MockAudioClip, Recipe> = {
  "deep-house-122-am": {
    seed: 0x8a122,
    render(drums, tonal, send, rand) {
      const c = clock(122);
      for (let b = 0; b < c.bars; b++) {
        for (const s of [0, 4, 8, 12]) kick(drums, c.at(b, s), { tune: hz("A1"), decay: 0.15, rand });
        for (const s of [2, 6, 10, 14]) hat(drums, c.at(b, s), { gain: 0.2, decay: 0.035, rand });
        for (const s of [1, 3, 5, 7, 9, 11, 13, 15]) shaker(drums, c.at(b, s), { gain: 0.045, rand });
        for (const s of [4, 12]) clap(drums, c.at(b, s), { gain: 0.42, rand });

        // Rolling bassline on the tonic and fifth.
        const bass: Score[] =
          b % 2 === 0
            ? [[2, "A1", 1.5], [3, "A2", 0.8], [6, "A1", 1.5], [7, "E2", 0.8], [10, "A1", 1.5], [11, "A2", 0.8], [14, "E2", 1.5]]
            : [[2, "A1", 1.5], [3, "A2", 0.8], [6, "A1", 1.5], [7, "E2", 0.8], [10, "A1", 1.5], [12, "E2", 0.8], [14, "A2", 1.5]];
        for (const [s, n, len = 1] of bass) note(tonal, c.at(b, s), len * c.step, n, "bass", 0.55);

        // Soft Am7 stabs (the 7th kept quiet so the A-minor triad dominates).
        const am7: (string | [string, number])[] = ["A3", "C4", "E4", ["G4", 0.45], "A4"];
        for (const s of b % 2 === 0 ? [3, 10] : [3, 6, 13]) {
          chord(tonal, c.at(b, s), 1.5 * c.step, am7, "stab", 0.36);
          chord(send, c.at(b, s), 1.5 * c.step, am7, "stab", 0.36);
        }
        if (b % 4 === 0) chord(tonal, c.at(b, 0), 16 * c.beat - 0.4, ["A2", "E3", "A3", "C4", "E4"], "pad", 0.1);
      }
      return { echoDelay: 3 * c.step, echoFeedback: 0.32, echoGain: 0.35 };
    },
  },
  "afro-house-124-fsm": {
    seed: 0x11a124,
    render(drums, tonal, send, rand) {
      const c = clock(124);
      for (let b = 0; b < c.bars; b++) {
        for (const s of [0, 4, 8, 12]) kick(drums, c.at(b, s), { tune: hz("F#1"), decay: 0.15, rand });
        for (let s = 0; s < 16; s++) {
          const accent = s % 4 === 2 ? 1 : s % 2 === 1 ? 0.55 : 0.3;
          shaker(drums, c.at(b, s), { gain: 0.11 * accent, rand });
        }
        for (const s of [4, 12]) clap(drums, c.at(b, s), { gain: 0.22, tail: 0.07, rand });
        // Syncopated conga figure on F# and C#.
        const congas: Score[] =
          b % 2 === 0
            ? [[3, "C#4"], [6, "F#3"], [7, "F#3"], [10, "C#4"], [14, "F#3"]]
            : [[3, "C#4"], [6, "F#3"], [9, "C#4"], [11, "F#3"], [14, "C#4"], [15, "F#3"]];
        for (const [s, n] of congas) conga(drums, c.at(b, s), { note: n, gain: 0.32, rand });

        const bass: Score[] =
          b % 2 === 0
            ? [[0, "F#1", 2.5], [3, "F#2", 1], [6, "F#1", 1.5], [10, "C#2", 2], [14, "F#2", 1]]
            : [[0, "F#1", 2.5], [3, "F#2", 1], [6, "F#1", 1.5], [10, "A1", 1.5], [12, "C#2", 1.5], [14, "F#2", 1]];
        for (const [s, n, len = 1] of bass) note(tonal, c.at(b, s), len * c.step, n, "bass", 0.5);

        // Marimba-like motif built on the F# minor triad.
        const motif: Score[] =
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
  "disco-house-128-c": {
    seed: 0x8b128,
    render(drums, tonal, send, rand) {
      const c = clock(128);
      // I - IV - V - I, one bar each, with simple close voicings.
      const progression = [
        { root: ["C2", "C3"], voicing: ["C4", "E4", "G4", "C5"] },
        { root: ["F1", "F2"], voicing: ["C4", "F4", "A4", "C5"] },
        { root: ["G1", "G2"], voicing: ["B3", "D4", "G4", "B4"] },
        { root: ["C2", "C3"], voicing: ["C4", "E4", "G4", "C5"] },
      ];
      for (let b = 0; b < c.bars; b++) {
        const { root, voicing } = progression[b % 4];
        for (const s of [0, 4, 8, 12]) kick(drums, c.at(b, s), { tune: hz("C2"), decay: 0.13, rand });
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
  "ukg-shuffle-132-dm": {
    seed: 0x7a132,
    render(drums, tonal, send, rand) {
      const c = clock(132, 0.22);
      for (let b = 0; b < c.bars; b++) {
        // 2-step kick: 1 and the "and" of 2, with a skip into the next bar.
        for (const s of b % 2 === 0 ? [0, 6] : [0, 6, 11]) kick(drums, c.at(b, s), { tune: hz("D2"), decay: 0.12, punch: 3, rand });
        for (const s of [4, 12]) snare(drums, c.at(b, s), { gain: 0.5, tune: hz("A3"), rand });
        // Swung 16th hats: accents on the off-beats.
        for (let s = 0; s < 16; s++) {
          const g = s % 4 === 2 ? 0.2 : s % 2 === 0 ? 0.09 : 0.075;
          hat(drums, c.at(b, s), { gain: g, decay: s % 4 === 2 ? 0.05 : 0.025, rand });
        }

        // Sub bass on D, with the fifth and minor third as passing tones.
        const sub: Score[] =
          b % 2 === 0
            ? [[0, "D2", 3], [6, "D2", 2], [10, "D2", 1.5], [14, "A1", 1.5]]
            : [[0, "D2", 3], [6, "D2", 2], [11, "F2", 1.5], [14, "A1", 1.5]];
        for (const [s, n, len = 1] of sub) note(tonal, c.at(b, s), len * c.step, n, "sub", 0.62);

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
};

// ─── Render + encode ─────────────────────────────────────────────────────────

/** Renders a clip: mono, `SAMPLE_RATE` Hz, 30 s, peak-normalised to −1 dBFS, 20 ms fades. */
export function renderClip(clip: MockAudioClip): Float32Array {
  const recipe = RECIPES[clip];
  const drums = new Float64Array(TOTAL);
  const tonal = new Float64Array(TOTAL);
  const send = new Float64Array(TOTAL);
  const { echoDelay, echoFeedback, echoGain } = recipe.render(drums, tonal, send, mulberry32(recipe.seed));
  const wet = echo(send, echoDelay, echoFeedback);

  // Sum with a one-pole DC blocker (~15 Hz).
  const mix = new Float64Array(TOTAL);
  const r = 1 - (TWO_PI * 15) / SAMPLE_RATE;
  let x1 = 0;
  let y1 = 0;
  for (let i = 0; i < TOTAL; i++) {
    const x = drums[i] + tonal[i] + wet[i] * echoGain;
    y1 = x - x1 + r * y1;
    x1 = x;
    mix[i] = y1;
  }

  const fade = Math.round(FADE_S * SAMPLE_RATE);
  for (let i = 0; i < fade; i++) {
    mix[i] *= i / fade;
    mix[TOTAL - 1 - i] *= i / fade;
  }

  let peak = 0;
  for (let i = 0; i < TOTAL; i++) peak = Math.max(peak, Math.abs(mix[i]));
  const gain = 10 ** (TARGET_PEAK_DBFS / 20) / peak;
  const out = new Float32Array(TOTAL);
  for (let i = 0; i < TOTAL; i++) out[i] = mix[i] * gain;
  return out;
}

/** 16-bit PCM mono WAV. */
export function encodeWav(samples: Float32Array, sampleRate = SAMPLE_RATE): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  ascii(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), true);
  }
  return bytes;
}

const wavCache: Map<MockAudioClip, Uint8Array> = ((globalThis as { __mixinkeyMockAudio?: Map<MockAudioClip, Uint8Array> })
  .__mixinkeyMockAudio ??= new Map());

/** WAV bytes for a clip, rendered once per process (~2.6 MB each). */
export function mockClipWav(clip: MockAudioClip): Uint8Array {
  let wav = wavCache.get(clip);
  if (!wav) {
    wav = encodeWav(renderClip(clip));
    wavCache.set(clip, wav);
  }
  return wav;
}
