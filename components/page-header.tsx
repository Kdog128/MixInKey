import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: string;
  /** Short factual line under the title (a date, a location). Not for taglines. */
  meta?: string;
  /** Parent page link for sub-pages, shown above the title. */
  back?: { href: string; label: string };
  titleExtra?: ReactNode;
  className?: string;
}

/** A page's title, with an optional back link, a control beside it and a factual line under it. */
export function PageHeader({ title, meta, back, titleExtra, className }: PageHeaderProps) {
  return (
    <header className={cn("flex flex-col items-start gap-1.5", className)}>
      {back ? (
        <Link
          href={back.href}
          className="-ml-1 inline-flex items-center gap-0.5 rounded-md px-1 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronLeft className="size-3.5" aria-hidden="true" />
          {back.label}
        </Link>
      ) : null}
      <div className="flex min-w-0 max-w-full items-center gap-2">
        <h1 className="brand-gradient-text line-clamp-2 text-2xl font-semibold tracking-tight break-words">{title}</h1>
        {titleExtra}
      </div>
      {meta ? <p className="text-sm text-muted-foreground">{meta}</p> : null}
    </header>
  );
}
