/**
 * The beat the visualizer moves on, pure: a BPM clock (`clock.ts`) that audio
 * onsets (`dsp.ts`'s `OnsetDetector`) pull into line when they are reliable,
 * and that keeps the beat on its own when they aren't (no audio, a
 * breakdown, a room too noisy to hear the kick).
 *
 * - Every onset is compared with the tracked clock's nearest beat: within
 *   `TOLERANCE` of a beat it is a hit and nudges the phase (a phase-locked
 *   loop, gain `PULL`); otherwise a miss.
 * - Steady onsets (at least 5 intervals agreeing within 6%; their mean
 *   averages out the frame-rate quantization) set the tempo: a jump, with
 *   the phase on the latest onset, when it differs from the clock's by more
 *   than 1.5% (a pitched deck, or a track listed at the wrong BPM), else a
 *   quarter of the way per onset, keeping the phase, unless the last 5
 *   onsets all missed: in tempo but off the beat (the clock started off the
 *   kick), so the phase moves onto the latest onset.
 * - `confidence` is the share of the last 4 s of beats that had a hit; at
 *   `LOCK` or above (and at least 4 hits) the beat comes from the audio
 *   (`source: "audio"`), else from the clock (`"clock"`). The beat itself is
 *   always the tracked clock's grid, so a missed kick never drops a beat.
 * - `setClock`: a new track's clock is taken as is while the beat comes from
 *   the clock, with the last track's onsets forgotten, and only for its
 *   tempo's sake while the audio leads (the audio knows the phase better);
 *   `force` (a tap) always takes it.
 *
 * Used by `lib/visualizer/engine.ts`. Key exports: `BeatTracker`,
 * `BeatFrame`, `BeatSource`.
 */
import { beatIndex, beatPeriodMs, clockPhase, normalizeBpm, type BeatClock } from "@/lib/visualizer/clock";

export type BeatSource = "audio" | "clock";

export interface BeatFrame {
  /** A beat landed since the last frame. */
  beat: boolean;
  /** 0 on the beat → 1. */
  phase: number;
  bpm: number;
  source: BeatSource;
  /** 0–1: how well the audio's onsets agree with the beat. */
  confidence: number;
}

const WINDOW_MS = 4000;
/** An onset within this share of a beat period of a beat is a hit. */
const TOLERANCE = 0.2;
/** How far one hit pulls the phase onto it. */
const PULL = 0.3;
const LOCK = 0.5;
const MIN_HITS = 4;
const MIN_INTERVALS = 5;
const STEADY_SPREAD = 0.06;
const RETEMPO = 0.015;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export class BeatTracker {
  private tracked: BeatClock;
  private onsets: { at: number; hit: boolean }[] = [];
  private intervals: number[] = [];
  private lastIndex: number;
  private since: number;
  private source: BeatSource = "clock";

  constructor(clock: BeatClock, at: number) {
    this.tracked = { ...clock };
    this.lastIndex = beatIndex(clock, at);
    this.since = at;
  }

  get clock(): BeatClock {
    return { ...this.tracked };
  }

  setClock(clock: BeatClock, at: number, { force = false } = {}): void {
    if (force || this.source === "clock") {
      this.tracked = { ...clock };
      this.lastIndex = beatIndex(clock, at) - (clockPhase(clock, at) < 0.05 ? 1 : 0);
      // A new track: the last one's onsets would pull the tempo back to it.
      this.onsets = [];
      this.intervals = [];
      this.since = at;
    } else if (Math.abs(clock.bpm - this.tracked.bpm) / this.tracked.bpm > RETEMPO) {
      this.retempo(clock.bpm, at);
    }
  }

  update(at: number, onset: boolean): BeatFrame {
    if (onset) this.onOnset(at);
    this.onsets = this.onsets.filter((o) => at - o.at <= WINDOW_MS);
    const period = beatPeriodMs(this.tracked.bpm);
    const expected = Math.max(1, Math.min(WINDOW_MS, at - this.since) / period);
    const hits = this.onsets.filter((o) => o.hit).length;
    const confidence = Math.min(1, hits / expected);
    this.source = confidence >= LOCK && hits >= MIN_HITS ? "audio" : "clock";
    const index = beatIndex(this.tracked, at);
    const beat = index > this.lastIndex;
    this.lastIndex = Math.max(this.lastIndex, index);
    return { beat, phase: clockPhase(this.tracked, at), bpm: this.tracked.bpm, source: this.source, confidence };
  }

  private retempo(bpm: number, at: number) {
    const emitted = this.lastIndex >= beatIndex(this.tracked, at);
    const phase = clockPhase(this.tracked, at);
    // Same phase, new tempo: no beat is skipped or played twice.
    this.tracked = { bpm, origin: at - phase * beatPeriodMs(bpm) };
    this.lastIndex = beatIndex(this.tracked, at) - (emitted ? 0 : 1);
  }

  private onOnset(at: number) {
    const previous = this.onsets[this.onsets.length - 1];
    if (previous) this.intervals = [...this.intervals, at - previous.at].slice(-12);
    if (this.intervals.length >= MIN_INTERVALS) {
      const mid = median(this.intervals);
      const kept = this.intervals.filter((d) => Math.abs(d - mid) <= mid * STEADY_SPREAD);
      if (kept.length >= MIN_INTERVALS) {
        const bpm = normalizeBpm(60000 / (kept.reduce((a, b) => a + b, 0) / kept.length));
        if (Math.abs(bpm - this.tracked.bpm) / this.tracked.bpm > RETEMPO) {
          this.tracked = { bpm, origin: at };
          this.lastIndex = beatIndex(this.tracked, at) - 1;
          this.since = at;
          this.onsets = [];
        } else {
          this.retempo(this.tracked.bpm + (bpm - this.tracked.bpm) * 0.25, at);
          // In tempo but off the beat: hits alone move the phase, so onsets that all miss would never be heard.
          const recent = this.onsets.slice(-MIN_INTERVALS);
          if (recent.length === MIN_INTERVALS && recent.every((o) => !o.hit)) {
            this.tracked = { ...this.tracked, origin: at };
            this.lastIndex = beatIndex(this.tracked, at) - 1;
          }
        }
      }
    }
    const period = beatPeriodMs(this.tracked.bpm);
    const x = (at - this.tracked.origin) / period;
    const error = (x - Math.round(x)) * period;
    const hit = Math.abs(error) <= TOLERANCE * period;
    if (hit) this.tracked = { ...this.tracked, origin: this.tracked.origin + PULL * error };
    this.onsets.push({ at, hit });
  }
}
