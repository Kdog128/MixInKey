import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { GradientFlowIcon } from "@/components/gradient-flow-icon";
import type { GradientFlowIconName } from "@/lib/gradient-flow-masks";
import {
  COHESIVE_PANEL_CLASS,
  COHESIVE_TITLE_SHADOW,
  COHESIVE_SURFACE_STYLE,
} from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Matches Compatibility page title pill — icon and title in one bordered/glowing container. */
const PAGE_TITLE_PILL_CLASS =
  "inline-flex w-fit min-w-0 max-w-full items-center rounded-2xl border border-[#a855f7]/60 px-4 py-2.5";

interface PageHeaderProps {
  icon: GradientFlowIconName;
  title: string;
  /**
   * Short factual line (a date, a location). Rendered inside the pill so it
   * stays legible over the artwork wall. Not for taglines.
   */
  meta?: string;
  /** @deprecated Use `meta` for facts; page taglines were removed. */
  description?: string;
  /** Parent page link for sub-pages, shown above the pill. */
  back?: { href: string; label: string };
  titleExtra?: ReactNode;
  className?: string;
}

export function PageHeader({
  icon,
  title,
  meta,
  description,
  back,
  titleExtra,
  className,
}: PageHeaderProps) {
  const subline = meta ?? description;
  return (
    <header className={cn("flex flex-col items-start gap-2", className)}>
      {back ? (
        <Link
          href={back.href}
          className={cn(
            "inline-flex items-center gap-1 rounded-full border border-white/10 py-1 pr-3 pl-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
            COHESIVE_PANEL_CLASS
          )}
          style={COHESIVE_SURFACE_STYLE}
        >
          <ChevronLeft className="size-3.5" aria-hidden="true" />
          {back.label}
        </Link>
      ) : null}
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
            {subline ? (
              <p className="truncate text-xs text-muted-foreground md:text-sm">{subline}</p>
            ) : null}
          </div>
        </div>
        {titleExtra}
      </div>
    </header>
  );
}
