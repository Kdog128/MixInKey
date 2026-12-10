import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: string;
  description?: string;
  titleExtra?: ReactNode;
  className?: string;
}

/** A page's title, an optional control beside it, and an optional one-line description. */
export function PageHeader({ title, description, titleExtra, className }: PageHeaderProps) {
  return (
    <header className={cn("flex flex-col items-start gap-1.5", className)}>
      <div className="flex min-w-0 max-w-full items-center gap-2">
        <h1 className="line-clamp-2 text-2xl font-semibold tracking-tight break-words text-foreground">{title}</h1>
        {titleExtra}
      </div>
      {description ? <p className="max-w-prose text-sm text-muted-foreground">{description}</p> : null}
    </header>
  );
}
