/**
 * Royalty-free test songs for the Studio, synthesized from oscillators and
 * seeded noise: drums, bass, chords and a formant-synth "singer", with a known
 * BPM, key and bar-by-bar arrangement. Deterministic down to the sample and
 * never stored in git; tests and the e2e flow render them on demand.
 *
 * Import-free, erasable-syntax TypeScript so plain Node can import it through
 * type stripping (`qa/e2e/studio.test.mjs`).
 *
 * Key exports: `STUDIO_FIXTURES` (what each song is), `renderFixture`.
 */

export const FIXTURE_SAMPLE_RATE = 44100;

type Part = "drums" | "bass" | "chords" | "vocal";

export interface FixtureSpec {
  title: string;
  artist: string;
  bpm: number;
  /** Camelot key, for checking detection. */
  camelot: string;
  /** Root note of the minor key, MIDI number (bass octave). */
  root: number;
  /** Parts playing in each bar. */
  bars: Part[][];
}

const INTRO: Part[] = ["drums", "bass"];
const FULL: Part[] = ["drums", "bass", "chords"];

export const STUDIO_FIXTURES = {
  /** The vocal donor: 120 BPM, B minor (10A), the singer in bars 5–12. */
  "vocal-120-bm": {
    title: "Glass Choir",
    artist: "Studio Fixture",
    bpm: 120,
    camelot: "10A",
    root: 35,
    bars: [
      ...Array(4).fill(INTRO),
      ...Array(8).fill([...FULL, "vocal"]),
      ...Array(4).fill(["drums"]),
    ],
  },
  /** The instrumental: 124 BPM, A minor (8A), drums-only intro and a drumless breakdown. */
  "instrumental-124-am": {
    title: "Night Ferry",
    artist: "Studio Fixture",
    bpm: 124,
    camelot: "8A",
    root: 33,
    bars: [
      ...Array(4).fill(["drums"]),
      ...Array(4).fill(INTRO),
      ...Array(4).fill(FULL),
      ...Array(4).fill(["chords"]),
    ],
  },
} satisfies Record<string, FixtureSpec>;

export type StudioFixture = keyof typeof STUDIO_FIXTURES;

const TWO_PI = 2 * Math.PI;
const midiHz = (note: number) => 440 * 2 ** ((note - 69) / 12);

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Two-pole resonator (band-pass) used for the vowel formants. */
function resonator(freq: number, bandwidth: number, rate: number) {
  const r = Math.exp((-Math.PI * bandwidth) / rate);
  const a1 = 2 * r * Math.cos((TWO_PI * freq) / rate);
  const a2 = -r * r;
  const gain = 1 - r;
  let y1 = 0;
  let y2 = 0;
  return (x: number) => {
    const y = gain * x + a1 * y1 + a2 * y2;
    y2 = y1;
    y1 = y;
    return y;
  };
}

const VOWELS = [
  [800, 1150, 2900],
  [400, 2000, 2550],
  [450, 800, 2830],
  [350, 1700, 2700],
];

/** Renders a fixture as 44.1 kHz stereo, plus each part alone (for checking separation). */
export function renderFixture(name: StudioFixture): {
  left: Float32Array;
  right: Float32Array;
  parts: Record<Part, Float32Array>;
  sampleRate: number;
} {
  const spec: FixtureSpec = STUDIO_FIXTURES[name];
  const rate = FIXTURE_SAMPLE_RATE;
  const beat = (60 / spec.bpm) * rate;
  const bar = beat * 4;
  const total = Math.ceil(bar * spec.bars.length);
  const parts: Record<Part, Float32Array> = {
    drums: new Float32Array(total),
    bass: new Float32Array(total),
    chords: new Float32Array(total),
    vocal: new Float32Array(total),
  };
  const rand = mulberry32(spec.root * 977 + spec.bpm);
  // +1 sample so a beat that starts exactly on a bar line (after rounding) belongs to that bar.
  const playing = (part: Part, sample: number) =>
    spec.bars[Math.min(spec.bars.length - 1, Math.floor((sample + 1) / bar))].includes(part);
  // i - v - VI - iv in natural minor, as semitones above the root.
  const progression = [0, 7, 8, 5];

  for (let b = 0; b * beat < total; b++) {
    const start = Math.round(b * beat);
    // Kick on every beat, clap on 2 and 4, hat on the off-beat.
    if (playing("drums", start)) {
      for (let i = 0; i < 0.3 * rate && start + i < total; i++) {
        const t = i / rate;
        const f = 45 + 75 * Math.exp(-t * 30);
        parts.drums[start + i] += 0.9 * Math.sin(TWO_PI * f * t) * Math.exp(-t * 9);
      }
      if (b % 2 === 1) {
        for (let i = 0; i < 0.18 * rate && start + i < total; i++) {
          parts.drums[start + i] += 0.35 * (rand() * 2 - 1) * Math.exp(-(i / rate) * 22);
        }
      }
      const off = Math.round(start + beat / 2);
      let prev = 0;
      for (let i = 0; i < 0.05 * rate && off + i < total; i++) {
        const n = rand() * 2 - 1;
        parts.drums[off + i] += 0.25 * (n - prev) * Math.exp(-(i / rate) * 80);
        prev = n;
      }
    }
  }

  for (let i = 0; i < total; i++) {
    const t = i / rate;
    const barIndex = Math.floor(i / bar);
    const chordRoot = spec.root + progression[barIndex % 4];
    if (playing("bass", i)) {
      const f = midiHz(chordRoot);
      const env = Math.exp(-((i % (beat / 2)) / rate) * 6);
      parts.bass[i] = 0.45 * env * (Math.sin(TWO_PI * f * t) + 0.3 * Math.sin(TWO_PI * 2 * f * t));
    }
    if (playing("chords", i)) {
      let s = 0;
      for (const interval of [12, 15, 19]) {
        const f = midiHz(chordRoot + interval + 12);
        for (let h = 1; h <= 6; h++) s += Math.sin(TWO_PI * f * h * t * (1 + 0.002 * h)) / (h * 1.6);
      }
      parts.chords[i] = 0.06 * s * (0.6 + 0.4 * Math.sin(TWO_PI * 0.25 * t));
    }
  }

  // The singer: a glottal pulse train through vowel formants, one note per beat.
  const melody = [12, 14, 15, 14, 12, 10, 7, 10];
  const vowelFilters = VOWELS.map((vowel) => vowel.map((f) => resonator(f, 90, rate)));
  let phase = 0;
  for (let i = 0; i < total; i++) {
    if (!playing("vocal", i)) continue;
    const beatIndex = Math.floor(i / beat);
    const inBeat = (i % beat) / beat;
    const note = spec.root + 24 + melody[beatIndex % melody.length];
    const vibrato = 1 + 0.012 * Math.sin(TWO_PI * 5.5 * (i / rate));
    phase += (midiHz(note) * vibrato) / rate;
    phase -= Math.floor(phase);
    const pulse = phase < 0.4 ? Math.sin(Math.PI * (phase / 0.4)) ** 2 : 0;
    const formants = vowelFilters[beatIndex % vowelFilters.length];
    const env = Math.min(1, inBeat * 12) * Math.min(1, (1 - inBeat) * 6);
    const voiced = pulse - 0.4 + 0.03 * (rand() * 2 - 1);
    parts.vocal[i] = 2.2 * env * formants.reduce((sum, filter) => sum + filter(voiced), 0);
  }

  const left = new Float32Array(total);
  const right = new Float32Array(total);
  let peak = 0;
  for (let i = 0; i < total; i++) {
    const d = parts.drums[i];
    const c = parts.chords[i];
    left[i] = d + parts.bass[i] + 0.8 * c + parts.vocal[i];
    right[i] = d + parts.bass[i] + 1.2 * c + parts.vocal[i];
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  const gain = peak > 0 ? 0.89 / peak : 1;
  for (let i = 0; i < total; i++) {
    left[i] *= gain;
    right[i] *= gain;
  }
  for (const part of Object.values(parts)) for (let i = 0; i < total; i++) part[i] *= gain;
  return { left, right, parts, sampleRate: rate };
}
