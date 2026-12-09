"use client";

/**
 * Collapsible sections for the Compatibility results dashboard.
 *
 * - `SectionLayoutProvider` shares one `useSectionLayout()` state
 *   (`lib/section-layout.ts`) with every section below it.
 * - `CollapsibleSection` is an inner card (or, with `variant="group"`, a plain
 *   group inside a card) whose header is a button with `aria-expanded`. The
 *   caret rotates, the body slides open (no motion under
 *   `prefers-reduced-motion`), and a collapsed header shows a one-line
 *   summary plus a colored dot when the section holds a warning.
 * - `SectionLayoutControl` is the Expand all / Collapse all / Reset layout group.
 *
 * Used by `components/compatibility-card.tsx` and `components/key-shift.tsx`.
 */
import { createContext, useContext, useId, useState } from "react";
import { ChevronDown, ChevronsDownUp, ChevronsUpDown, RotateCcw } from "lucide-react";
import type { SectionLayout } from "@/lib/section-layout";
import { useMediaQuery } from "@/lib/use-media-query";
import { COHESIVE_INNER_CARD_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const SectionLayoutContext = createContext<SectionLayout | null>(null);

export const SectionLayoutProvider = SectionLayoutContext.Provider;

function useLayoutContext(): SectionLayout {
  const layout = useContext(SectionLayoutContext);
  if (!layout) throw new Error("CollapsibleSection must be rendered inside a SectionLayoutProvider");
  return layout;
}

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50";

export function CollapsibleSection({
  id,
  title,
  icon: Icon,
  summary,
  warning,
  actions,
  variant = "card",
  grow = false,
  className,
  bodyClassName,
  children,
}: {
  /** Key in the section layout (open/closed state, remembered per visitor). */
  id: string;
  title: string;
  icon: React.ElementType;
  /** One line shown after the title while collapsed. */
  summary?: React.ReactNode;
  /** Color of the warning dot shown while collapsed; none when null. */
  warning?: string | null;
  /** Header controls between the title and the caret, shown while open. */
  actions?: React.ReactNode;
  variant?: "card" | "group";
  /** While open, fill the free height of a flex-column parent (the body gets `h-full`). */
  grow?: boolean;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}) {
  const layout = useLayoutContext();
  const open = layout.isOpen(id);
  const bodyId = useId();
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  // Clip the body only while it is closed or sliding, so tooltips inside an open section aren't cut off.
  const [settled, setSettled] = useState(open);
  const clip = !open || (!reducedMotion && !settled);
  const card = variant === "card";
  const Heading = card ? "h3" : "h4";
  const toggle = () => layout.toggle(id);
  // Hovering either toggle (title or caret) lights both.
  const hoverAccent = "group-has-[[data-section-toggle]:hover]/header:text-[#c084fc]";

  return (
    <section
      className={cn(
        card ? cn(COHESIVE_INNER_CARD_CLASS, "px-3 py-1.5") : "border-t border-border/50",
        "flex min-w-0 flex-col",
        grow && open && "flex-1",
        className
      )}
      style={card ? cohesiveSurfaceStyle() : undefined}
    >
      <div className="group/header flex min-h-9 items-center gap-1">
        <Heading className="flex min-w-0 flex-1">
          <button
            type="button"
            data-section-toggle
            onClick={toggle}
            aria-expanded={open}
            aria-controls={bodyId}
            className={cn("flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-1 text-left", FOCUS_RING)}
          >
            <Icon
              className={cn("shrink-0", card ? "size-4 text-[#a855f7]" : "size-3.5 text-muted-foreground")}
              aria-hidden
            />
            <span
              className={cn(
                "shrink-0 transition-colors",
                card ? "text-sm font-semibold tracking-wide text-foreground" : "text-xs font-semibold text-muted-foreground",
                hoverAccent
              )}
            >
              {title}
            </span>
            {!open && summary && (
              <span className="min-w-0 truncate text-xs text-muted-foreground">
                <span aria-hidden>· </span>
                {summary}
              </span>
            )}
            {!open && warning && (
              <span
                aria-hidden
                className="size-1.5 shrink-0 rounded-full"
                style={{ background: warning, boxShadow: `0 0 6px ${warning}` }}
              />
            )}
          </button>
        </Heading>
        {open && actions}
        {/* Mouse target only: the title button above is the accessible toggle. */}
        <button
          type="button"
          data-section-toggle
          tabIndex={-1}
          aria-hidden
          onClick={toggle}
          className="flex size-8 shrink-0 items-center justify-center rounded-md"
        >
          <ChevronDown
            className={cn(
              "size-4 text-muted-foreground opacity-60 transition-[transform,color,opacity] duration-200 group-has-[[data-section-toggle]:hover]/header:opacity-100 motion-reduce:transition-none",
              hoverAccent,
              open && "rotate-180"
            )}
          />
        </button>
      </div>

      <div
        id={bodyId}
        inert={!open}
        onTransitionEnd={(event) => {
          if (event.target === event.currentTarget) setSettled(open);
        }}
        className={cn(
          "grid grid-cols-1 transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
          grow && "flex-1"
        )}
      >
        <div className={cn("min-h-0", clip && "overflow-hidden")}>
          <div className={cn(card ? "px-1 pb-2 pt-1" : "pb-2", grow && "h-full", bodyClassName)}>{children}</div>
        </div>
      </div>
    </section>
  );
}

/** Expand all / Collapse all / Reset layout. Labels show from the `@4xl` container width up. */
export function SectionLayoutControl({ className }: { className?: string }) {
  const layout = useLayoutContext();
  const items = [
    { label: "Expand all", icon: ChevronsUpDown, run: () => layout.setAll(true), unavailable: layout.allOpen },
    { label: "Collapse all", icon: ChevronsDownUp, run: () => layout.setAll(false), unavailable: layout.allClosed },
    { label: "Reset layout", icon: RotateCcw, run: layout.reset, unavailable: !layout.customized },
  ];

  return (
    <div
      role="group"
      aria-label="Section layout"
      className={cn("inline-flex shrink-0 divide-x divide-border overflow-hidden rounded-md border border-border", className)}
    >
      {items.map(({ label, icon: Icon, run, unavailable }) => (
        <button
          key={label}
          type="button"
          title={label}
          aria-label={label}
          // aria-disabled keeps focus on the button after it becomes unavailable.
          aria-disabled={unavailable}
          onClick={unavailable ? undefined : run}
          className={cn(
            "inline-flex h-7 items-center gap-1.5 px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-[#a855f7]/10 hover:text-[#c084fc] aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:hover:bg-transparent aria-disabled:hover:text-muted-foreground focus-visible:ring-inset",
            FOCUS_RING
          )}
        >
          <Icon className="size-3.5" aria-hidden />
          <span className="hidden @4xl:inline">{label}</span>
        </button>
      ))}
    </div>
  );
}
