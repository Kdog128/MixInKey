/**
 * The DJ set cycle: Dig → Plan → Prep → Perform → Review.
 *
 * Each stage pairs with one gig status (`gigs.status`): a gig is "digging"
 * while its pool is researched, "planned" once it has a set, "prepped" when
 * it's ready for the decks, "played" after the set (the brief's Play stage,
 * shown as Perform) and "reviewed" after the post-set review.
 *
 * Each stage is a tab on the gig page (`app/gigs/[id]/(tabs)/`): `tab` is
 * its path below `/gigs/<id>` ("" for Dig, the gig's own page), or null
 * while the stage isn't built. The cycle indicator
 * (`components/cycle-indicator.tsx`) shows all five and marks unbuilt ones.
 * Later phases switch a stage on by giving it a tab.
 *
 * Key exports: `GIG_STATUSES`, `GigStatus`, `CYCLE_STAGES`, `CycleStage`,
 * `CycleStepState`, `cycleStageFor`, `cycleStepStates`, `gigStageHref`,
 * `gigHref`.
 */
import type { GradientFlowIconName } from "@/lib/gradient-flow-masks";

export const GIG_STATUSES = ["digging", "planned", "prepped", "played", "reviewed"] as const;
export type GigStatus = (typeof GIG_STATUSES)[number];

export interface CycleStage {
  id: "dig" | "plan" | "prep" | "perform" | "review";
  label: string;
  status: GigStatus;
  /** What happens in this stage, in the DJ's words. */
  summary: string;
  icon: GradientFlowIconName;
  /** The stage's tab below `/gigs/<id>`, or null while it isn't built. */
  tab: string | null;
}

export const CYCLE_STAGES: readonly CycleStage[] = [
  { id: "dig", label: "Dig", status: "digging", summary: "Brief the gig and dig its pool", icon: "shovel", tab: "" },
  { id: "plan", label: "Plan", status: "planned", summary: "Shape the tracks into a set", icon: "list-music", tab: "plan" },
  { id: "prep", label: "Prep", status: "prepped", summary: "Get the set ready for the decks", icon: "package-check", tab: "prep" },
  { id: "perform", label: "Perform", status: "played", summary: "Play it live", icon: "audio-lines", tab: "perform" },
  { id: "review", label: "Review", status: "reviewed", summary: "Look back at what happened", icon: "star", tab: null },
];

export type CycleStepState = "done" | "current" | "upcoming";

export function cycleStageFor(status: GigStatus): CycleStage {
  return CYCLE_STAGES.find((stage) => stage.status === status) ?? CYCLE_STAGES[0];
}

/** Per stage, in cycle order: stages before the gig's are done, its own is current. */
export function cycleStepStates(status: GigStatus): CycleStepState[] {
  const current = CYCLE_STAGES.indexOf(cycleStageFor(status));
  return CYCLE_STAGES.map((_, i) => (i < current ? "done" : i === current ? "current" : "upcoming"));
}

/** The stage's tab on a gig's page, or null while it isn't built. */
export function gigStageHref(gigId: string, stage: CycleStage): string | null {
  if (stage.tab == null) return null;
  return stage.tab ? `/gigs/${gigId}/${stage.tab}` : `/gigs/${gigId}`;
}

/** Where opening a gig lands: the tab of its stage, or of the last built stage before it. */
export function gigHref(gig: { id: string; status: GigStatus }): string {
  const reached = CYCLE_STAGES.slice(0, CYCLE_STAGES.indexOf(cycleStageFor(gig.status)) + 1);
  return reached.map((stage) => gigStageHref(gig.id, stage)).findLast(Boolean) ?? `/gigs/${gig.id}`;
}
