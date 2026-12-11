/**
 * App navigation, in four groups:
 *   Core   — the original MixInKey tools (Compatibility, Set Planner,
 *            Recommendations, Favorites, History)
 *   Gigs   — the gig workflow (`lib/cycle.ts`): Gigs (where a gig is dug),
 *            Prep, Perform and Review
 *   Create — Studio, Mashups
 *   You    — Taste profile, Venues, Festival Match and Settings (backup,
 *            accounts, Spotify / Last.fm)
 *
 * Used by `components/app-sidebar.tsx` (desktop: one block per group) and
 * `components/app-mobile-nav.tsx` (phone: `mobileNavLayout()` — a bottom bar
 * plus a "More" sheet).
 *
 * Key exports: `NavItem`, `NavGroup`, `NAV_GROUPS`, `NAV_ITEMS`,
 * `CYCLE_NAV_ITEMS`, `getActiveNavHref`, `mobileNavLayout`, `handleNavClick`.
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
  /** One line for the phone "More" sheet. */
  description: string;
  match: (path: string) => boolean;
}

export interface NavGroup {
  id: "core" | "gigs" | "create" | "you";
  label: string;
  items: readonly NavItem[];
}

/** Cycle stages that have a route, as nav items. Plan lives in Core as "Set Planner". */
export const CYCLE_NAV_ITEMS: readonly NavItem[] = CYCLE_STAGES.flatMap((stage) =>
  stage.href
    ? [
        {
          href: stage.href,
          label: stage.id === "dig" ? "Gigs" : stage.id === "plan" ? "Set Planner" : stage.label,
          mobileLabel: stage.id === "dig" ? "Gigs" : stage.id === "plan" ? "Set" : stage.label,
          icon: stage.id === "dig" ? ("calendar" as const) : stage.icon,
          description: stage.summary,
          match: stage.match ?? ((path: string) => path.startsWith(stage.href!)),
        },
      ]
    : []
);

const cycleItem = (href: string) => CYCLE_NAV_ITEMS.find((item) => item.href === href);

const COMPATIBILITY: NavItem = {
  href: "/",
  label: "Compatibility",
  mobileLabel: "Mix",
  icon: "disc-3",
  description: "Score two tracks on key and BPM",
  match: (path) => path === "/",
};

const CORE_ITEMS: readonly NavItem[] = [
  COMPATIBILITY,
  ...[cycleItem("/setlist")].filter((item): item is NavItem => Boolean(item)),
  {
    href: "/recommendations",
    label: "Recommendations",
    mobileLabel: "Recs",
    icon: "sparkles",
    description: "Tracks that mix with your favorites",
    match: (path) => path.startsWith("/recommendations"),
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
    href: "/history",
    label: "History",
    mobileLabel: "History",
    icon: "clock",
    description: "Pairs you've compared",
    match: (path) => path.startsWith("/history"),
  },
];

const GIG_ITEMS: readonly NavItem[] = CYCLE_NAV_ITEMS.filter((item) => item.href !== "/setlist");

const CREATE_ITEMS: readonly NavItem[] = [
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
];

const YOU_ITEMS: readonly NavItem[] = [
  {
    href: "/taste",
    label: "Taste profile",
    mobileLabel: "Taste",
    icon: "sliders-horizontal",
    description: "What MixInKey knows about your taste",
    match: (path) => path.startsWith("/taste"),
  },
  {
    href: "/gigs/venues",
    label: "Venues",
    mobileLabel: "Venues",
    icon: "map-pin",
    description: "The rooms you play and what works there",
    match: (path) => path === "/gigs/venues" || path.startsWith("/gigs/venues/"),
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
    description: "Backup, accounts, Spotify and Last.fm",
    match: (path) => path.startsWith("/settings"),
  },
];

export const NAV_GROUPS: readonly NavGroup[] = [
  { id: "core", label: "Core", items: CORE_ITEMS },
  { id: "gigs", label: "Gigs", items: GIG_ITEMS },
  { id: "create", label: "Create", items: CREATE_ITEMS },
  { id: "you", label: "You", items: YOU_ITEMS },
];

export const NAV_ITEMS: readonly NavItem[] = NAV_GROUPS.flatMap((group) => group.items);

/** The most specific item whose route matches (so /gigs/venues lights Venues, not Gigs). */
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

/** Hrefs pinned to the phone bar, in order; everything else goes in the "More" sheet. */
const MOBILE_BAR_HREFS = ["/", "/setlist", "/gigs", "/perform"] as const;

/**
 * Phone layout: Compatibility, Set Planner, Gigs and Perform in the bar, then
 * a "More" button whose sheet lists every other item in group order.
 */
export function mobileNavLayout(
  items: readonly NavItem[] = NAV_ITEMS
): { bar: NavItem[]; sheet: NavItem[] } {
  const bar = MOBILE_BAR_HREFS.flatMap((href) => items.filter((item) => item.href === href));
  const sheet = items.filter((item) => !bar.includes(item));
  return { bar, sheet };
}

export function handleNavClick(href: string, pathname: string) {
  if (href === "/" && normalizePathname(pathname) === "/") {
    dispatchCompatibilityNavReset();
  }
}
