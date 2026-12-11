/**
 * Re-edits as a list of operations on a bar grid: extend the intro or outro
 * by looping bars, cut a range (a long breakdown), add a drum-only intro from
 * the drums stem, roll a bar (quantized loop roll), or end on an echo-out.
 * `arrange` turns the list into segments of the original (pure, tested);
 * `renderArrangement` prints them with short crossfades at every join.
 */
import { barToSeconds, beatSeconds, type BeatGrid } from "@/lib/studio/grid";
import type { StereoChannels } from "@/lib/studio/separator-protocol";

export type EditOp =
  | { kind: "extend-intro"; bars: number }
  | { kind: "extend-outro"; bars: number }
  | { kind: "cut"; from: number; to: number }
  | { kind: "drum-intro"; bars: number; from: number }
  | { kind: "loop-roll"; bar: number; beats: RollBeats }
  | { kind: "echo-out"; bar: number; source: "mix" | "vocals" };

/** Roll slice length in beats: 1, ½ or ¼. */
export type RollBeats = 1 | 0.5 | 0.25;

export interface Segment {
  source: "mix" | "drums";
  /** First bar of the original. */
  from: number;
  bars: number;
  /** Repeat the first `roll` beats across the segment (a quantized loop roll). */
  roll?: RollBeats;
  /** After this segment, an echo of it (from the mix or the vocal stem) for `bars` bars; the edit ends there. */
  echo?: { source: "mix" | "vocals"; bars: number };
}

/** Bars of echo tail after an echo-out. */
export const ECHO_TAIL_BARS = 2;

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

/**
 * Splits the first mix segment holding original `bar` so that bar stands alone
 * (keeping its roll or echo); returns its index. A bar that already stands
 * alone with a roll is reused, so an echo-out can follow a roll on it.
 */
function isolate(segments: Segment[], bar: number): { segments: Segment[]; index: number } {
  const i = segments.findIndex(
    (s) => s.source === "mix" && (!s.roll || (s.from === bar && s.bars === 1)) && bar >= s.from && bar < s.from + s.bars
  );
  if (i === -1) return { segments, index: -1 };
  const s = segments[i];
  if (s.roll) return { segments, index: i };
  const parts: Segment[] = [
    { ...s, bars: bar - s.from },
    { ...s, from: bar, bars: 1 },
    { ...s, from: bar + 1, bars: s.from + s.bars - bar - 1 },
  ];
  const kept = parts.filter((p) => p.bars > 0);
  const out = [...segments.slice(0, i), ...kept, ...segments.slice(i + 1)];
  return { segments: out, index: i + (bar > s.from ? 1 : 0) };
}

/** Phrase-sized loops: the longest of 8, 4, 2 or 1 bars that fits four times. */
const loopUnit = (total: number) => [LOOP_BARS, 4, 2, 1].find((u) => u * 4 <= total) ?? 1;

/** Bars a drum intro loops on a track of `total` bars (up to 4). */
export const drumLoopBars = (total: number) => Math.min(4, loopUnit(total));

/** The arrangement after applying `ops` in order to an untouched track of `total` bars. */
export function arrange(total: number, ops: EditOp[]): Segment[] {
  const unit = loopUnit(total);
  let segments: Segment[] = [{ source: "mix", from: 0, bars: total }];
  for (const op of ops) {
    if (op.kind === "extend-intro") segments = [...loop("mix", 0, unit, op.bars), ...segments];
    if (op.kind === "extend-outro") segments = [...segments, ...loop("mix", total - unit, unit, op.bars)];
    if (op.kind === "drum-intro") {
      // Never loop past the track's end: those bars would render as silence.
      const length = Math.min(drumLoopBars(total), total - op.from);
      if (length >= 1) segments = [...loop("drums", op.from, length, op.bars), ...segments];
    }
    if (op.kind === "cut") segments = cut(segments, op.from, op.to);
    if (op.kind === "loop-roll" || op.kind === "echo-out") {
      const { segments: split, index } = isolate(segments, op.bar);
      if (index === -1) continue;
      segments = split;
      if (op.kind === "loop-roll") segments[index] = { ...segments[index], roll: op.beats };
      else segments = [...segments.slice(0, index), { ...segments[index], echo: { source: op.source, bars: ECHO_TAIL_BARS } }];
    }
  }
  return segments.filter((s) => s.bars > 0);
}

export const arrangedBars = (segments: Segment[]) =>
  segments.reduce((n, s) => n + s.bars + (s.echo?.bars ?? 0), 0);

/** A build-up roll into `dropBar`: one-beat slices two bars before it, half-beat slices on the last bar. */
export function rollIntoDrop(dropBar: number): EditOp[] {
  return [
    { kind: "loop-roll", bar: dropBar - 2, beats: 1 },
    { kind: "loop-roll", bar: dropBar - 1, beats: 0.5 },
  ];
}

export type Deck = "a" | "b";

/** Each deck's re-edits, kept under that deck's file hash so loading, replacing or clearing one track never touches the other's edits. */
export type DeckEdits = Partial<Record<Deck, { hash: string; ops: EditOp[] }>>;

/** The edits that apply now: a deck's list counts only while the same file is loaded on it. */
export function editsFor(state: DeckEdits, hashes: Record<Deck, string | undefined>): Record<Deck, EditOp[]> {
  const current = (deck: Deck) => (hashes[deck] != null && state[deck]?.hash === hashes[deck] ? state[deck].ops : []);
  return { a: current("a"), b: current("b") };
}

/** `state` with `deck`'s edits replaced (unchanged when the deck has no file). */
export function withEdits(state: DeckEdits, deck: Deck, hash: string | undefined, ops: EditOp[]): DeckEdits {
  return hash == null ? state : { ...state, [deck]: { hash, ops } };
}

const BEAT_LABEL: Record<RollBeats, string> = { 1: "1 beat", 0.5: "½ beat", 0.25: "¼ beat" };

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
    case "loop-roll":
      return `Loop roll on bar ${op.bar + 1} (${BEAT_LABEL[op.beats]})`;
    case "echo-out":
      return `${op.source === "vocals" ? "Vocal echo-out" : "Echo-out"} after bar ${op.bar + 1}`;
  }
}

/** Feedback-delay tail of `dry` (dotted-eighth delay, gentle high cut), `length` samples long. */
export function echoTail(dry: StereoChannels, length: number, delay: number, feedback = 0.55): StereoChannels {
  const total = dry.left.length + length;
  const out = { left: new Float32Array(total), right: new Float32Array(total) };
  for (const key of ["left", "right"] as const) {
    const y = out[key];
    const x = dry[key];
    let lp = 0;
    for (let n = delay; n < total; n++) {
      const input = (n - delay < x.length ? x[n - delay] : 0) + y[n - delay];
      lp += 0.35 * (input - lp);
      y[n] = feedback * lp;
    }
  }
  return { left: out.left.slice(dry.left.length), right: out.right.slice(dry.left.length) };
}

function copy(source: StereoChannels, a: number, b: number): StereoChannels {
  const left = new Float32Array(b - a);
  const right = new Float32Array(b - a);
  for (let i = 0; i < b - a; i++) {
    left[i] = source.left[a + i] ?? 0;
    right[i] = source.right[a + i] ?? 0;
  }
  return { left, right };
}

/** One segment's audio: copied, rolled, and with its echo tail appended. */
function renderSegment(
  s: Segment,
  sources: { mix: StereoChannels; drums: StereoChannels | null; vocals: StereoChannels | null },
  grid: BeatGrid,
  sampleRate: number
): StereoChannels {
  const a = Math.round(barToSeconds(grid, s.from) * sampleRate);
  const b = Math.round(barToSeconds(grid, s.from + s.bars) * sampleRate);
  const chunk = copy(s.source === "drums" && sources.drums ? sources.drums : sources.mix, a, b);
  const beat = Math.round(beatSeconds(grid.bpm) * sampleRate);
  if (s.roll) {
    const slice = Math.max(1, Math.round(s.roll * beat));
    const fade = Math.min(Math.round(sampleRate * 0.002), Math.floor(slice / 4));
    for (const key of ["left", "right"] as const) {
      const head = chunk[key].slice(0, slice);
      for (let i = 0; i < chunk[key].length; i++) {
        const j = i % slice;
        chunk[key][i] = head[j] * Math.min(1, (j + 1) / fade, (slice - j) / fade);
      }
    }
  }
  if (!s.echo) return chunk;
  const echoSource = s.echo.source === "vocals" && sources.vocals ? sources.vocals : sources.mix;
  const tail = echoTail(copy(echoSource, a, b), Math.round(s.echo.bars * 4 * beat), Math.round(0.75 * beat));
  const join = (x: Float32Array, y: Float32Array) => {
    const out = new Float32Array(x.length + y.length);
    out.set(x);
    out.set(y, x.length);
    return out;
  };
  return { left: join(chunk.left, tail.left), right: join(chunk.right, tail.right) };
}

/** Prints each segment in order, with a short crossfade at every join. */
export function renderArrangement(
  segments: Segment[],
  sources: { mix: StereoChannels; drums: StereoChannels | null; vocals?: StereoChannels | null },
  grid: BeatGrid,
  sampleRate: number,
  fadeSamples = Math.round(sampleRate * 0.004)
): StereoChannels {
  const chunks = segments.map((s) => renderSegment(s, { vocals: null, ...sources }, grid, sampleRate));
  const total = chunks.reduce((n, c) => n + c.left.length, 0);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  let at = 0;
  for (const chunk of chunks) {
    const length = chunk.left.length;
    for (let i = 0; i < length; i++) {
      const fade = Math.min(1, (i + 1) / fadeSamples, (length - i) / fadeSamples);
      left[at + i] = chunk.left[i] * fade;
      right[at + i] = chunk.right[i] * fade;
    }
    at += length;
  }
  return { left, right };
}

/** Re-edits that play a separated stem (a drum-only intro): without the stems they'd render the full mix instead. */
export const editNeedsStems = (op: EditOp): boolean => op.kind === "drum-intro";

/**
 * Why a re-edit can't be applied to a deck yet, or null when it can: a
 * stem-dependent edit needs that deck's stems split first.
 */
export function editBlockedReason(op: EditOp, deck: Deck, hasStems: boolean): string | null {
  return editNeedsStems(op) && !hasStems ? `Split Track ${deck.toUpperCase()}'s stems first.` : null;
}
