/**
 * Energy Arc geometry, pure: the BPM axis, where each track sits along a
 * horizontally scrolling chart, and how far to scroll to show a track.
 *
 * Layout: every track gets a slot `PX_PER_TRACK` wide with its node in the
 * middle, so the first and last nodes always sit half a slot inside the plot
 * (never clipped). When the whole set fits the visible width, slots widen to
 * fill it; otherwise the plot is exactly `PX_PER_TRACK` × tracks and scrolls.
 * The Y axis is drawn outside the scrolling plot, so it stays put.
 *
 * Used by `components/energy-arc.tsx` and `components/energy-arc/*`. Key
 * exports: `computeYAxisRange`, `bpmTicks`, `arcSlotWidth`, `nodeX`, `yAt`,
 * `bpmFromY`, `scrollToReveal`, `bezierPath`, `focusTarget`, `stepFocus`,
 * `PX_PER_TRACK`, `ARC_PAD_Y`, `BPM_AXIS_PADDING`, `MIN_BPM_AXIS_SPAN`.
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

/** A set this many BPM wide or less gets a tick on every BPM. */
const TIGHT_BPM_SPAN = 5;

/** Width of one track's slot once the set no longer fits the card. */
export const PX_PER_TRACK = 160;

/** Space above the highest and below the lowest BPM tick, in px. */
export const ARC_PAD_Y = 28;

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

/** Axis labels: every BPM on a tight axis, else round steps (5 or 10) plus the ends where they have room. */
export function bpmTicks(yMin: number, yMax: number): number[] {
  const range = yMax - yMin;
  if (range <= TIGHT_BPM_SPAN) {
    const ticks: number[] = [];
    for (let v = Math.ceil(yMin); v <= Math.floor(yMax); v += 1) ticks.push(v);
    if (ticks.length >= 2) return ticks;
    const mid = Math.round((yMin + yMax) / 2);
    return [Math.round(yMin), mid, Math.round(yMax)];
  }
  if (range <= 12) {
    const mid = Math.round((yMin + yMax) / 2);
    return [Math.round(yMin), mid, Math.round(yMax)];
  }
  const step = range <= 30 ? 5 : 10;
  const ticks: number[] = [];
  for (let v = Math.ceil(yMin / step) * step; v <= yMax; v += step) ticks.push(v);
  // The axis ends get a label too, unless it would crowd the round tick next to it (136 over 135).
  if (ticks[0] - yMin >= step / 2) ticks.unshift(Math.round(yMin));
  if (yMax - ticks[ticks.length - 1] >= step / 2) ticks.push(Math.round(yMax));
  return ticks;
}

/**
 * One track's slot width: `PX_PER_TRACK`, or wider (whole px) when the whole
 * set fits `visibleWidth`, so a short set fills the card instead of hugging
 * its left edge. The plot is `trackCount × slot` wide.
 */
export function arcSlotWidth(trackCount: number, visibleWidth: number): number {
  if (trackCount <= 0) return PX_PER_TRACK;
  return Math.max(PX_PER_TRACK, Math.floor(visibleWidth / trackCount));
}

/** The x of track `index`'s node: the middle of its slot. */
export function nodeX(index: number, slot: number): number {
  return slot * (index + 0.5);
}

/** The y of `bpm` on a `height`-px plot whose axis runs `yMin`–`yMax`. */
export function yAt(bpm: number, yMin: number, yMax: number, height: number): number {
  const inner = height - ARC_PAD_Y * 2;
  const range = yMax - yMin || 1;
  return ARC_PAD_Y + (1 - (bpm - yMin) / range) * inner;
}

/** The whole BPM at plot y (clamped to the axis): the inverse of `yAt`, for drag. */
export function bpmFromY(y: number, yMin: number, yMax: number, height: number): number {
  const inner = height - ARC_PAD_Y * 2;
  const clamped = Math.max(ARC_PAD_Y, Math.min(height - ARC_PAD_Y, y));
  return Math.round(yMin + (1 - (clamped - ARC_PAD_Y) / inner) * (yMax - yMin));
}

/**
 * The scrollLeft that shows track `index`'s whole slot in a viewport of
 * `visibleWidth`, moving as little as possible (the current `scrollLeft` when
 * it already shows), clamped to the plot.
 */
export function scrollToReveal(opts: {
  index: number;
  slot: number;
  trackCount: number;
  visibleWidth: number;
  scrollLeft: number;
}): number {
  const { index, slot, trackCount, visibleWidth, scrollLeft } = opts;
  const max = Math.max(0, trackCount * slot - visibleWidth);
  const left = index * slot;
  const right = left + slot;
  let next = scrollLeft;
  if (right > scrollLeft + visibleWidth) next = right - visibleWidth;
  if (left < next) next = left;
  return Math.max(0, Math.min(max, next));
}

/** A smooth S-curve from one node to the next (horizontal tangents at both ends). */
export function bezierPath(x1: number, y1: number, x2: number, y2: number, tension = 0.45): string {
  const dx = (x2 - x1) * tension;
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

/**
 * The node keyboard focus rests on, among the drawn ones (`drawn`: track
 * indexes in order; a track without a BPM has no node): `wanted` when it's
 * drawn, else the nearest drawn node; null when nothing is drawn.
 */
export function focusTarget(drawn: readonly number[], wanted: number): number | null {
  if (drawn.length === 0) return null;
  return drawn.reduce((best, index) => (Math.abs(index - wanted) < Math.abs(best - wanted) ? index : best));
}

/** The next drawn node from `from` in `step`'s direction (arrow keys), or `from` at either end. */
export function stepFocus(drawn: readonly number[], from: number, step: 1 | -1): number {
  const next = step > 0 ? drawn.find((index) => index > from) : drawn.findLast((index) => index < from);
  return next ?? from;
}
