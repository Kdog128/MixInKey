/**
 * The DJ set cycle: Dig → Plan → Prep → Perform → Review.
 *
 * Each stage pairs with one gig status (`gigs.status`): a gig is "digging"
 * while its pool is researched, "planned" once it has a set, "prepped" when
 * it's ready for the decks, "played" after the set (the brief's Play stage,
 * shown as Perform) and "reviewed" after the post-set review.
 *
 * `href` is where the stage lives in the app, or null while the stage isn't
 * built yet. The nav (`lib/nav-items.ts`) shows only stages with an href; the
 * cycle indicator (`components/cycle-indicator.tsx`) shows all five and marks
 * unbuilt ones. Later phases switch a stage on by giving it an href.
 *
 * Key exports: `GIG_STATUSES`, `GigStatus`, `CYCLE_STAGES`, `CycleStage`,
 * `CycleStepState`, `cycleStageFor`, `cycleStepStates`.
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
  href: string | null;
  /** Routes that belong to the stage (for nav highlighting). */
  match?: (path: string) => boolean;
}

/** A gig's post-set review page (`/gigs/<id>/review`) belongs to Review, not Dig. */
const isGigReview = (path: string) => /^\/gigs\/[^/]+\/review(?:[/?#]|$)/.test(path);

export const CYCLE_STAGES: readonly CycleStage[] = [
  {
    id: "dig",
    label: "Dig",
    status: "digging",
    summary: "Brief the gig and dig its pool",
    icon: "shovel",
    href: "/gigs",
    match: (path) => path === "/gigs" || (path.startsWith("/gigs/") && !isGigReview(path)),
  },
  {
    id: "plan",
    label: "Plan",
    status: "planned",
    summary: "Shape the tracks into a set",
    icon: "list-music",
    href: "/setlist",
    match: (path) => path.startsWith("/setlist"),
  },
  {
    id: "prep",
    label: "Prep",
    status: "prepped",
    summary: "Get the set ready for the decks",
    icon: "package-check",
    href: "/prep",
    match: (path) => path.startsWith("/prep"),
  },
  {
    id: "perform",
    label: "Perform",
    status: "played",
    summary: "Play it live",
    icon: "audio-lines",
    href: "/perform",
    match: (path) => path.startsWith("/perform"),
  },
  {
    id: "review",
    label: "Review",
    status: "reviewed",
    summary: "Look back at what happened",
    icon: "star",
    href: "/review",
    match: (path) => path.startsWith("/review") || isGigReview(path),
  },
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
