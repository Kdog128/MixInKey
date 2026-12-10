/**
 * Auto-build: order tracks from a gig's pool into a set that follows an arc
 * shape while keeping the transitions smooth. A scored search — a greedy
 * start, then local improvement — over a documented objective. Pure and
 * deterministic for a given seed; safe on client and server.
 *
 * ## The objective (a cost; lower is better)
 *
 * For an ordered set t₁…tₙ:
 *
 *   cost = W_arc  · Σᵢ (levelᵢ − targetᵢ)²              arc fit, per slot
 *        + W_tr   · Σᵢ transitionCost(tᵢ, tᵢ₊₁)          transition quality
 *        + W_wh   · Σᵢ wheelCost(tᵢ, tᵢ₊₁)               "Around the Camelot wheel" only
 *        + W_fire · (🔥 tracks left out)                  inclusion
 *        + W_var  · Σ same artist within 3 slots          variety (closer = worse)
 *        + W_dur  · |total − target| / target             length in minutes only
 *
 * - **level** is a track's intensity within the pool, 0–1: 0.65 × its BPM
 *   and 0.35 × its energy, each scaled to the pool's range (BPM alone when
 *   energy is unknown; 0.5 when neither is known).
 * - **target** is the arc shape's height where the track plays: the curve
 *   (`arcTarget`) at the middle of the track's time in the set (durations
 *   count, so a long track holds the arc longer; unknown durations count as
 *   6 minutes, the planner's estimate).
 * - **transitionCost** is the shared measure in `transition.ts` (mix badge
 *   tone + key distance + tempo jump).
 * - **wheelCost** rewards walking clockwise around the Camelot wheel: a
 *   +1 step 0, staying on the same number 0.4, a step back 1, anything else 1.2.
 * - **Locked** tracks are a hard constraint: always in the set (if there are
 *   more locked tracks than slots, the set grows to hold them).
 *
 * Default weights (`DEFAULT_WEIGHTS`): arc 8, transitions 1, wheel 0.6,
 * 🔥 3, variety 1, duration 30 — so a slot 0.25 off its target (0.5) weighs
 * about as much as a workable mix, a clash (≈ 2) outweighs a slot 0.5 off,
 * and a set 5% off the asked length (1.5) costs more than one weak slot.
 *
 * ## The search
 *
 * 1. **Greedy start:** slot by slot, take the unused track with the lowest
 *    added cost (arc fit at that slot + the transition from the previous
 *    track + variety), placing locked tracks once only enough slots remain
 *    for them. 🔥 tracks get no pull here (it would put them in the first
 *    slot they could take); the local search swaps them in where they fit. In minutes mode it stops when one more track
 *    would land further from the target length.
 * 2. **Local improvement** over these moves: swap two slots, reverse a run
 *    (2-opt), move one track elsewhere (insertion), swap a set track for an
 *    unused one, and in minutes mode add or drop one. First 40 000 seeded
 *    random moves, annealed (a worse order is accepted with probability
 *    e^(−Δ/T), T falling from 1 to 0.02, so the search can leave a greedy
 *    dead end), then exhaustive passes of strict improvements from the best
 *    order seen until no move improves. The best order seen is returned and
 *    the greedy start is the first one seen, so the result is never worse
 *    than the greedy start.
 *
 * Used by the gig page's "Build a set from this pool"
 * (`components/plan/build-set-panel.tsx`) and the planner's pacing fixes
 * (reorder for the peak hour). Design notes and measured scores:
 * `lib/plan/README.md`.
 *
 * Key exports: `autoBuild`, `scoreOrder`, `arcTarget`, `ARC_SHAPES`,
 * `ArcShape`, `PlanTrack`, `AutoBuildOptions`, `AutoBuildResult`,
 * `CostBreakdown`, `DEFAULT_WEIGHTS`, `DEFAULT_CUSTOM_CURVE`, `peakCurve`,
 * `shapeForVibe`, `DEFAULT_TRACK_MS`.
 */
import { parseMusicalKeyString } from "@/lib/camelot";
import type { MixBadgeTrack } from "@/lib/mix-badges";
import { transitionCost } from "@/lib/plan/transition";

export type ArcShape = "slow_burn" | "bangers" | "peak_middle" | "camelot_wheel" | "custom";

export const ARC_SHAPES: ReadonlyArray<{ id: ArcShape; label: string; hint: string; emoji: string }> = [
  { id: "slow_burn", label: "Slow burn", hint: "A long arc: start deep, build all night, peak near the end", emoji: "🌅" },
  { id: "bangers", label: "Bangers from minute one", hint: "High energy from the first track, and it stays there", emoji: "🔥" },
  { id: "peak_middle", label: "Peak in the middle", hint: "Build to a peak halfway, then bring it home", emoji: "⛰️" },
  { id: "camelot_wheel", label: "Around the Camelot wheel", hint: "Walk the wheel clockwise, one key step at a time, gently building", emoji: "🎡" },
  { id: "custom", label: "Custom", hint: "Draw your own curve", emoji: "✏️" },
];

/** A track auto-build can place. Pool rows fit as they are (map 🔥 reactions to `fire`). */
export interface PlanTrack extends MixBadgeTrack {
  id: string;
  artist: string;
  /** 0–1. */
  energy?: number | null;
  duration_ms?: number | null;
  /** Must be in the set. */
  locked?: boolean;
  /** 🔥: leaving it out costs `fire`. */
  fire?: boolean;
}

export interface Weights {
  arc: number;
  transitions: number;
  wheel: number;
  fire: number;
  variety: number;
  duration: number;
}

export const DEFAULT_WEIGHTS: Weights = { arc: 8, transitions: 1, wheel: 0.6, fire: 3, variety: 1, duration: 30 };

/** The planner's estimate for a track without a duration (`formatSetDuration` uses 6 minutes too). */
export const DEFAULT_TRACK_MS = 6 * 60_000;

/** Five evenly spaced heights (0–1) for a new custom curve: a build, a peak, a gentle landing. */
export const DEFAULT_CUSTOM_CURVE: readonly number[] = [0.25, 0.5, 0.85, 0.7, 0.45];

export interface AutoBuildOptions {
  shape: ArcShape;
  /** Heights 0–1, evenly spaced from the first to the last minute (at least 2); for `custom`. */
  curve?: readonly number[];
  length: { tracks: number } | { minutes: number };
  /** Seeds the random moves; the same seed gives the same set. Default 1. */
  seed?: number;
  /** Annealed random moves (over 4 chains) before the exhaustive passes. Default 40 000. */
  iterations?: number;
  weights?: Partial<Weights>;
}

export interface CostBreakdown {
  arc: number;
  transitions: number;
  wheel: number;
  fire: number;
  variety: number;
  duration: number;
  total: number;
}

export interface AutoBuildResult<T extends PlanTrack> {
  tracks: T[];
  cost: CostBreakdown;
  /** The greedy start's cost, for comparison. */
  greedy: CostBreakdown;
  /** Each slot's target height and the placed track's level (0–1). */
  targets: number[];
  levels: number[];
  /** How many times the search found a new best order. */
  moves: number;
  durationMs: number;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

function piecewise(points: readonly number[], x: number): number {
  if (points.length === 0) return 0.5;
  if (points.length === 1) return clamp01(points[0]);
  const pos = clamp01(x) * (points.length - 1);
  const i = Math.min(Math.floor(pos), points.length - 2);
  return clamp01(points[i] + (points[i + 1] - points[i]) * (pos - i));
}

/**
 * The arc's height (0 = the pool's calmest, 1 = its most intense) at `x`, the
 * share of the set played (0 = the first minute, 1 = the last).
 */
export function arcTarget(shape: ArcShape, x: number, curve: readonly number[] = DEFAULT_CUSTOM_CURVE): number {
  const t = clamp01(x);
  switch (shape) {
    case "slow_burn":
      // A long climb to the peak at 85%, then a short landing.
      return t <= 0.85 ? 0.1 + 0.85 * Math.pow(t / 0.85, 1.4) : 0.95 - (t - 0.85) * 1.2;
    case "bangers":
      // Flat out from an opening at the top; only the last tenth eases off, so a calmer track the
      // set must hold (locked, 🔥) closes the set rather than opening it.
      return t < 0.2 ? 0.96 - 0.5 * t : t <= 0.9 ? 0.86 : 0.86 - 1.6 * (t - 0.9);
    case "peak_middle":
      return 0.15 + 0.85 * Math.pow(Math.sin(Math.PI * t), 1.5);
    case "camelot_wheel":
      return 0.3 + 0.45 * t;
    case "custom":
      return piecewise(curve, t);
  }
}

/** A custom curve that peaks at `at` (0–1 of the way through): used to move a set's peak to the gig's peak hour. */
export function peakCurve(at: number, points = 9): number[] {
  const peak = clamp01(at);
  return Array.from({ length: points }, (_, i) => {
    const x = i / (points - 1);
    const distance = x <= peak ? (peak - x) / Math.max(peak, 1e-6) : (x - peak) / Math.max(1 - peak, 1e-6);
    return clamp01(0.95 - 0.75 * distance);
  });
}

/** The arc that suits the seed-one-track answers (`lib/dig/vibe.ts`): slot first, then energy. */
export function shapeForVibe(answers: Readonly<Record<string, string>> | null | undefined): ArcShape {
  const slot = answers?.slot;
  const energy = answers?.energy;
  if (slot === "peak" || energy === "peak") return "bangers";
  if (slot === "late") return "peak_middle";
  return "slow_burn";
}

interface Prepared<T extends PlanTrack> {
  track: T;
  /** Position in the prepared pool: the row/column of the transition matrices. */
  index: number;
  level: number;
  ms: number;
  wheel: number | null;
  artist: string;
}

function prepare<T extends PlanTrack>(pool: readonly T[]): Prepared<T>[] {
  const seen = new Set<string>();
  const unique = pool.filter((t) => t.id && !seen.has(t.id) && seen.add(t.id));
  const range = (values: number[]) => (values.length ? [Math.min(...values), Math.max(...values)] : [0, 0]);
  const [bpmLo, bpmHi] = range(unique.flatMap((t) => (t.bpm ? [t.bpm] : [])));
  const [enLo, enHi] = range(unique.flatMap((t) => (t.energy != null ? [t.energy] : [])));
  const scale = (v: number, lo: number, hi: number) => (hi > lo ? (v - lo) / (hi - lo) : 0.5);
  return unique.map((track, index) => {
    const bpm = track.bpm ? scale(track.bpm, bpmLo, bpmHi) : null;
    const energy = track.energy != null ? scale(track.energy, enLo, enHi) : null;
    const level = bpm != null && energy != null ? 0.65 * bpm + 0.35 * energy : (bpm ?? energy ?? 0.5);
    const label = track.camelot_label ?? (typeof track.camelot === "string" ? track.camelot : track.camelot?.label) ?? track.musical_key ?? "";
    return {
      track,
      index,
      level,
      ms: track.duration_ms && track.duration_ms > 0 ? track.duration_ms : DEFAULT_TRACK_MS,
      wheel: parseMusicalKeyString(label)?.number ?? null,
      artist: track.artist.split(/,|&| x | feat\.? /i)[0].trim().toLowerCase(),
    };
  });
}

function wheelCost(a: number | null, b: number | null): number {
  if (a == null || b == null) return 1;
  const step = (b - a + 12) % 12;
  return step === 1 ? 0 : step === 0 ? 0.4 : step === 11 ? 1 : 1.2;
}

/** Variety cost between slots `i < j`: same artist within 3 slots, 1 when adjacent, ⅓ three apart. */
const varietyBetween = (i: number, j: number) => (j - i <= 3 ? (4 - (j - i)) / 3 : 0);

interface Context {
  shape: ArcShape;
  curve: readonly number[];
  w: Weights;
  targetMs: number | null;
  fireTotal: number;
  /** Pool × pool: `transitionCost` and `wheelCost` of a → b, computed once. */
  size: number;
  trans: Float64Array;
  wheel: Float64Array;
}

function evaluate<T extends PlanTrack>(order: readonly Prepared<T>[], ctx: Context): CostBreakdown & { targets: number[] } {
  const total = order.reduce((sum, p) => sum + p.ms, 0);
  let elapsed = 0;
  let arc = 0;
  let transitions = 0;
  let wheel = 0;
  let variety = 0;
  let fireIn = 0;
  const targets: number[] = [];
  order.forEach((p, i) => {
    const target = arcTarget(ctx.shape, total ? (elapsed + p.ms / 2) / total : 0.5, ctx.curve);
    targets.push(target);
    elapsed += p.ms;
    arc += (p.level - target) ** 2;
    if (p.track.fire) fireIn += 1;
    if (i > 0) {
      const at = order[i - 1].index * ctx.size + p.index;
      transitions += ctx.trans[at];
      wheel += ctx.wheel[at];
    }
    for (let j = Math.max(0, i - 3); j < i; j++) if (order[j].artist === p.artist) variety += varietyBetween(j, i);
  });
  const duration = ctx.targetMs ? Math.abs(total - ctx.targetMs) / ctx.targetMs : 0;
  const parts = {
    arc: ctx.w.arc * arc,
    transitions: ctx.w.transitions * transitions,
    wheel: ctx.w.wheel * wheel,
    fire: ctx.w.fire * (ctx.fireTotal - fireIn),
    variety: ctx.w.variety * variety,
    duration: ctx.w.duration * duration,
  };
  const sum = parts.arc + parts.transitions + parts.wheel + parts.fire + parts.variety + parts.duration;
  return { ...parts, total: sum, targets };
}

/** mulberry32: a small, fast, seedable PRNG (deterministic across platforms). */
function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function greedy<T extends PlanTrack>(pool: Prepared<T>[], slots: number | null, ctx: Context): Prepared<T>[] {
  const avgMs = pool.reduce((s, p) => s + p.ms, 0) / Math.max(1, pool.length);
  const plannedMs = ctx.targetMs ?? (slots ?? 0) * avgMs;
  const unused = [...pool];
  const order: Prepared<T>[] = [];
  let elapsed = 0;
  for (;;) {
    const lockedLeft = unused.filter((p) => p.track.locked);
    if (slots != null) {
      if (order.length >= slots && lockedLeft.length === 0) break;
    } else if (lockedLeft.length === 0) {
      // Minutes: stop when no track left would bring the set closer to the target (an average track can overshoot where a short one fits).
      if (!unused.some((p) => Math.abs(elapsed + p.ms - plannedMs) < Math.abs(elapsed - plannedMs))) break;
    }
    if (unused.length === 0) break;
    const slotsLeft = slots != null ? slots - order.length : Math.max(1, Math.round((plannedMs - elapsed) / avgMs));
    const candidates = lockedLeft.length > 0 && lockedLeft.length >= slotsLeft ? lockedLeft : unused;
    const prev = order[order.length - 1];
    let best: Prepared<T> | null = null;
    let bestCost = Infinity;
    for (const p of candidates) {
      const x = plannedMs > 0 ? Math.min(1, (elapsed + p.ms / 2) / plannedMs) : 0.5;
      let cost = ctx.w.arc * (p.level - arcTarget(ctx.shape, x, ctx.curve)) ** 2;
      if (prev) {
        const at = prev.index * ctx.size + p.index;
        cost += ctx.w.transitions * ctx.trans[at] + ctx.w.wheel * ctx.wheel[at];
      }
      for (let j = Math.max(0, order.length - 3); j < order.length; j++) {
        if (order[j].artist === p.artist) cost += ctx.w.variety * varietyBetween(j, order.length);
      }
      if (cost < bestCost - 1e-12) {
        best = p;
        bestCost = cost;
      }
    }
    if (!best) break;
    order.push(best);
    unused.splice(unused.indexOf(best), 1);
    elapsed += best.ms;
  }
  return order;
}

type State<T extends PlanTrack> = [order: Prepared<T>[], unused: Prepared<T>[]];
/** A neighbour of (order, unused), or null when the move doesn't apply (e.g. indices out of range after a size change). */
type Move = <T extends PlanTrack>(order: Prepared<T>[], unused: Prepared<T>[]) => State<T> | null;

const swap = (i: number, j: number): Move => (order, unused) => {
  if (i === j || i >= order.length || j >= order.length) return null;
  const next = [...order];
  [next[i], next[j]] = [next[j], next[i]];
  return [next, unused];
};
/** 2-opt: reverse slots i..j. */
const reverse = (i: number, j: number): Move => (order, unused) =>
  j - i < 2 || j >= order.length ? null : [[...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)], unused];
const insert = (from: number, to: number): Move => (order, unused) => {
  if (from === to || from >= order.length || to >= order.length) return null;
  const next = [...order];
  next.splice(to, 0, ...next.splice(from, 1));
  return [next, unused];
};
/** Swap set slot i for unused track k. */
const replace = (i: number, k: number): Move => (order, unused) => {
  if (i >= order.length || k >= unused.length || order[i].track.locked) return null;
  const [next, rest] = [[...order], [...unused]];
  [next[i], rest[k]] = [rest[k], next[i]];
  return [next, rest];
};
const add = (k: number, at: number): Move => (order, unused) => {
  if (k >= unused.length || at > order.length) return null;
  return [[...order.slice(0, at), unused[k], ...order.slice(at)], unused.filter((_, i) => i !== k)];
};
const drop = (i: number): Move => (order, unused) =>
  i >= order.length || order.length <= 1 || order[i].track.locked ? null : [order.filter((_, j) => j !== i), [...unused, order[i]]];

function* neighbourhood(n: number, u: number, minutes: boolean): Generator<Move> {
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) yield swap(i, j);
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) yield reverse(i, j);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (Math.abs(i - j) > 1) yield insert(i, j);
  for (let i = 0; i < n; i++) for (let k = 0; k < u; k++) yield replace(i, k);
  if (minutes) {
    for (let i = 0; i < n; i++) yield drop(i);
    for (let k = 0; k < u; k++) for (let at = 0; at <= n; at++) yield add(k, at);
  }
}

function randomMove(n: number, u: number, minutes: boolean, rand: () => number): Move {
  const pick = (m: number) => Math.floor(rand() * Math.max(1, m));
  switch (pick(minutes ? 6 : 4)) {
    case 0:
      return swap(pick(n), pick(n));
    case 1: {
      const [a, b] = [pick(n), pick(n)].sort((x, y) => x - y);
      return reverse(a, b);
    }
    case 2:
      return insert(pick(n), pick(n));
    case 3:
      return replace(pick(n), pick(u));
    case 4:
      return drop(pick(n));
    default:
      return add(pick(u), pick(n + 1));
  }
}

const DEFAULT_ITERATIONS = 40000;
const CHAINS = 4;
const START_TEMPERATURE = 1.0;
const END_TEMPERATURE = 0.02;
const MAX_PASSES = 10;

const strip = ({ targets: _targets, ...cost }: CostBreakdown & { targets: number[] }): CostBreakdown => cost;

/** The objective for a given order (e.g. a hand-made set), with the same options as `autoBuild`. */
export function scoreOrder<T extends PlanTrack>(order: readonly T[], options: AutoBuildOptions, pool: readonly T[] = order): CostBreakdown {
  const prepared = prepare(pool);
  const byId = new Map(prepared.map((p) => [p.track.id, p]));
  const placed = order.flatMap((t) => byId.get(t.id) ?? []);
  return strip(evaluate(placed, contextFor(prepared, options)));
}

function contextFor<T extends PlanTrack>(pool: Prepared<T>[], options: AutoBuildOptions): Context {
  const size = pool.length;
  const trans = new Float64Array(size * size);
  const wheel = new Float64Array(size * size);
  for (const a of pool) {
    for (const b of pool) {
      if (a === b) continue;
      trans[a.index * size + b.index] = transitionCost(a.track, b.track);
      if (options.shape === "camelot_wheel") wheel[a.index * size + b.index] = wheelCost(a.wheel, b.wheel);
    }
  }
  return {
    shape: options.shape,
    curve: options.curve && options.curve.length >= 2 ? options.curve : DEFAULT_CUSTOM_CURVE,
    w: { ...DEFAULT_WEIGHTS, ...options.weights },
    targetMs: "minutes" in options.length ? Math.max(1, options.length.minutes) * 60_000 : null,
    fireTotal: pool.filter((p) => p.track.fire).length,
    size,
    trans,
    wheel,
  };
}

/**
 * Builds a set from `pool` for `options` (see the module doc for the
 * objective and search). Duplicate ids and tracks without an id are dropped;
 * an empty pool gives an empty set; asking for more tracks than the pool has
 * uses the whole pool.
 */
export function autoBuild<T extends PlanTrack>(pool: readonly T[], options: AutoBuildOptions): AutoBuildResult<T> {
  const prepared = prepare(pool);
  const ctx = contextFor(prepared, options);
  const minutes = ctx.targetMs != null;
  const slots = "tracks" in options.length ? Math.max(0, Math.min(Math.floor(options.length.tracks), prepared.length)) : null;

  let order = greedy(prepared, slots, ctx);
  let unused = prepared.filter((p) => !order.includes(p));
  let current = evaluate(order, ctx);
  const greedyCost = strip(current);
  let best = { order, unused, cost: current };
  let improvements = 0;

  /** Applies `move` when `accept(delta)` says so; returns whether it was applied. */
  const apply = (move: Move, accept: (delta: number) => boolean): boolean => {
    const next = move(order, unused);
    if (!next || next[0].length === 0) return false;
    const cost = evaluate(next[0], ctx);
    if (!accept(cost.total - current.total)) return false;
    [order, unused] = next;
    current = cost;
    if (current.total < best.cost.total - 1e-9) {
      best = { order, unused, cost: current };
      improvements += 1;
    }
    return true;
  };

  if (order.length > 0) {
    const start = { order, unused, cost: current };
    const rand = rng(options.seed ?? 1);
    const iterations = Math.max(0, Math.round((options.iterations ?? DEFAULT_ITERATIONS) / CHAINS));
    // 1. Annealed chains from the greedy start: a worse order is accepted with a chance that
    //    shrinks as the temperature falls, so a chain can climb out of a greedy dead end. Several
    //    short chains beat one long one on these small sets; the best order seen overall is kept.
    for (let chain = 0; chain < CHAINS; chain++) {
      ({ order, unused, cost: current } = start);
      for (let i = 0; i < iterations; i++) {
        const temperature = START_TEMPERATURE * Math.pow(END_TEMPERATURE / START_TEMPERATURE, i / iterations);
        apply(randomMove(order.length, unused.length, minutes, rand), (delta) => delta < 0 || rand() < Math.exp(-delta / temperature));
      }
    }
    // 2. From the best order, exhaustive passes of strict improvements until no neighbour improves
    //    (sizes are taken at the start of a pass; moves that no longer fit after an add/drop are
    //    skipped and come round again next pass).
    ({ order, unused, cost: current } = best);
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      let improved = false;
      for (const move of neighbourhood(order.length, unused.length, minutes)) if (apply(move, (delta) => delta < -1e-9)) improved = true;
      if (!improved) break;
    }
    ({ order, unused, cost: current } = best);
  }

  return {
    tracks: order.map((p) => p.track),
    cost: strip(current),
    greedy: greedyCost,
    targets: current.targets,
    levels: order.map((p) => p.level),
    moves: improvements,
    durationMs: order.reduce((sum, p) => sum + p.ms, 0),
  };
}
