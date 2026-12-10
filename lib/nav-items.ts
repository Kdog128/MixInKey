/**
 * App navigation, organised around the DJ set cycle (`lib/cycle.ts`): the
 * cycle stages that are built, in cycle order, then the tools (Compatibility,
 * Studio, Mashups, Favorites, Recommendations, History, Taste, Festival
 * Match, Settings).
 *
 * Used by `components/app-sidebar.tsx` (desktop: two groups) and
 * `components/app-mobile-nav.tsx` (phone: `mobileNavLayout()` — a bottom bar
 * plus a Tools sheet).
 *
 * Key exports: `NavItem`, `CYCLE_NAV_ITEMS`, `TOOL_NAV_ITEMS`, `NAV_ITEMS`,
 * `getActiveNavHref`, `mobileNavLayout`, `handleNavClick`.
 */
import { CYCLE_STAGES } from "@/lib/cycle";
import { dispatchCompatibilityNavReset } from "@/lib/compatibility-nav-reset";
import type { GradientFlowIconName } from "@/lib/gradient-flow-masks";
import { normalizePathname } from "@/lib/nav-active";

export interface NavItem {
  href: string;
  label: string;
  mobileLabel: string;
  icon: GradientFlowIconName;
  /** One line for the phone Tools sheet. */
  description: string;
  match: (path: string) => boolean;
}

export const CYCLE_NAV_ITEMS: readonly NavItem[] = CYCLE_STAGES.flatMap((stage) =>
  stage.href
    ? [
        {
          href: stage.href,
          label: stage.label,
          mobileLabel: stage.label,
          icon: stage.icon,
          description: stage.summary,
          match: stage.match ?? ((path: string) => path.startsWith(stage.href!)),
        },
      ]
    : []
);

export const TOOL_NAV_ITEMS: readonly NavItem[] = [
  {
    href: "/",
    label: "Compatibility",
    mobileLabel: "Mix",
    icon: "disc-3",
    description: "Score two tracks on key and BPM",
    match: (path) => path === "/",
  },
  {
    href: "/studio",
    label: "Studio",
    mobileLabel: "Studio",
    icon: "audio-waveform",
    description: "Stems, mashups and re-edits, in the browser",
    match: (path) => path.startsWith("/studio"),
  },
  {
    href: "/mashups",
    label: "Mashups",
    mobileLabel: "Mashups",
    icon: "blend",
    description: "Find a vocal for a beat, or a beat for a vocal",
    match: (path) => path.startsWith("/mashups"),
  },
  {
    href: "/favorites",
    label: "Favorites",
    mobileLabel: "Favs",
    icon: "heart",
    description: "Tracks you've hearted",
    match: (path) => path.startsWith("/favorites"),
  },
  {
    href: "/recommendations",
    label: "Recommendations",
    mobileLabel: "Recs",
    icon: "sparkles",
    description: "Tracks that mix with your favorites",
    match: (path) => path.startsWith("/recommendations"),
  },
  {
    href: "/history",
    label: "History",
    mobileLabel: "History",
    icon: "clock",
    description: "Pairs you've compared",
    match: (path) => path.startsWith("/history"),
  },
  {
    href: "/taste",
    label: "Taste",
    mobileLabel: "Taste",
    icon: "sliders-horizontal",
    description: "What MixInKey knows about your taste",
    match: (path) => path.startsWith("/taste"),
  },
  {
    href: "/festival",
    label: "Festival Match",
    mobileLabel: "Festival",
    icon: "tent",
    description: "Who on a lineup is worth seeing",
    match: (path) => path.startsWith("/festival"),
  },
  {
    href: "/settings",
    label: "Settings",
    mobileLabel: "Settings",
    icon: "settings",
    description: "Backup & restore",
    match: (path) => path.startsWith("/settings"),
  },
];

export const NAV_ITEMS: readonly NavItem[] = [...CYCLE_NAV_ITEMS, ...TOOL_NAV_ITEMS];

export function getActiveNavHref(pathname: string): string | null {
  const path = normalizePathname(pathname);
  let best: NavItem | null = null;

  for (const item of NAV_ITEMS) {
    if (!item.match(path)) continue;
    if (!best || item.href.length > best.href.length) {
      best = item;
    }
  }

  return best?.href ?? null;
}

/** Bar slots before the Tools button; the stages always get a slot. */
const MOBILE_BAR_SLOTS = 4;

/**
 * Phone layout: every built cycle stage in the bar, then tools in their order
 * until the bar holds four items, then a Tools button whose sheet lists the
 * rest. Today that's Dig · Plan · Prep · Perform · Tools (Compatibility is
 * first in the sheet); with all five stages built it becomes the five stages
 * + Tools.
 */
export function mobileNavLayout(
  stages: readonly NavItem[] = CYCLE_NAV_ITEMS,
  tools: readonly NavItem[] = TOOL_NAV_ITEMS
): { bar: NavItem[]; sheet: NavItem[] } {
  const pinned = Math.max(0, MOBILE_BAR_SLOTS - stages.length);
  return { bar: [...stages, ...tools.slice(0, pinned)], sheet: tools.slice(pinned) };
}

export function handleNavClick(href: string, pathname: string) {
  if (href === "/" && normalizePathname(pathname) === "/") {
    dispatchCompatibilityNavReset();
  }
}
