/**
 * The BPM clock, pure: the visualizer's beat when there is no audio (or the
 * audio's onsets aren't reliable), locked to the playing track's BPM from the
 * moment it started, and re-phased by a tap.
 *
 * A clock is a tempo and the epoch-ms time of one beat (`origin`); every
 * beat is `origin + n × 60000 / bpm`. Epoch time (not `performance.now()`) so
 * a crowd screen in another window or device reads the same phase from the
 * same numbers.
 *
 * - `trackClock`: the playing track's clock (its BPM, a beat on its start).
 * - `clockPhase` / `beatIndex`: where `at` falls in the beat (0–1) / which beat.
 * - `resync`: a tap is a downbeat — keep the tempo, move the phase onto the
 *   tap, by the smallest shift (a late tap nudges back, an early one forward).
 * - `tapClock`: taps → a clock; once the taps are steady they set the tempo
 *   too (`lib/tap-tempo.ts`), otherwise only the phase.
 * - `beatPulse`: a 0–1 envelope that peaks on the beat and decays.
 *
 * Used by `lib/visualizer/beat.ts`, the visualizer engine and Perform mode's
 * tap pad. Key exports: `BeatClock`, `DEFAULT_BPM`, `trackClock`,
 * `beatPeriodMs`, `clockPhase`, `beatIndex`, `resync`, `tapClock`,
 * `beatPulse`, `normalizeBpm`.
 */
import { tapTempo } from "@/lib/tap-tempo";

export interface BeatClock {
  bpm: number;
  /** Epoch ms of a beat. */
  origin: number;
}

/** Tempo for a track with no BPM: house's home. */
export const DEFAULT_BPM = 124;

/** Folds a tempo into 70–180 BPM (half/double time) and falls back to `DEFAULT_BPM`. */
export function normalizeBpm(bpm: number | null | undefined): number {
  if (bpm == null || !Number.isFinite(bpm) || bpm <= 0) return DEFAULT_BPM;
  let b = bpm;
  while (b < 70) b *= 2;
  while (b > 180) b /= 2;
  return b;
}

export function trackClock(bpm: number | null | undefined, startedAt: number): BeatClock {
  return { bpm: normalizeBpm(bpm), origin: startedAt };
}

export const beatPeriodMs = (bpm: number) => 60000 / bpm;

/** 0 on the beat, rising to 1 just before the next. */
export function clockPhase(clock: BeatClock, at: number): number {
  const period = beatPeriodMs(clock.bpm);
  const x = (at - clock.origin) / period;
  return x - Math.floor(x);
}

export function beatIndex(clock: BeatClock, at: number): number {
  return Math.floor((at - clock.origin) / beatPeriodMs(clock.bpm));
}

/** The clock with a beat on `tapAt`, origin moved by less than half a beat (so the beat count barely moves). */
export function resync(clock: BeatClock, tapAt: number): BeatClock {
  const period = beatPeriodMs(clock.bpm);
  const offset = (((tapAt - clock.origin) % period) + period) % period;
  const shift = offset > period / 2 ? offset - period : offset;
  return { bpm: clock.bpm, origin: clock.origin + shift };
}

/** A clock from taps (epoch ms): steady taps set the tempo, any taps set the phase (the last tap is a beat). */
export function tapClock(clock: BeatClock, taps: readonly number[]): BeatClock {
  const last = taps[taps.length - 1];
  if (last == null) return clock;
  const tapped = tapTempo(taps);
  const bpm = tapped.stable && tapped.bpm != null ? normalizeBpm(tapped.bpm) : clock.bpm;
  return resync({ bpm, origin: clock.origin }, last);
}

/** Peaks at 1 on the beat and decays through it; `sharpness` 4 is a soft breath, 12 a punch. */
export function beatPulse(phase: number, sharpness = 6): number {
  return Math.exp(-Math.max(0, phase) * sharpness);
}
