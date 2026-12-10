/**
 * The set length the gig page's "Build a set" card asks for: in minutes or
 * tracks, within limits, typed as text. Pure. Key exports: `LengthUnit`,
 * `LENGTH_LIMITS`, `committedLength`.
 */
export type LengthUnit = "minutes" | "tracks";

export const LENGTH_LIMITS: Record<LengthUnit, { min: number; max: number }> = { minutes: { min: 10, max: 360 }, tracks: { min: 2, max: 50 } };

/**
 * The length a typed draft commits to, clamped to the unit's limits, or null
 * to keep the current one (empty or not a number). Applied when the DJ is
 * done typing (blur, Enter), not on every keystroke: clamping "4" on its way
 * to "45" would turn it into 10 before the "5" lands.
 */
export function committedLength(draft: string, unit: LengthUnit): number | null {
  if (draft.trim() === "") return null;
  const n = Math.round(Number(draft));
  if (!Number.isFinite(n)) return null;
  const { min, max } = LENGTH_LIMITS[unit];
  return Math.max(min, Math.min(max, n));
}
