import { DatabaseZap } from "lucide-react";
import { GigsApiError } from "@/lib/gigs/client";
import { PAGE_SECTION_CARD_CLASS, cohesiveCardStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Shown instead of gigs when the database can't serve them yet (migration not applied, or no database). */
export function GigsUnavailable({ error, className }: { error: GigsApiError; className?: string }) {
  const body =
    error.code === "unconfigured"
      ? "Gigs are saved in the database, and this site isn't connected to one."
      : "The gig tables haven't been added to this site's database yet. Everything else keeps working.";
  return (
    <section className={cn(PAGE_SECTION_CARD_CLASS, "flex items-start gap-3", className)} style={cohesiveCardStyle()} role="status">
      <DatabaseZap className="mt-0.5 size-5 flex-shrink-0 text-muted-foreground" />
      <div>
        <h2 className="text-sm font-semibold text-foreground">Gigs need a database update</h2>
        <p className="mt-1 text-sm text-muted-foreground">{body}</p>
      </div>
    </section>
  );
}
