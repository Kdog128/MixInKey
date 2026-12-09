/**
 * Bar grid for a track: BPM plus where the first downbeat falls. Bars are
 * 4/4 and 0-based. `estimateDownbeat` finds the grid phase from an energy
 * envelope: the beat phase where onsets line up best, then the bar phase where
 * arrangement changes (parts coming in or out) line up best, since dance
 * tracks change on bar lines.
 */

export interface BeatGrid {
  bpm: number;
  /** Seconds to the first downbeat (0 ≤ offset < one bar). */
  offset: number;
}

export const beatSeconds = (bpm: number) => 60 / bpm;
export const barSeconds = (bpm: number) => 240 / bpm;

export const barToSeconds = (grid: BeatGrid, bar: number) => grid.offset + bar * barSeconds(grid.bpm);

export const secondsToBar = (grid: BeatGrid, seconds: number) => (seconds - grid.offset) / barSeconds(grid.bpm);

/** Whole bars that fit in `duration` seconds from the first downbeat. */
export const barCount = (grid: BeatGrid, duration: number) =>
  Math.max(0, Math.floor(secondsToBar(grid, duration) + 1e-6));

/** Moves the grid by whole beats, keeping the offset inside one bar. */
export function shiftGrid(grid: BeatGrid, beats: number): BeatGrid {
  const bar = barSeconds(grid.bpm);
  const offset = (((grid.offset + beats * beatSeconds(grid.bpm)) % bar) + bar) % bar;
  return { ...grid, offset };
}

/** Energy per hop of a mono signal (mean square), for onset and section analysis. */
export function energyEnvelope(samples: Float32Array, hop: number): Float32Array {
  const out = new Float32Array(Math.ceil(samples.length / hop));
  for (let h = 0; h < out.length; h++) {
    let sum = 0;
    const end = Math.min(samples.length, (h + 1) * hop);
    for (let i = h * hop; i < end; i++) sum += samples[i] * samples[i];
    out[h] = sum / Math.max(1, end - h * hop);
  }
  return out;
}

/**
 * The grid offset (seconds) that best fits `envelope` (energy per hop of
 * `hopSeconds`) at `bpm`: beat phase from summed onsets, bar phase from the
 * biggest energy changes across bar lines.
 */
export function estimateDownbeat(envelope: Float32Array, hopSeconds: number, bpm: number): number {
  const onset = new Float32Array(envelope.length);
  for (let i = 1; i < envelope.length; i++) onset[i] = Math.max(0, envelope[i] - envelope[i - 1]);
  const beatHops = beatSeconds(bpm) / hopSeconds;

  let bestPhase = 0;
  let bestScore = -1;
  for (let p = 0; p < beatHops; p++) {
    let score = 0;
    for (let t = p; Math.round(t) < onset.length; t += beatHops) score += onset[Math.round(t)];
    if (score > bestScore) {
      bestScore = score;
      bestPhase = p;
    }
  }

  // Mean energy per beat, then the bar phase where the two beats either side of a
  // bar line differ most (two beats each, so a clap on 2 and 4 balances out).
  // Absolute, not relative, difference: a quiet pad swelling mustn't outvote
  // the drums dropping out.
  const beats: number[] = [];
  for (let t = bestPhase; t + beatHops <= envelope.length; t += beatHops) {
    let sum = 0;
    for (let i = Math.round(t); i < Math.round(t + beatHops); i++) sum += envelope[i];
    beats.push(sum / beatHops);
  }
  let bestBar = 0;
  let bestChange = -1;
  for (let j = 0; j < 4; j++) {
    let change = 0;
    for (let b = j + 4; b + 2 <= beats.length; b += 4) {
      const before = beats[b - 2] + beats[b - 1];
      const after = beats[b] + beats[b + 1];
      change += Math.abs(after - before);
    }
    if (change > bestChange * (1 + 1e-9)) {
      bestChange = change;
      bestBar = j;
    }
  }
  return ((bestPhase + bestBar * beatHops) * hopSeconds) % barSeconds(bpm);
}
