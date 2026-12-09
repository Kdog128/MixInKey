/**
 * Energy Arc geometry, pure: the BPM axis the arc is drawn against.
 *
 * Used by `components/energy-arc.tsx`. Key exports: `computeYAxisRange`,
 * `BPM_AXIS_PADDING`, `MIN_BPM_AXIS_SPAN`.
 */

/** BPM of headroom below the slowest and above the fastest track. */
export const BPM_AXIS_PADDING = 4;

/**
 * The axis never spans less than this, so a set that barely moves (122–127)
 * isn't stretched floor to ceiling and a 1 BPM nudge doesn't read as a cliff.
 * The extra room goes above the set: that is where energy builds and where a
 * DJ drags a track to lift it.
 */
export const MIN_BPM_AXIS_SPAN = 18;

/**
 * The BPM axis for tracks spanning `rawMin`–`rawMax`: `BPM_AXIS_PADDING`
 * either side, whole numbers, at least `MIN_BPM_AXIS_SPAN` wide, never below
 * 1 BPM. 122–127 → 118–136; 121–128 → 117–135; 115–132 → 111–136.
 */
export function computeYAxisRange(rawMin: number, rawMax: number): { yMin: number; yMax: number } {
  const lo = Math.min(rawMin, rawMax);
  const hi = Math.max(rawMin, rawMax);
  const yMin = Math.max(1, Math.floor(lo - BPM_AXIS_PADDING));
  const yMax = Math.max(Math.ceil(hi + BPM_AXIS_PADDING), yMin + MIN_BPM_AXIS_SPAN);
  return { yMin, yMax };
}
