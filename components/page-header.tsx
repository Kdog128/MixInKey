/**
 * Every page's header. Top-level pages (the ones in the nav) get the
 * gradient title pill, with any factual `meta` line inside it so it stays
 * legible over the artwork wall. Sub-pages pass `breadcrumbs` and get a
 * compact card instead: the trail, a smaller title and the meta line. A null
 * title or meta renders a placeholder bar, so a page can show its header
 * before its data arrives.
 *
 * Key exports: `PageHeader`, `Crumb`.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { GradientFlowIcon } from "@/components/gradient-flow-icon";
import type { GradientFlowIconName } from "@/lib/gradient-flow-masks";
import {
  COHESIVE_CARD_CLASS,
  COHESIVE_PANEL_CLASS,
  COHESIVE_TITLE_SHADOW,
  COHESIVE_SURFACE_STYLE,
  SKELETON_CLASS,
  cohesiveCardStyle,
} from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Matches Compatibility page title pill — icon and title in one bordered/glowing container. */
const PAGE_TITLE_PILL_CLASS =
  "inline-flex w-fit min-w-0 max-w-full items-center rounded-2xl border border-[#a855f7]/60 px-4 py-2.5";

export interface Crumb {
  href: string;
  label: string;
}

interface PageHeaderProps {
  icon: GradientFlowIconName;
  /** Null while it loads (sub-pages): a placeholder bar holds its place. */
  title: string | null;
  /**
   * Short factual line (a date, a location), on the header's own surface so
   * it stays legible over the artwork wall. Not for taglines. Null while it
   * loads (sub-pages).
   */
  meta?: string | null;
  /**
   * A sub-page's trail up to (not including) itself: Venues › for a venue.
   * Gives the compact header; top-level pages leave it out and get the pill.
   */
  breadcrumbs?: Crumb[];
  titleExtra?: ReactNode;
  className?: string;
}

export function PageHeader({ icon, title, meta, breadcrumbs, titleExtra, className }: PageHeaderProps) {
  if (breadcrumbs) {
    return (
      <header className={cn(COHESIVE_CARD_CLASS, "flex flex-col gap-1.5 px-5 py-4", className)} style={cohesiveCardStyle()}>
        <nav aria-label="Breadcrumb">
          <ol className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            {breadcrumbs.map((crumb) => (
              <li key={crumb.href} className="flex min-w-0 items-center gap-1">
                <Link
                  href={crumb.href}
                  className="truncate rounded font-medium transition-colors hover:text-[#c084fc] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
                >
                  {crumb.label}
                </Link>
                <ChevronRight className="size-3.5 flex-shrink-0 opacity-60" aria-hidden="true" />
              </li>
            ))}
          </ol>
        </nav>
        <div className="flex min-w-0 items-center gap-2.5">
          <GradientFlowIcon name={icon} className="size-5 flex-shrink-0" />
          <h1 className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight text-foreground md:text-xl">
            {title ?? <span className={cn(SKELETON_CLASS, "inline-block h-5 w-48 align-middle")} aria-label="Loading" />}
          </h1>
          {titleExtra}
        </div>
        {meta !== undefined && (
          <p className="text-sm text-muted-foreground">
            {meta ?? <span className={cn(SKELETON_CLASS, "inline-block h-3.5 w-72 max-w-full align-middle")} aria-hidden="true" />}
          </p>
        )}
      </header>
    );
  }

  return (
    <header className={cn("flex flex-col items-start gap-2", className)}>
      <div className="flex min-w-0 max-w-full items-center gap-2">
        <div
          className={cn(PAGE_TITLE_PILL_CLASS, COHESIVE_PANEL_CLASS)}
          style={{
            ...COHESIVE_SURFACE_STYLE,
            ...COHESIVE_TITLE_SHADOW,
          }}
        >
          <div className="-ml-0.5 flex size-10 flex-shrink-0 items-center justify-center">
            <GradientFlowIcon name={icon} className="size-6" />
          </div>
          <div className="ml-0.5 flex min-w-0 flex-col">
            <h1 className="gradient-flow-text line-clamp-2 text-xl font-bold tracking-tight break-words md:text-2xl">
              {title}
            </h1>
            {meta ? <p className="truncate text-xs text-muted-foreground md:text-sm">{meta}</p> : null}
          </div>
        </div>
        {titleExtra}
      </div>
    </header>
  );
}
