/**
 * App navigation, in four groups: Core (the everyday tools, led by
 * Compatibility), Gigs (the gig list; a gig's Dig → Review cycle lives in
 * tabs on its page, `lib/cycle.ts`), Create (the Studio, with RMX inside, and
 * Mashups) and You (taste profile and venues).
 *
 * Used by `components/app-sidebar.tsx` (desktop: the groups top to bottom,
 * You pinned to the bottom), `components/app-mobile-nav.tsx` (phone:
 * `mobileNavLayout()` — Core and Gigs in a bottom bar, the rest in a More
 * sheet) and the 404 page (`NAV_ITEMS`), each rendering items with
 * `components/nav-link.tsx`.
 *
 * Key exports: `NavItem`, `NavGroup`, `NAV_GROUPS`, `NAV_ITEMS`,
 * `getActiveNavHref`, `mobileNavLayout`, `handleNavClick`.
 */
import { dispatchCompatibilityNavReset } from "@/lib/compatibility-nav-reset";
import type { GradientFlowIconName } from "@/lib/gradient-flow-masks";
import { normalizePathname } from "@/lib/nav-active";

export interface NavItem {
  href: string;
  label: string;
  mobileLabel: string;
  icon: GradientFlowIconName;
  /** One line for the phone's More sheet and the 404 page. */
  description: string;
  match: (path: string) => boolean;
  /** Load the page in full rather than client-side: the Studio needs its document's cross-origin isolation headers (`next.config.mjs`). */
  fullPageLoad?: true;
}

export interface NavGroup {
  id: "core" | "gigs" | "create" | "you";
  label: string;
  items: readonly NavItem[];
}

const under = (href: string) => (path: string) => path === href || path.startsWith(`${href}/`);

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    id: "core",
    label: "Core",
    items: [
      {
        href: "/",
        label: "Compatibility",
        mobileLabel: "Mix",
        icon: "disc-3",
        description: "Score two tracks on key and BPM",
        match: (path) => path === "/",
      },
      {
        href: "/setlist",
        label: "Set Planner",
        mobileLabel: "Planner",
        icon: "list-music",
        description: "Order a set and see every mix",
        match: under("/setlist"),
      },
      {
        href: "/recommendations",
        label: "Recommendations",
        mobileLabel: "Recs",
        icon: "sparkles",
        description: "Tracks that mix with your favorites",
        match: under("/recommendations"),
      },
      {
        href: "/favorites",
        label: "Favorites",
        mobileLabel: "Favs",
        icon: "heart",
        description: "Tracks you've hearted",
        match: under("/favorites"),
      },
      {
        href: "/history",
        label: "History",
        mobileLabel: "History",
        icon: "clock",
        description: "Pairs you've compared",
        match: under("/history"),
      },
    ],
  },
  {
    id: "gigs",
    label: "Gigs",
    items: [
      {
        href: "/gigs",
        label: "Gigs",
        mobileLabel: "Gigs",
        icon: "calendar",
        description: "Each gig from Dig to Review",
        // `/dig`, `/prep` and `/perform` are the old stage pages: they open a gig's tab (or Perform mode).
        match: (path) => ["/gigs", "/dig", "/prep", "/perform"].some((href) => under(href)(path)),
      },
    ],
  },
  {
    id: "create",
    label: "Create",
    items: [
      {
        href: "/studio",
        label: "Studio",
        mobileLabel: "Studio",
        icon: "audio-waveform",
        description: "Stems, mashups, re-edits and RMX",
        match: under("/studio"),
        fullPageLoad: true,
      },
      {
        href: "/mashups",
        label: "Mashups",
        mobileLabel: "Mashups",
        icon: "blend",
        description: "Find a vocal for a beat, or a beat for a vocal",
        match: under("/mashups"),
      },
    ],
  },
  {
    id: "you",
    label: "You",
    items: [
      {
        href: "/taste",
        label: "Taste profile",
        mobileLabel: "Taste",
        icon: "sliders-horizontal",
        description: "What MixInKey knows about your taste",
        match: under("/taste"),
      },
      {
        href: "/gigs/venues",
        label: "Venues",
        mobileLabel: "Venues",
        icon: "map-pin",
        description: "The rooms you play and what works there",
        match: under("/gigs/venues"),
      },
    ],
  },
];

export const NAV_ITEMS: readonly NavItem[] = NAV_GROUPS.flatMap((group) => group.items);

/** The most specific item for a path (`/gigs/venues` is Venues, not Gigs). */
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

const MOBILE_BAR_GROUPS: readonly NavGroup["id"][] = ["core", "gigs"];

/** Phone layout: Core and Gigs in the bottom bar, then a More button whose sheet lists the other groups. */
export function mobileNavLayout(): { bar: NavItem[]; sheet: NavGroup[] } {
  return {
    bar: NAV_GROUPS.filter((group) => MOBILE_BAR_GROUPS.includes(group.id)).flatMap((group) => group.items),
    sheet: NAV_GROUPS.filter((group) => !MOBILE_BAR_GROUPS.includes(group.id)),
  };
}

export function handleNavClick(href: string, pathname: string) {
  if (href === "/" && normalizePathname(pathname) === "/") {
    dispatchCompatibilityNavReset();
  }
}
