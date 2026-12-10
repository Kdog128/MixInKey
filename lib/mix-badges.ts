/**
 * Multi-factor mix badges: one label for a transition from track A into
 * track B, from the tempo change and how the keys sit on the Camelot wheel.
 * Pure; safe on client and server.
 *
 * The rule table (Δ = B's BPM − A's BPM, after half/double-time matching, so
 * 64 → 128 counts as 0):
 *
 * | Δ BPM            | key compatible   | key adjacent     | keys clash       |
 * | ---------------- | ---------------- | ---------------- | ---------------- |
 * | \|Δ\| < 3        | Smooth Mix       | Subtle Shift     | Hard Transition  |
 * | +3 ≤ Δ < +6      | Building Energy  | Energy Push      | Hard Transition  |
 * | −6 < Δ ≤ −3      | Wind Down        | Wind Down        | Hard Transition  |
 * | Δ ≥ +6           | Hard Transition  | Hard Transition  | Hard Transition  |
 * | Δ ≤ −6           | Energy Drop      | Hard Transition  | Hard Transition  |
 *
 * - "Key compatible" = same key, relative major/minor, or ±1 on the wheel in
 *   the same letter (`getKeyCompatibility` types perfect, relative,
 *   energy_boost, energy_drop; scores ≥ 80).
 * - "Key adjacent" = one step across letters (the diagonal, type adjacent)
 *   or two steps around (type compatible, Krate's "+2 energy jump").
 * - "Clash" = anything further (type incompatible). A clash is always a Hard
 *   Transition, whatever the tempo does.
 * - "BPM down meaningfully" (Wind Down) is a drop of 3 to under 6 BPM; a
 *   "large BPM drop only" (Energy Drop) is 6 BPM or more down while the key
 *   stays compatible, so the drop is the only thing that changes.
 * - Δ is rounded to 0.1 BPM before comparing, so 2.96 counts as 3.0.
 * - Missing BPM or key on either side → no badge (null).
 *
 * Every mix badge in the app comes from here (`TransitionBadge` in
 * `components/mix-badges.tsx`): the Dig pool, the Set Planner's track list,
 * What's Next and Recommendations, and the Energy Arc's node rings
 * (`lib/arc-colors.ts`). Key exports: `mixBadge`, `keyCompatBetween`,
 * `MIX_BADGES`, `effectiveBpmDelta`, `keyRelation`, `SMALL_BPM_CHANGE`,
 * `LARGE_BPM_CHANGE`, `MixBadge`, `MixBadgeKind`, `MixBadgeTone`,
 * `MixBadgeTrack`, `KeyRelation`.
 */
import { getKeyCompatibility, parseMusicalKeyString, type CamelotKey, type KeyCompatibility } from "@/lib/camelot";

export type MixBadgeKind =
  | "smooth_mix"
  | "subtle_shift"
  | "building_energy"
  | "energy_push"
  | "wind_down"
  | "hard_transition"
  | "energy_drop";

export type KeyRelation = "compatible" | "adjacent" | "clash";

/** How hard the blend is: good → easy, hard → needs a trick (echo out, cut, loop). */
export type MixBadgeTone = "good" | "ok" | "caution" | "hard";

/** |Δ| under this is a small tempo change. */
export const SMALL_BPM_CHANGE = 3;
/** |Δ| at or over this is a large tempo change. */
export const LARGE_BPM_CHANGE = 6;

export const MIX_BADGES: Record<MixBadgeKind, { label: string; tone: MixBadgeTone; description: string }> = {
  smooth_mix: { label: "Smooth Mix", tone: "good", description: "Same tempo, keys that blend. Long mix, no tricks." },
  subtle_shift: { label: "Subtle Shift", tone: "good", description: "Same tempo, a neighbouring key. A small colour change." },
  building_energy: { label: "Building Energy", tone: "good", description: "Tempo up a little, keys that blend. Lifts the room." },
  energy_push: { label: "Energy Push", tone: "ok", description: "Tempo up and a key step. A deliberate push." },
  wind_down: { label: "Wind Down", tone: "ok", description: "Tempo comes down a few BPM. Eases the floor." },
  energy_drop: { label: "Energy Drop", tone: "caution", description: "A big tempo drop with a matching key. Plan the cut." },
  hard_transition: { label: "Hard Transition", tone: "hard", description: "Big tempo jump or clashing keys. Cut, echo out or bridge." },
};

export interface MixBadge {
  kind: MixBadgeKind;
  label: string;
  tone: MixBadgeTone;
  /** B − A in BPM after half/double-time matching, to 0.1. */
  bpmDelta: number;
  keyRelation: KeyRelation;
  /** e.g. "+4 BPM · 8A → 9A · Building Energy: Tempo up a little, keys that blend. Lifts the room." */
  tooltip: string;
}

/** Any track shape with a tempo and a key: Dig/pool tracks (`camelot`), set rows (`camelot_label`), search results. */
export interface MixBadgeTrack {
  bpm: number | null;
  /** Camelot label ("8A") or a parsed key. */
  camelot?: string | CamelotKey | null;
  /** The Set Planner's name for `camelot`. */
  camelot_label?: string | null;
  /** Used when neither Camelot field is set, e.g. "Am". */
  musical_key?: string | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * B's tempo minus A's, taking B at ×1, ×2 or ×½ — whichever is closest to A —
 * so a half-time listing doesn't read as a 60 BPM jump.
 */
export function effectiveBpmDelta(fromBpm: number, toBpm: number): number {
  const best = [toBpm, toBpm * 2, toBpm / 2].reduce((a, b) => (Math.abs(b - fromBpm) < Math.abs(a - fromBpm) ? b : a));
  return round1(best - fromBpm);
}

export function keyRelation(a: CamelotKey, b: CamelotKey): KeyRelation {
  const { type } = getKeyCompatibility(a, b);
  if (type === "perfect" || type === "relative" || type === "energy_boost" || type === "energy_drop") return "compatible";
  return type === "incompatible" ? "clash" : "adjacent";
}

function camelotOf(track: MixBadgeTrack): CamelotKey | null {
  if (track.camelot && typeof track.camelot === "object") return track.camelot;
  const label = track.camelot || track.camelot_label;
  return (label ? parseMusicalKeyString(label) : null) ?? (track.musical_key ? parseMusicalKeyString(track.musical_key) : null);
}

/** The track's Camelot label as the badge reads it (Camelot, else a musical key like "A minor"), or null. */
export const keyLabelOf = (track: MixBadgeTrack): string | null => camelotOf(track)?.label ?? null;

/** How `from`'s key sits with `to`'s on the wheel (needs only the keys), for colouring a Camelot badge; null when either key is unknown. */
export function keyCompatBetween(from: MixBadgeTrack, to: MixBadgeTrack): KeyCompatibility | null {
  const [a, b] = [camelotOf(from), camelotOf(to)];
  return a && b ? getKeyCompatibility(a, b) : null;
}

function badgeKind(delta: number, relation: KeyRelation): MixBadgeKind {
  if (relation === "clash" || delta >= LARGE_BPM_CHANGE) return "hard_transition";
  if (delta <= -LARGE_BPM_CHANGE) return relation === "compatible" ? "energy_drop" : "hard_transition";
  if (delta <= -SMALL_BPM_CHANGE) return "wind_down";
  if (delta >= SMALL_BPM_CHANGE) return relation === "compatible" ? "building_energy" : "energy_push";
  return relation === "compatible" ? "smooth_mix" : "subtle_shift";
}

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : "±"}${Math.abs(n)}`;

/** The badge for mixing `from` into `to`, or null when either lacks a BPM or key. */
export function mixBadge(from: MixBadgeTrack, to: MixBadgeTrack): MixBadge | null {
  const [a, b] = [camelotOf(from), camelotOf(to)];
  if (!from.bpm || !to.bpm || !a || !b) return null;
  const bpmDelta = effectiveBpmDelta(from.bpm, to.bpm);
  const relation = keyRelation(a, b);
  const kind = badgeKind(bpmDelta, relation);
  const { label, tone, description } = MIX_BADGES[kind];
  return {
    kind,
    label,
    tone,
    bpmDelta,
    keyRelation: relation,
    tooltip: `${signed(bpmDelta)} BPM · ${a.label} → ${b.label} · ${label}: ${description}`,
  };
}
