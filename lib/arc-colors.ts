/**
 * The Energy Arc's colours, pure, so Perform mode (Phase 5) paints a set the
 * same way the Set Planner does.
 *
 * Two ways to colour the line between tracks (`ArcLineMode`):
 * - `"energy"` — cool to warm: each track's tempo relative to the set, the
 *   slowest blue through purple and pink to the fastest orange
 *   (`energyLevels` → `coolToWarm`).
 * - `"phases"` — the colour language: blue while the set is building, red at
 *   the peak, purple on the comedown (`arcPhases` → `PHASE_COLORS`).
 *
 * Node rings take the colour of the mix badge (`lib/mix-badges.ts`) for the
 * transition out of that track (`TONE_COLORS`), the same tones as the badges
 * in the track list.
 *
 * Key exports: `ArcLineMode`, `ARC_LINE_MODES`, `DEFAULT_ARC_LINE_MODE`,
 * `COOL_TO_WARM`, `coolToWarm`, `energyLevels`, `ArcPhase`, `arcPhases`,
 * `peakThreshold`, `PHASE_COLORS`, `PHASE_LABELS`, `PEAK_BAND`,
 * `TONE_COLORS`, `TONE_LABELS`, `lineColors`, `nodeRing`.
 */
import type { MixBadgeTone } from "@/lib/mix-badges";

export type ArcLineMode = "energy" | "phases";

export const ARC_LINE_MODES: ReadonlyArray<{ id: ArcLineMode; label: string; hint: string }> = [
  { id: "energy", label: "Cool → warm", hint: "Slowest track blue, fastest orange" },
  { id: "phases", label: "Build · peak · comedown", hint: "Blue building, red at the peak, purple coming down" },
];

export const DEFAULT_ARC_LINE_MODE: ArcLineMode = "energy";

/** Cool → warm stops, evenly spaced: blue, violet, fuchsia, orange. */
export const COOL_TO_WARM = ["#3b82f6", "#8b5cf6", "#d946ef", "#f97316"] as const;

function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (rgb: number[]) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

/** The cool → warm colour at `t` (0 = coolest, 1 = warmest; clamped). */
export function coolToWarm(t: number): string {
  const x = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0)) * (COOL_TO_WARM.length - 1);
  const i = Math.min(Math.floor(x), COOL_TO_WARM.length - 2);
  const [a, b] = [hexToRgb(COOL_TO_WARM[i]), hexToRgb(COOL_TO_WARM[i + 1])];
  return toHex(a.map((c, k) => c + (b[k] - c) * (x - i)));
}

/**
 * Each track's energy within the set, 0–1, from its BPM: the slowest track 0,
 * the fastest 1. A set with one tempo sits at 0.5; a track without a BPM is null.
 */
export function energyLevels(bpms: ReadonlyArray<number | null>): Array<number | null> {
  const known = bpms.filter((b): b is number => b != null);
  if (known.length === 0) return bpms.map(() => null);
  const min = Math.min(...known);
  const range = Math.max(...known) - min;
  return bpms.map((b) => (b == null ? null : range === 0 ? 0.5 : (b - min) / range));
}

export type ArcPhase = "building" | "peak" | "comedown";

export const PHASE_COLORS: Record<ArcPhase, string> = {
  building: "#3b82f6",
  peak: "#ef4444",
  comedown: "#a855f7",
};

export const PHASE_LABELS: Record<ArcPhase, string> = {
  building: "Building",
  peak: "Peak",
  comedown: "Comedown",
};

/**
 * The top share of the set's BPM range that counts as peak (at least 1 BPM
 * below the fastest track).
 */
export const PEAK_BAND = 0.25;

/** A set moving less than this many BPM has no peak: it is all building. */
const MIN_PEAK_RANGE = 2;

/**
 * The tempo from which a track counts as peak energy: within `PEAK_BAND` of
 * the set's BPM range (at least 1 BPM) of its fastest track. Null when the
 * set has no peak (no BPMs, or it moves less than 2 BPM). Shared with the
 * planner's set-fatigue alert (`lib/plan/pacing.ts`).
 */
export function peakThreshold(bpms: ReadonlyArray<number | null>): number | null {
  const known = bpms.filter((b): b is number => b != null);
  if (known.length === 0) return null;
  const min = Math.min(...known);
  const max = Math.max(...known);
  return max - min < MIN_PEAK_RANGE ? null : max - Math.max(1, (max - min) * PEAK_BAND);
}

/**
 * Where each track sits in the night. The peak runs from the first to the
 * last track within `PEAK_BAND` of the fastest tempo (a dip between two peaks
 * stays peak); everything before it is building, everything after it the
 * comedown. Tracks without a BPM take their place from their position.
 */
export function arcPhases(bpms: ReadonlyArray<number | null>): ArcPhase[] {
  const threshold = peakThreshold(bpms);
  if (threshold == null) return bpms.map(() => "building");
  const peaks = bpms.flatMap((b, i) => (b != null && b >= threshold ? [i] : []));
  const [first, last] = [peaks[0], peaks[peaks.length - 1]];
  return bpms.map((_, i) => (i < first ? "building" : i > last ? "comedown" : "peak"));
}

/** Node ring per mix badge tone (Tailwind emerald/sky/amber/red 400, as in the badges). */
export const TONE_COLORS: Record<MixBadgeTone, string> = {
  good: "#34d399",
  ok: "#38bdf8",
  caution: "#fbbf24",
  hard: "#f87171",
};

export const TONE_LABELS: Record<MixBadgeTone, string> = {
  good: "Easy blend",
  ok: "Workable",
  caution: "Plan it",
  hard: "Hard: cut, echo or bridge",
};

/** One colour per track for the line in `mode` (a segment fades from its start colour to its end colour). */
export function lineColors(bpms: ReadonlyArray<number | null>, mode: ArcLineMode): string[] {
  if (mode === "phases") return arcPhases(bpms).map((phase) => PHASE_COLORS[phase]);
  return energyLevels(bpms).map((t) => coolToWarm(t ?? 0.5));
}

/**
 * An Energy Arc node's ring and glow: the transition's tone, or a quiet white
 * for the last node (no transition out). Both are complete colours: the glow
 * isn't built by appending an alpha to the ring, which only works for hex.
 */
export function nodeRing(tone: MixBadgeTone | null): { ring: string; glow: string } {
  return tone ? { ring: TONE_COLORS[tone], glow: `${TONE_COLORS[tone]}66` } : { ring: "rgba(255,255,255,0.22)", glow: "rgba(255,255,255,0.09)" };
}
