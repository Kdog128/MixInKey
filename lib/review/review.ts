/**
 * One set's post-set review, pure: built from a `SetLog` (`lib/review/log.ts`)
 * for the review page (`/gigs/[id]/review`).
 *
 * - Planned vs played: each plan slot at its planned time (planned lengths
 *   from `trackMs`, the planner's 6 minutes when unknown) with its fate —
 *   played (and where), skipped, or never reached — next to the played
 *   sequence at its real times.
 * - Transitions: every mix in the played sequence with its multi-factor
 *   badge (`lib/mix-badges.ts`) and how it came about: as planned (the plan
 *   had these two back to back), reordered (a swap or a skip put them
 *   together), off-plan or a guest request; when the set left the plan, the
 *   badge the planned mix would have had.
 * - Key journey: the played keys around the Camelot wheel and each move's
 *   size (signed steps round the wheel, whether the letter changed) and
 *   relation (same key, compatible, adjacent, clash — the badges' terms).
 * - Curves: BPM and energy per track, planned and played, on one shared
 *   energy scale (`energyLevels` over both, so the lines compare) and each
 *   line's own build / peak / comedown phases (`arcPhases`), so the review
 *   draws them in the Energy Arc's colours (`lib/arc-colors.ts`).
 * - Crowd: taps per track (in `played`) and the transitions that got the
 *   biggest response — the 🔥 + 🙌 taps on the incoming track (only where
 *   they outnumber its ❄️), with the change in net mood (🔥 + 🙌 − ❄️) from
 *   the track before.
 * - Requests taken, set length (planned and played) and counts.
 *
 * `summarizeSet` is the one-line version for lists (`/review`).
 *
 * Key exports: `buildSetReview`, `summarizeSet`, `SetSummary`, `SetReview`, `PlannedSlot`, `PlanFate`,
 * `ReviewTransition`, `TransitionKind`, `KeyStep`, `KeyMove`, `CurvePoint`,
 * `wheelSteps`, `TOP_RESPONSES`.
 */
import { arcPhases, energyLevels, type ArcPhase } from "@/lib/arc-colors";
import { parseMusicalKeyString, type CamelotKey } from "@/lib/camelot";
import { keyRelation, mixBadge, type KeyRelation, type MixBadge } from "@/lib/mix-badges";
import type { TrackSnapshot } from "@/lib/perform/model";
import { trackMs } from "@/lib/perform/timing";
import type { ReactionCounts } from "@/lib/requests/model";
import type { PlayedTrack, SetLog, TakenRequest } from "@/lib/review/log";

export type PlanFate = "played" | "skipped" | "unplayed";

export interface PlannedSlot {
  index: number;
  track: TrackSnapshot;
  /** Planned ms from the set's start. */
  offset: number;
  ms: number;
  fate: PlanFate;
  /** Where it was played in the set, when it was. */
  played_position: number | null;
}

export type TransitionKind = "as_planned" | "reordered" | "off_plan" | "request";

export interface ReviewTransition {
  /** Played positions of the outgoing and incoming tracks. */
  from: number;
  to: number;
  /** Ms into the set the incoming track started. */
  offset: number;
  badge: MixBadge | null;
  kind: TransitionKind;
  /** The mix the plan had out of the outgoing track, when the set went somewhere else. */
  planned: { track: TrackSnapshot; badge: MixBadge | null } | null;
  /** 🔥 + 🙌 taps on the incoming track. */
  response: number;
  /** Net mood (🔥 + 🙌 − ❄️) on the incoming track minus the outgoing one. */
  lift: number;
}

export interface KeyStep {
  position: number;
  offset: number;
  camelot: string;
}

export interface KeyMove {
  from: string;
  to: string;
  /** Signed steps round the wheel (−6 … +6; + is clockwise, the energy-boost way). */
  steps: number;
  /** A ↔ B (minor ↔ major). */
  letterChange: boolean;
  relation: KeyRelation | "same";
}

export interface CurvePoint {
  /** Ms from the set's start (planned or played). */
  offset: number;
  bpm: number | null;
  /** 0–1 on the scale shared by both lines; null without a BPM. */
  energy: number | null;
  phase: ArcPhase;
}

export interface SetReview {
  planned: PlannedSlot[];
  played: PlayedTrack[];
  transitions: ReviewTransition[];
  keys: { journey: KeyStep[]; moves: KeyMove[] };
  curve: { planned: CurvePoint[]; played: CurvePoint[] };
  requests: TakenRequest[];
  length: { planned_ms: number; played_ms: number };
  counts: { planned: number; played: number; as_planned: number; reordered: number; off_plan: number; requests: number; skipped: number; swapped: number; unplayed: number };
  reactions: { total: ReactionCounts; top: ReviewTransition[] };
}

/** How many "biggest response" transitions the review names. */
export const TOP_RESPONSES = 3;

const positive = (c: ReactionCounts) => c.fire + c.hands;
const net = (c: ReactionCounts) => c.fire + c.hands - c.ice;

/** Signed steps from `a` to `b` round the wheel, −6 … +6 (+6 for the far side). */
export function wheelSteps(a: CamelotKey, b: CamelotKey): number {
  const d = (((b.number - a.number) % 12) + 12) % 12;
  return d > 6 ? d - 12 : d;
}

function planFates(log: SetLog): Pick<PlannedSlot, "fate" | "played_position">[] {
  const byIndex = new Map(log.played.flatMap((p) => (p.plan_index != null ? [[p.plan_index, p.position] as const] : [])));
  const skipped = log.skipped.flatMap((s) => (s.track && s.source === "plan" ? [s.track.spotify_id] : []));
  return log.plan.map((track, i) => {
    const position = byIndex.get(i);
    if (position != null) return { fate: "played", played_position: position };
    const s = skipped.indexOf(track.spotify_id);
    if (s >= 0) {
      skipped.splice(s, 1);
      return { fate: "skipped", played_position: null };
    }
    return { fate: "unplayed", played_position: null };
  });
}

function transitionKind(from: PlayedTrack, to: PlayedTrack): TransitionKind {
  if (to.source === "request") return "request";
  if (to.source === "off_plan") return "off_plan";
  return from.plan_index != null && to.plan_index === from.plan_index + 1 ? "as_planned" : "reordered";
}

function keyJourney(played: readonly PlayedTrack[]): SetReview["keys"] {
  const journey = played.flatMap((p) => (p.track.camelot_label && parseMusicalKeyString(p.track.camelot_label) ? [{ position: p.position, offset: p.offset, camelot: parseMusicalKeyString(p.track.camelot_label)!.label }] : []));
  const moves = journey.slice(1).map((step, i): KeyMove => {
    const [a, b] = [parseMusicalKeyString(journey[i].camelot)!, parseMusicalKeyString(step.camelot)!];
    return {
      from: a.label,
      to: b.label,
      steps: wheelSteps(a, b),
      letterChange: a.letter !== b.letter,
      relation: a.label === b.label ? "same" : keyRelation(a, b),
    };
  });
  return { journey, moves };
}

function curves(planned: readonly PlannedSlot[], played: readonly PlayedTrack[]): SetReview["curve"] {
  const plannedBpms = planned.map((s) => s.track.bpm);
  const playedBpms = played.map((p) => p.track.bpm);
  const energy = energyLevels([...plannedBpms, ...playedBpms]);
  const line = (bpms: (number | null)[], offsets: number[], from: number): CurvePoint[] => {
    const phases = arcPhases(bpms);
    return bpms.map((bpm, i) => ({ offset: offsets[i], bpm, energy: energy[from + i], phase: phases[i] }));
  };
  return {
    planned: line(plannedBpms, planned.map((s) => s.offset), 0),
    played: line(playedBpms, played.map((p) => p.offset), plannedBpms.length),
  };
}

export function buildSetReview(log: SetLog): SetReview {
  const fates = planFates(log);
  let at = 0;
  const planned: PlannedSlot[] = log.plan.map((track, index) => {
    const slot = { index, track, offset: at, ms: trackMs(track), ...fates[index] };
    at += slot.ms;
    return slot;
  });

  const transitions = log.played.slice(1).map((to, i): ReviewTransition => {
    const from = log.played[i];
    const kind = transitionKind(from, to);
    const next = from.plan_index != null ? log.plan[from.plan_index + 1] : undefined;
    return {
      from: from.position,
      to: to.position,
      offset: to.offset,
      badge: mixBadge(from.track, to.track),
      kind,
      planned: kind !== "as_planned" && next ? { track: next, badge: mixBadge(from.track, next) } : null,
      response: positive(to.reactions),
      lift: net(to.reactions) - net(from.reactions),
    };
  });

  const last = log.played.at(-1);
  const count = (kind: TransitionKind) => transitions.filter((t) => t.kind === kind).length;
  return {
    planned,
    played: log.played,
    transitions,
    keys: keyJourney(log.played),
    curve: curves(planned, log.played),
    requests: log.requests,
    length: { planned_ms: at, played_ms: last ? last.offset + last.ms : 0 },
    counts: {
      planned: planned.length,
      played: log.played.length,
      as_planned: count("as_planned"),
      reordered: count("reordered"),
      off_plan: log.played.filter((p) => p.source === "off_plan").length,
      requests: log.played.filter((p) => p.source === "request").length,
      skipped: fates.filter((f) => f.fate === "skipped").length,
      swapped: log.swapped.length,
      unplayed: fates.filter((f) => f.fate === "unplayed").length,
    },
    reactions: {
      total: log.reactions,
      // A response counts when the room was warm on the incoming track: more 🔥 + 🙌 than ❄️.
      top: [...transitions].filter((t) => t.response > log.played[t.to].reactions.ice).sort((a, b) => b.response - a.response || b.lift - a.lift).slice(0, TOP_RESPONSES),
    },
  };
}

export interface SetSummary {
  played: number;
  planned: number;
  played_ms: number;
  off_plan: number;
  requests: number;
  /** Crowd taps over the set. */
  taps: number;
}

/** A set in a line: tracks played of planned, how long, off-plan picks, requests and crowd taps. */
export function summarizeSet(log: SetLog): SetSummary {
  const last = log.played.at(-1);
  return {
    played: log.played.length,
    planned: log.plan.length,
    played_ms: last ? last.offset + last.ms : 0,
    off_plan: log.played.filter((p) => p.source === "off_plan").length,
    requests: log.played.filter((p) => p.source === "request").length,
    taps: log.reactions.fire + log.reactions.ice + log.reactions.hands,
  };
}
