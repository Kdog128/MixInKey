/**
 * The visualizer's colours and intensity, pure, following the set's planned
 * energy curve in the planner's colour language (`lib/arc-colors.ts`): cool
 * and calm in the warm-up, hot at the peak, purple on the comedown.
 *
 * - `setEnergy`: where the playing track sits — its energy within the set
 *   (`energyLevels`, slowest 0 → fastest 1) and its phase (`arcPhases`).
 * - `energyPalette`: the colours for an energy and phase — the phase colour
 *   (blue / red / purple) leads, the cool → warm colour at that energy
 *   follows, a lighter accent and a near-black background tinted with it.
 * - `intensity`: how hard the visuals move (0.35 calm → 1 peak), turned
 *   down for `prefers-reduced-motion` and in photosensitivity-safe mode.
 * - `artworkPalette`: up to 5 vivid, distinct colours from a cover's pixels
 *   (a 4-bit-per-channel histogram ranked by area × saturation), for the
 *   particle field; `blendPalette` leans them toward the phase colour.
 *
 * Used by the visualizer engine and presets. Key exports: `Palette`,
 * `setEnergy`, `energyPalette`, `intensity`, `artworkPalette`,
 * `blendPalette`, `mix`, `hexToRgb`, `rgbToHex`.
 */
import { arcPhases, coolToWarm, energyLevels, PHASE_COLORS, type ArcPhase } from "@/lib/arc-colors";

export interface Palette {
  primary: string;
  secondary: string;
  accent: string;
  background: string;
}

export type Rgb = [number, number, number];

export function hexToRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const rgbToHex = (rgb: readonly number[]) =>
  `#${rgb.map((c) => Math.round(Math.max(0, Math.min(255, c))).toString(16).padStart(2, "0")).join("")}`;

/** `a` → `b` by `t` (0–1). */
export function mix(a: string, b: string, t: number): string {
  const [x, y] = [hexToRgb(a), hexToRgb(b)];
  return rgbToHex(x.map((c, i) => c + (y[i] - c) * t));
}

/** The playing track's energy (0–1 within the set; 0.5 without a BPM) and phase. */
export function setEnergy(bpms: ReadonlyArray<number | null>, playing: number | null): { energy: number; phase: ArcPhase } {
  if (playing == null || bpms.length === 0) return { energy: 0.25, phase: "building" };
  const i = Math.min(playing, bpms.length - 1);
  return { energy: energyLevels(bpms)[i] ?? 0.5, phase: arcPhases(bpms)[i] };
}

export function energyPalette(energy: number, phase: ArcPhase): Palette {
  const lead = PHASE_COLORS[phase];
  const follow = coolToWarm(energy);
  return {
    primary: lead,
    secondary: follow,
    accent: mix(mix(lead, follow, 0.5), "#ffffff", 0.45),
    background: mix("#05040a", lead, 0.12 + 0.1 * energy),
  };
}

/** 0.35 (calm warm-up) → 1 (peak); reduced motion keeps 40% of it, safe mode 85%. */
export function intensity(energy: number, phase: ArcPhase, { reducedMotion = false, safe = true } = {}): number {
  const base = 0.35 + 0.55 * Math.max(0, Math.min(1, energy)) + (phase === "peak" ? 0.1 : 0);
  return Math.min(1, base) * (reducedMotion ? 0.4 : 1) * (safe ? 0.85 : 1);
}

function saturation([r, g, b]: Rgb): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}

/**
 * Up to `count` vivid, distinct colours from RGBA pixels (a small downscaled
 * cover is plenty): near-black pixels are left out, greys count little.
 */
export function artworkPalette(rgba: ArrayLike<number>, count = 5): string[] {
  const buckets = new Map<number, { n: number; sum: Rgb }>();
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    // Transparent and near-black pixels (a cover's background) say nothing about its colour.
    if (rgba[i + 3] < 128 || Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) < 31) continue;
    const rgb: Rgb = [rgba[i], rgba[i + 1], rgba[i + 2]];
    const key = ((rgb[0] >> 4) << 8) | ((rgb[1] >> 4) << 4) | (rgb[2] >> 4);
    const bucket = buckets.get(key) ?? { n: 0, sum: [0, 0, 0] };
    bucket.n++;
    rgb.forEach((c, k) => (bucket.sum[k] += c));
    buckets.set(key, bucket);
  }
  const ranked = [...buckets.values()]
    .map(({ n, sum }) => {
      const rgb = sum.map((c) => c / n) as Rgb;
      return { rgb, score: n * (0.15 + saturation(rgb)) };
    })
    .sort((a, b) => b.score - a.score);
  const picked: Rgb[] = [];
  for (const { rgb } of ranked) {
    if (picked.every((p) => Math.hypot(p[0] - rgb[0], p[1] - rgb[1], p[2] - rgb[2]) > 60)) picked.push(rgb);
    if (picked.length === count) break;
  }
  return picked.map(rgbToHex);
}

/** The cover's colours leaned toward the phase palette by `t` (0 = the cover as is); the phase palette alone without a cover. */
export function blendPalette(cover: readonly string[], palette: Palette, t = 0.3): string[] {
  const phase = [palette.primary, palette.secondary, palette.accent];
  if (cover.length === 0) return phase;
  return cover.map((c, i) => mix(c, phase[i % phase.length], t));
}
