/**
 * Key-shift suggestions for clashing Camelot keys.
 *
 * `suggestKeyShift` finds the smallest pitch shift (in semitones, key lock on)
 * that makes the incoming track mix with the outgoing one, plus what the same
 * move costs on the pitch fader with key lock off. `getEnergyMoves` lists
 * deliberate Camelot jumps (+1, +2, +7, −1, −2) and the shift that lands the
 * incoming track on each. `describeBeatmatchDrift` covers the reverse: how far
 * a key-lock-off beatmatch drags the key. `transitionKeyShift` adapts the
 * suggestion to Set Planner rows.
 *
 * Used by the Compatibility card and Set Planner transitions through
 * `components/key-shift.tsx`, whose `KeyShiftChip` also fits Perform mode's
 * up-next.
 *
 * One semitone is 7 steps round the wheel (a fifth), so +2 semitones is +2
 * steps, and a pitch shift never changes the letter (minor stays minor).
 */
import {
  getKeyCompatibility,
  parseMusicalKeyString,
  resolveTransitionCamelotKey,
  type CamelotKey,
  type CompatibilityType,
  type KeyCompatibility,
  type TransitionTrackInput,
} from "@/lib/camelot";

/** Largest shift suggested; past ±3 semitones key-lock artifacts get obvious. */
export const MAX_KEY_SHIFT = 3;

/** Key scores at or above this already mix: perfect, relative, ±1 on the wheel. */
export const MIXABLE_KEY_SCORE = 80;

/** Pitch-fader ranges on the DDJ-400 and XDJ-XZ, in percent (100 is WIDE). */
export const TEMPO_RANGES = [6, 10, 16, 100] as const;

export type TempoRange = (typeof TEMPO_RANGES)[number];

/** Key drift (in semitones) below which a key-lock-off beatmatch still sounds in key. */
export const DRIFT_TOLERANCE = 0.25;

export interface KeyShift {
  /** Signed shift for the incoming track with key lock on; tempo is unchanged. */
  semitones: number;
  /** Incoming key after the shift. */
  key: CamelotKey;
  /** Outgoing key → shifted incoming key. */
  compat: KeyCompatibility;
  /** The same shift made on the pitch fader with key lock off, in percent. */
  faderPercent: number;
  /** Incoming BPM after that fader move, when its BPM is known. */
  faderBpm: number | null;
  /** Smallest tempo range the fader move fits in. */
  tempoRange: TempoRange;
}

export interface EnergyMove {
  label: string;
  /** Camelot steps from the outgoing key. */
  steps: number;
  description: string;
  target: CamelotKey;
  /** Shift landing the incoming track on `target` (0 when already there), or null out of reach. */
  shift: KeyShift | null;
}

export const ENERGY_MOVES = [
  { steps: 1, label: "+1 boost", description: "One step clockwise: a gentle lift you can blend." },
  { steps: 2, label: "+2 jump", description: "A whole tone up: a clear energy boost. Keep the overlap short." },
  { steps: 7, label: "+7 lift", description: "A semitone up: the big gear change. Cut on the drop, don't blend." },
  { steps: -1, label: "−1 cool", description: "One step back: eases the room without losing it." },
  { steps: -2, label: "−2 drop", description: "A whole tone down: a clear comedown. Keep the overlap short." },
] as const;

/** Result order when two shifts are the same size: blend quality, then up before down. */
const PREFERENCE: CompatibilityType[] = ["perfect", "relative", "energy_boost", "energy_drop"];

const RESULT_PHRASE: Record<CompatibilityType, string> = {
  perfect: "a perfect match",
  relative: "a relative-key mix",
  energy_boost: "an energy boost",
  energy_drop: "an energy drop",
  adjacent: "an adjacent-key mix",
  compatible: "a two-step jump",
  incompatible: "still a clash",
};

const wheel = (n: number) => ((((n - 1) % 12) + 12) % 12) + 1;

/** `key` moved `steps` round the Camelot wheel, letter unchanged. */
export function stepKey(key: CamelotKey, steps: number): CamelotKey {
  return parseMusicalKeyString(`${wheel(key.number + steps)}${key.letter}`)!;
}

/** `key` pitched by `semitones`. */
export function shiftKey(key: CamelotKey, semitones: number): CamelotKey {
  return stepKey(key, semitones * 7);
}

/** Semitones (−5…+6) that pitch `from` onto `to`, or null when the letters differ. */
export function semitonesBetween(from: CamelotKey, to: CamelotKey): number | null {
  if (from.letter !== to.letter) return null;
  // 7 × 7 ≡ 1 (mod 12), so 7 inverts "semitones → steps" as well.
  const s = ((((to.number - from.number) * 7) % 12) + 12) % 12;
  return s > 6 ? s - 12 : s;
}

/** Pitch-fader change (%) that moves pitch by `semitones` with key lock off. */
export function faderPercent(semitones: number): number {
  return (2 ** (semitones / 12) - 1) * 100;
}

/** Semitones the pitch moves when tempo goes `fromBpm` → `toBpm` with key lock off. */
export function tempoSemitones(fromBpm: number, toBpm: number): number {
  return 12 * Math.log2(toBpm / fromBpm);
}

function makeShift(
  from: CamelotKey,
  to: CamelotKey,
  toBpm: number | null,
  semitones: number
): KeyShift {
  const key = shiftKey(to, semitones);
  const percent = faderPercent(semitones);
  return {
    semitones,
    key,
    compat: getKeyCompatibility(from, key),
    faderPercent: percent,
    faderBpm: toBpm == null ? null : toBpm * (1 + percent / 100),
    tempoRange: TEMPO_RANGES.find((range) => Math.abs(percent) <= range) ?? 100,
  };
}

/** True when the two keys need a shift (or a bridge) to blend. */
export function keysClash(from: CamelotKey, to: CamelotKey): boolean {
  return getKeyCompatibility(from, to).score < MIXABLE_KEY_SCORE;
}

/**
 * Smallest shift of the incoming track (`to`) that makes `from` → `to` mix,
 * or null when the keys already mix or nothing within `max` semitones does.
 */
export function suggestKeyShift(
  from: CamelotKey,
  to: CamelotKey,
  toBpm: number | null = null,
  max: number = MAX_KEY_SHIFT
): KeyShift | null {
  if (!keysClash(from, to)) return null;
  let best: KeyShift | null = null;
  for (let s = -max; s <= max; s++) {
    if (s === 0) continue;
    const shift = makeShift(from, to, toBpm, s);
    if (shift.compat.score < MIXABLE_KEY_SCORE) continue;
    if (
      !best ||
      Math.abs(s) < Math.abs(best.semitones) ||
      (Math.abs(s) === Math.abs(best.semitones) &&
        PREFERENCE.indexOf(shift.compat.type) < PREFERENCE.indexOf(best.compat.type))
    ) {
      best = shift;
    }
  }
  return best;
}

/** Every energy move from `from`, with the incoming-track shift that reaches it. */
export function getEnergyMoves(
  from: CamelotKey,
  to: CamelotKey,
  toBpm: number | null = null,
  max: number = MAX_KEY_SHIFT
): EnergyMove[] {
  return ENERGY_MOVES.map((move) => {
    const target = stepKey(from, move.steps);
    const s = semitonesBetween(to, target);
    return {
      ...move,
      target,
      shift: s != null && Math.abs(s) <= max ? makeShift(from, to, toBpm, s) : null,
    };
  });
}

/** Key shift for a Set Planner transition, or null when it mixes or keys are missing. */
export function transitionKeyShift(
  outgoing: TransitionTrackInput,
  incoming: TransitionTrackInput
): { from: CamelotKey; shift: KeyShift } | null {
  const from = resolveTransitionCamelotKey(outgoing);
  const to = resolveTransitionCamelotKey(incoming);
  const shift = from && to ? suggestKeyShift(from, to, incoming.bpm) : null;
  return from && shift ? { from, shift } : null;
}

/** "+1", "−2" (true minus sign). */
export function formatSemitones(semitones: number): string {
  return `${semitones < 0 ? "−" : "+"}${Math.abs(semitones)}`;
}

/** "+5.9%", "−10.9%". */
export function formatPercent(percent: number): string {
  return `${percent < 0 ? "−" : "+"}${Math.abs(percent).toFixed(1)}%`;
}

/** "Shift Track 2 +1 semitone, then 4A → 5A is an energy boost." */
export function describeKeyShift(from: CamelotKey, shift: KeyShift, track = "Track 2"): string {
  const unit = Math.abs(shift.semitones) === 1 ? "semitone" : "semitones";
  return `Shift ${track} ${formatSemitones(shift.semitones)} ${unit}, then ${from.label} → ${shift.key.label} is ${RESULT_PHRASE[shift.compat.type]}.`;
}

/** "+5.9% on the pitch fader, 124 → 131.4 BPM (±6% range)." */
export function describeFaderMove(shift: KeyShift, bpm: number | null): string {
  const range = shift.tempoRange === 100 ? "WIDE range" : `±${shift.tempoRange}% range`;
  const tempo =
    bpm != null && shift.faderBpm != null
      ? `, ${formatBpm(bpm)} → ${formatBpm(shift.faderBpm)} BPM`
      : "";
  return `${formatPercent(shift.faderPercent)} on the pitch fader${tempo} (${range}).`;
}

/**
 * What beatmatching the incoming track (`toBpm`) to the outgoing one (`fromBpm`)
 * does to its key with key lock off, or null when the drift is inaudible.
 */
export function describeBeatmatchDrift(
  fromBpm: number,
  toBpm: number,
  shift: KeyShift | null = null
): string | null {
  const drift = tempoSemitones(toBpm, fromBpm);
  const target = `Beatmatching it to ${formatBpm(fromBpm)} BPM`;
  if (shift && Math.abs(drift - shift.semitones) < DRIFT_TOLERANCE) {
    return `${target} makes this shift for you.`;
  }
  if (Math.abs(drift) < DRIFT_TOLERANCE) return null;
  const sign = drift < 0 ? "−" : "+";
  return `${target} moves its key ${sign}${Math.abs(drift).toFixed(1)} semitones on its own.`;
}

function formatBpm(bpm: number): string {
  return Number.isInteger(bpm) ? String(bpm) : bpm.toFixed(1);
}
