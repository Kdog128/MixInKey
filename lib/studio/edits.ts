/**
 * Re-edits as a list of operations on a bar grid: extend the intro or outro
 * by looping bars, cut a range (a long breakdown), and add a drum-only intro
 * from the drums stem. `arrange` turns the list into segments of the original
 * (pure, tested); `renderArrangement` copies the audio with short crossfades
 * at every join.
 */
import { barToSeconds, type BeatGrid } from "@/lib/studio/grid";
import type { StereoChannels } from "@/lib/studio/separator-protocol";

export type EditOp =
  | { kind: "extend-intro"; bars: number }
  | { kind: "extend-outro"; bars: number }
  | { kind: "cut"; from: number; to: number }
  | { kind: "drum-intro"; bars: number; from: number };

export interface Segment {
  source: "mix" | "drums";
  /** First bar of the original. */
  from: number;
  bars: number;
}

/** Bars per looped unit when extending (a DJ phrase). */
export const LOOP_BARS = 8;

/** `bars` bars made by looping the `unit` bars starting at `from`. */
function loop(source: Segment["source"], from: number, unit: number, bars: number): Segment[] {
  const out: Segment[] = [];
  for (let done = 0; done < bars; done += unit) out.push({ source, from, bars: Math.min(unit, bars - done) });
  return out;
}

/** Removes original bars [from, to) from mix segments. */
function cut(segments: Segment[], from: number, to: number): Segment[] {
  return segments.flatMap((s) => {
    if (s.source !== "mix") return [s];
    const end = s.from + s.bars;
    if (to <= s.from || from >= end) return [s];
    const parts: Segment[] = [];
    if (from > s.from) parts.push({ ...s, bars: from - s.from });
    if (to < end) parts.push({ ...s, from: to, bars: end - to });
    return parts;
  });
}

/** The arrangement after applying `ops` in order to an untouched track of `total` bars. */
export function arrange(total: number, ops: EditOp[]): Segment[] {
  // Phrase-sized loops: the longest of 8, 4, 2 or 1 bars that fits four times.
  const unit = [LOOP_BARS, 4, 2, 1].find((u) => u * 4 <= total) ?? 1;
  let segments: Segment[] = [{ source: "mix", from: 0, bars: total }];
  for (const op of ops) {
    if (op.kind === "extend-intro") segments = [...loop("mix", 0, unit, op.bars), ...segments];
    if (op.kind === "extend-outro") segments = [...segments, ...loop("mix", total - unit, unit, op.bars)];
    if (op.kind === "drum-intro") segments = [...loop("drums", op.from, Math.min(4, unit), op.bars), ...segments];
    if (op.kind === "cut") segments = cut(segments, op.from, op.to);
  }
  return segments.filter((s) => s.bars > 0);
}

export const arrangedBars = (segments: Segment[]) => segments.reduce((n, s) => n + s.bars, 0);

/** Radio edit to extended: a 16-bar drum intro to mix in on, and 16 more bars of outro to mix out of. */
export function radioToExtended(firstDrumBar: number): EditOp[] {
  return [
    { kind: "drum-intro", bars: 16, from: firstDrumBar },
    { kind: "extend-outro", bars: 16 },
  ];
}

export function describeEdit(op: EditOp): string {
  switch (op.kind) {
    case "extend-intro":
      return `Intro +${op.bars} bars (looped)`;
    case "extend-outro":
      return `Outro +${op.bars} bars (looped)`;
    case "cut":
      return `Cut bars ${op.from + 1}–${op.to}`;
    case "drum-intro":
      return `${op.bars}-bar drum intro (from bar ${op.from + 1})`;
  }
}

/** Copies each segment's audio in order, with a short crossfade at every join. */
export function renderArrangement(
  segments: Segment[],
  sources: { mix: StereoChannels; drums: StereoChannels | null },
  grid: BeatGrid,
  sampleRate: number,
  fadeSamples = Math.round(sampleRate * 0.004)
): StereoChannels {
  const ranges = segments.map((s) => {
    const a = Math.round(barToSeconds(grid, s.from) * sampleRate);
    const b = Math.round(barToSeconds(grid, s.from + s.bars) * sampleRate);
    return { source: s.source === "drums" && sources.drums ? sources.drums : sources.mix, a, b };
  });
  const total = ranges.reduce((n, r) => n + (r.b - r.a), 0);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  let at = 0;
  for (const { source, a, b } of ranges) {
    const length = b - a;
    for (let i = 0; i < length; i++) {
      const fade = Math.min(1, (i + 1) / fadeSamples, (length - i) / fadeSamples);
      left[at + i] = (source.left[a + i] ?? 0) * fade;
      right[at + i] = (source.right[a + i] ?? 0) * fade;
    }
    at += length;
  }
  return { left, right };
}
