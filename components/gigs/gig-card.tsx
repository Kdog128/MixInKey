import Link from "next/link";
import { CalendarDays, Layers, ListMusic } from "lucide-react";
import { CycleIndicator } from "@/components/cycle-indicator";
import { gigHref } from "@/lib/cycle";
import { formatGigDate, formatGigTimes, type Gig } from "@/lib/gigs/model";
import { COHESIVE_INNER_CARD_CLASS, artworkBackdrop, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const trackCount = (n: number) => `${n} ${n === 1 ? "track" : "tracks"}`;

/** Krate's card status: researching (pulsing), "{n} in pool", or not dug; nothing before the Dig migration. */
function PoolLine({ dig }: { dig: Gig["dig"] }) {
  if (!dig) return null;
  return (
    <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
      <Layers className="size-3.5 flex-shrink-0" />
      {dig.researching ? (
        <span className="flex items-center gap-1.5 font-medium text-[#c084fc]">
          <span className="size-1.5 animate-pulse rounded-full bg-[#c084fc] motion-reduce:animate-none" aria-hidden="true" />
          Researching · {dig.pool_count}/50 in pool
        </span>
      ) : dig.pool_count > 0 ? (
        <span>
          <span className="text-foreground/90">{dig.pool_count}</span> in pool
        </span>
      ) : (
        "Not dug yet"
      )}
    </p>
  );
}

/** One gig in the list: name, when, its pool, its set, and where it is in the cycle, over its pool's first cover (blurred). */
export function GigCard({ gig }: { gig: Gig }) {
  const when = [formatGigDate(gig.gig_date), formatGigTimes(gig)].filter(Boolean).join(" · ");
  const set = gig.sets[0];
  const backdrop = artworkBackdrop(gig.dig?.cover, { opacity: 0.42, blur: 18 });

  return (
    <Link
      href={gigHref(gig)}
      className={cn(
        COHESIVE_INNER_CARD_CLASS,
        "group flex flex-col gap-2 px-4 py-3.5 transition-colors sm:flex-row sm:items-center sm:gap-4",
        "hover:border-[#a855f7]/40 focus-visible:border-[#a855f7]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/30",
        backdrop.className
      )}
      style={{ ...cohesiveSurfaceStyle(), ...backdrop.style }}
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-foreground group-hover:text-[#c084fc]">{gig.name}</p>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <CalendarDays className="size-3.5 flex-shrink-0" />
          <span className="truncate">{when || "No date yet"}</span>
        </p>
        <PoolLine dig={gig.dig} />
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
