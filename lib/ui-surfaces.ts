/**
 * The app's surface language: flat, neutral dark cards and fields, page and
 * section layout classes, buttons, fields, and the album-artwork card
 * background (`artworkBackdrop`). Colour is kept for meaning (the accent,
 * mix verdicts, key badges); surfaces stay grey. The brand gradient marks page
 * identity only: `PageHeader`'s title, the active nav item and `PRIMARY_BUTTON_CLASS`.
 *
 * Used by every page and card. Key exports: `COHESIVE_SURFACE_STYLE`,
 * `cohesiveSurfaceStyle`, `cohesiveCardStyle`, `COHESIVE_CARD_CLASS`,
 * `COHESIVE_INNER_CARD_CLASS`, `PAGE_CONTENT_CLASS`, `PAGE_SECTION_CARD_CLASS`,
 * `PRIMARY_BUTTON_CLASS`, `ACCENT_BUTTON_CLASS`, `SECONDARY_BUTTON_CLASS`, `FIELD_CLASS`,
 * `EYEBROW_CLASS`, `artworkBackdrop`.
 */
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

/** The card surface — app-wide panels, cards, and fields. */
export const COHESIVE_SURFACE_STYLE = {
  backgroundColor: "var(--card)",
} as const;

/** Recessed surface for nested fields and labels. */
export const NEUTRAL_SURFACE_STYLE = {
  backgroundColor: "var(--background)",
} as const;

export const NEUTRAL_FIELD_SURFACE_CLASS = "bg-background";

/** Standard page card / section container. */
export const COHESIVE_CARD_CLASS = "min-w-0 max-w-full rounded-xl border border-border";

/** App page layout — content column below sidebar. */
export const PAGE_CONTENT_CLASS =
  "relative z-10 mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-6 overflow-x-clip px-4 py-10";

/** Primary section card padding (Set Planner, Favorites, etc.). */
export const PAGE_SECTION_CARD_CLASS = cn(COHESIVE_CARD_CLASS, "p-5 md:p-6");

/** Nested card, stat box, or list row container. */
export const COHESIVE_INNER_CARD_CLASS = "rounded-lg border border-border";

/** Small control / input surface (buttons, fields). */
export const COHESIVE_CONTROL_SURFACE_CLASS = "rounded-md border border-border";

/** The card surface fill. */
export function cohesiveSurfaceStyle(): typeof COHESIVE_SURFACE_STYLE {
  return COHESIVE_SURFACE_STYLE;
}

/** Fill for card containers. */
export function cohesiveCardStyle(): typeof COHESIVE_SURFACE_STYLE {
  return COHESIVE_SURFACE_STYLE;
}

/** The page's one primary action (Build the 50, Build the set, Perform this set…): the brand gradient fill. */
export const PRIMARY_BUTTON_CLASS = cn(
  "brand-gradient-fill inline-flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-semibold text-white transition-[filter]",
  "hover:brightness-110",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c084fc] focus-visible:ring-offset-2 focus-visible:ring-offset-background",
  "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100"
);

/** Accent call-to-action button (Load, Save name, Add to set). */
export const ACCENT_BUTTON_CLASS = cn(
  "inline-flex items-center justify-center gap-2 rounded-md border border-[#a855f7]/40 bg-[#a855f7]/15 px-3 py-2 text-sm font-medium text-[#d8b4fe] transition-colors",
  "hover:border-[#a855f7]/60 hover:bg-[#a855f7]/25",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
  "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-[#a855f7]/15"
);

/** Quiet bordered button on the card surface; pair with `cohesiveSurfaceStyle()`. */
export const SECONDARY_BUTTON_CLASS = cn(
  "inline-flex items-center justify-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-medium transition-colors",
  "hover:border-white/20 hover:bg-white/[0.04]",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
  "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-border disabled:hover:bg-transparent"
);

/** Text input, select or textarea on a neutral field surface. */
export const FIELD_CLASS = cn(
  "w-full min-w-0 rounded-md border border-border px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50 outline-none transition-colors",
  NEUTRAL_FIELD_SURFACE_CLASS,
  "focus:border-[#a855f7]/60 focus:ring-2 focus:ring-[#a855f7]/20 disabled:opacity-60"
);

/** Small uppercase label above a list or field group. */
export const EYEBROW_CLASS = "text-[10px] font-semibold uppercase tracking-widest text-muted-foreground";

/**
 * Album artwork as a faint card background (`.artwork-backdrop` in
 * globals.css): spread `className` and `style` onto the card. Blurred on
 * cards (gig cards, Dig pool rows, suggestions); `blur: 0` plus `scrim` for
 * Set Planner rows (artwork across the row, a dark scrim behind the text).
 * Nothing without a URL.
 */
export function artworkBackdrop(
  url: string | null | undefined,
  { blur = 22, opacity = 0.14, scrim = false }: { blur?: number; opacity?: number; scrim?: boolean } = {}
): { className: string; style: CSSProperties } {
  if (!url) return { className: "", style: {} };
  return {
    className: cn("artwork-backdrop", scrim && "artwork-backdrop-scrim"),
    style: {
      "--artwork": `url(${JSON.stringify(url)})`,
      "--artwork-blur": `${blur}px`,
      "--artwork-opacity": String(opacity),
    } as CSSProperties,
  };
}
