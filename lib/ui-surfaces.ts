/**
 * The app's surface language: the purple-tinted dark card and field surfaces,
 * page/section layout classes, shadows, buttons, fields, and the album-artwork
 * card background (`artworkBackdrop`).
 *
 * Used by every page and card. Key exports: `COHESIVE_SURFACE_STYLE`,
 * `cohesiveSurfaceStyle`, `cohesiveCardStyle`, `COHESIVE_CARD_CLASS`,
 * `COHESIVE_INNER_CARD_CLASS`, `PAGE_CONTENT_CLASS`, `PAGE_SECTION_CARD_CLASS`,
 * `ACCENT_BUTTON_CLASS`, `SECONDARY_BUTTON_CLASS`, `FIELD_CLASS`,
 * `EYEBROW_CLASS`, `SKELETON_CLASS`, `artworkBackdrop`.
 */
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

/** Purple-tinted dark surface — app-wide panels, cards, and fields. */
export const COHESIVE_SURFACE_STYLE = {
  backgroundColor: "rgba(0, 0, 0, 0.7)",
  backgroundImage:
    "linear-gradient(135deg, rgba(168,85,247,0.18) 0%, rgba(59,130,246,0.08) 50%, rgba(168,85,247,0.12) 100%)",
} as const;

/** @deprecated Use COHESIVE_SURFACE_STYLE — kept for Compatibility page imports. */
export const MAIN_PAGE_SURFACE_STYLE = COHESIVE_SURFACE_STYLE;

export const MAIN_PAGE_FIELD_SURFACE_STYLE = COHESIVE_SURFACE_STYLE;

export const COHESIVE_FIELD_SURFACE_STYLE = COHESIVE_SURFACE_STYLE;

/** Neutral grey/black surface for nested fields and labels (no purple tint). */
export const NEUTRAL_SURFACE_STYLE = {
  backgroundColor: "rgba(9, 9, 11, 0.8)",
} as const;

export const NEUTRAL_FIELD_SURFACE_CLASS = "bg-zinc-950/80";

/** Backdrop only — pair with COHESIVE_SURFACE_STYLE inline. */
export const COHESIVE_SURFACE_CLASS = "backdrop-blur-sm";

export const COHESIVE_FIELD_SURFACE_CLASS = "bg-transparent";

/** Panels over animated backgrounds (mosaic, etc.). */
export const COHESIVE_PANEL_CLASS = COHESIVE_SURFACE_CLASS;

/** Standard page card / section container. */
export const COHESIVE_CARD_CLASS = cn(
  "min-w-0 max-w-full rounded-2xl border border-border backdrop-blur-sm"
);

/** App page layout — content column below sidebar. */
export const PAGE_CONTENT_CLASS =
  "relative z-10 mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-8 overflow-x-clip px-4 py-12";

/** Primary section card padding (Set Planner, Favorites, etc.). */
export const PAGE_SECTION_CARD_CLASS = cn(COHESIVE_CARD_CLASS, "p-5 md:p-6");

/** Nested card, stat box, or list row container. */
export const COHESIVE_INNER_CARD_CLASS = cn(
  "rounded-xl border border-border"
);

/** Small control / input surface (buttons, fields). */
export const COHESIVE_CONTROL_SURFACE_CLASS = cn(
  "rounded-lg border border-border"
);

export const COHESIVE_CARD_SHADOW = {
  boxShadow: "0 0 40px rgba(0,0,0,0.5)",
} as const;

export const COHESIVE_TITLE_SHADOW = {
  boxShadow: "0 0 28px rgba(168,85,247,0.35)",
} as const;

export const COHESIVE_ENERGY_SHADOW = {
  boxShadow: "0 0 60px rgba(168,85,247,0.1)",
} as const;

/** Purple-tinted background fill without shadow. */
export function cohesiveSurfaceStyle(): typeof COHESIVE_SURFACE_STYLE {
  return COHESIVE_SURFACE_STYLE;
}

/** Background fill + shadow for card containers. */
export function cohesiveCardStyle(
  shadow: Record<string, string> = COHESIVE_CARD_SHADOW
): typeof COHESIVE_SURFACE_STYLE & Record<string, string> {
  return { ...COHESIVE_SURFACE_STYLE, ...shadow };
}

/** Purple call-to-action button (Load, Save name, Perform this set). */
export const ACCENT_BUTTON_CLASS = cn(
  "inline-flex items-center justify-center gap-2 rounded-lg border border-[#a855f7]/40 bg-[#a855f7]/15 px-3 py-2 text-sm font-semibold text-[#c084fc] transition-colors",
  "hover:border-[#a855f7]/60 hover:bg-[#a855f7]/25",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
  "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-[#a855f7]/15"
);

/** Quiet bordered button on the cohesive surface; pair with `cohesiveSurfaceStyle()`. */
export const SECONDARY_BUTTON_CLASS = cn(
  "inline-flex items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium transition-colors",
  "hover:border-[#a855f7]/40 hover:bg-[#a855f7]/10 hover:text-[#c084fc]",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
  "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-border disabled:hover:bg-transparent disabled:hover:text-inherit"
);

/** Text input, select or textarea on a neutral field surface. */
export const FIELD_CLASS = cn(
  "w-full min-w-0 rounded-lg border border-border px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50 outline-none transition-colors",
  NEUTRAL_FIELD_SURFACE_CLASS,
  "focus:border-[#a855f7]/60 focus:ring-2 focus:ring-[#a855f7]/20 disabled:opacity-60"
);

/** Small uppercase label above a list or field group. */
export const EYEBROW_CLASS = "text-[10px] font-semibold uppercase tracking-widest text-muted-foreground";

/** A pulsing placeholder bar while content loads; give it a size. */
export const SKELETON_CLASS = "animate-pulse rounded-md bg-white/[0.07] motion-reduce:animate-none";

/**
 * Album artwork as a faint card background (`.artwork-backdrop` in
 * globals.css): spread `className` and `style` onto the card. Blurred on
 * cards (gig cards, Dig pool rows, suggestions); `blur: 0` plus `scrim` for
 * Set Planner rows (artwork across the row, a dark scrim behind the text).
 * Nothing without a URL.
 */
export function artworkBackdrop(
  url: string | null | undefined,
  { blur = 22, opacity = 0.22, radius = "1.05rem", scrim = false }: { blur?: number; opacity?: number; radius?: string; scrim?: boolean } = {}
): { className: string; style: CSSProperties } {
  if (!url) return { className: "", style: {} };
  return {
    className: cn("artwork-backdrop", scrim && "artwork-backdrop-scrim"),
    style: {
      "--artwork": `url(${JSON.stringify(url)})`,
      "--artwork-blur": `${blur}px`,
      "--artwork-opacity": String(opacity),
      "--artwork-radius": radius,
    } as CSSProperties,
  };
}
