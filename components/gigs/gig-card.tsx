import Link from "next/link";
import { CalendarDays, ListMusic } from "lucide-react";
import { CycleIndicator } from "@/components/cycle-indicator";
import { formatGigDate, formatGigTimes, type Gig } from "@/lib/gigs/model";
import { COHESIVE_INNER_CARD_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const trackCount = (n: number) => `${n} ${n === 1 ? "track" : "tracks"}`;

/** One gig in the list: name, when, its set, and where it is in the cycle. */
export function GigCard({ gig }: { gig: Gig }) {
  const when = [formatGigDate(gig.gig_date), formatGigTimes(gig)].filter(Boolean).join(" · ");
  const set = gig.sets[0];

  return (
    <Link
      href={`/gigs/${gig.id}`}
      className={cn(
        COHESIVE_INNER_CARD_CLASS,
        "group flex flex-col gap-2 px-4 py-3.5 transition-colors sm:flex-row sm:items-center sm:gap-4",
        "hover:border-[#a855f7]/40 focus-visible:border-[#a855f7]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/30"
      )}
      style={cohesiveSurfaceStyle()}
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-foreground group-hover:text-[#c084fc]">{gig.name}</p>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <CalendarDays className="size-3.5 flex-shrink-0" />
          <span className="truncate">{when || "No date yet"}</span>
        </p>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <ListMusic className="size-3.5 flex-shrink-0" />
          <span className="truncate">
            {set ? (
              <>
                <span className="text-foreground/90">{set.name}</span> · {trackCount(set.track_count)}
                {gig.sets.length > 1 && ` · +${gig.sets.length - 1} more`}
              </>
            ) : (
              "No set linked yet"
            )}
          </span>
        </p>
      </div>
      <CycleIndicator status={gig.status} variant="compact" className="flex-shrink-0" />
    </Link>
  );
}
