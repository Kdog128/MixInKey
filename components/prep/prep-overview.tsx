"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays, Check, Circle, Loader2 } from "lucide-react";
import { CycleIndicator } from "@/components/cycle-indicator";
import { GigsUnavailable } from "@/components/gigs/gigs-unavailable";
import { GradientFlowIcon } from "@/components/gradient-flow-icon";
import { PageHeader } from "@/components/page-header";
import { useGigPrep } from "@/components/prep/use-gig-prep";
import { fetchGigDig } from "@/lib/dig/client";
import type { PoolTrack } from "@/lib/dig/model";
import { fetchGigs, GigsApiError, isGigsUnavailable } from "@/lib/gigs/client";
import { formatGigDate, formatGigTimes, localIsoDate, splitGigsByDate, type Gig } from "@/lib/gigs/model";
import { COHESIVE_INNER_CARD_CLASS, EYEBROW_CLASS, PAGE_CONTENT_CLASS, PAGE_SECTION_CARD_CLASS, artworkBackdrop, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Gigs still to play that Prep applies to, soonest first; played and reviewed gigs are past Prep. */
const TO_PREP = new Set<Gig["status"]>(["digging", "planned", "prepped"]);

/** `/prep`: every upcoming gig with its Prep checklist at a glance, each opening the gig's Prep section. */
export function PrepOverview() {
  const [gigs, setGigs] = useState<Gig[] | null>(null);
  const [unavailable, setUnavailable] = useState<GigsApiError | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchGigs().then(setGigs, (err: unknown) => {
      if (isGigsUnavailable(err)) setUnavailable(err);
      else setError(err instanceof Error ? err.message : "Couldn't load your gigs");
      setGigs([]);
    });
  }, []);

  const upcoming = splitGigsByDate(gigs ?? [], localIsoDate()).upcoming.filter((gig) => TO_PREP.has(gig.status));

  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "gap-4")}>
        <PageHeader
          icon="package-check"
          title="Prep"
          description="Get each set ready for the decks: own every track, fill in BPM and key, settle the hard transitions, and export for Rekordbox."
        />
        {unavailable ? (
          <GigsUnavailable error={unavailable} />
        ) : (
          <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3")} style={cohesiveCardStyle()} aria-labelledby="prep-gigs-title">
            <h2 id="prep-gigs-title" className={EYEBROW_CLASS}>
              Upcoming gigs
            </h2>
            {gigs == null ? (
              <Loader2 className="mx-auto my-8 size-5 animate-spin text-muted-foreground" aria-label="Loading gigs" />
            ) : error ? (
              <p className="py-6 text-center text-sm text-red-400">{error}</p>
            ) : upcoming.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-10 text-center">
                <GradientFlowIcon name="package-check" className="size-8 opacity-50" />
                <p className="max-w-sm text-sm text-muted-foreground">
                  No upcoming gigs to prep. Brief one in{" "}
                  <Link href="/gigs" className="font-medium text-[#c084fc] hover:underline">
                    Dig
                  </Link>
                  , shape its set in Plan, then come back here.
                </p>
              </div>
            ) : (
              <ul className="flex flex-col gap-2">
                {upcoming.map((gig) => (
                  <li key={gig.id}>
                    <PrepGigCard gig={gig} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

function PrepGigCard({ gig: listed }: { gig: Gig }) {
  const [detail, setDetail] = useState<{ gig: Gig; pool: PoolTrack[] } | null>(null);

  useEffect(() => {
    let live = true;
    fetchGigDig(listed.id).then(
      (res) => live && setDetail({ gig: res.gig, pool: res.dig?.pool ?? [] }),
      () => live && setDetail({ gig: listed, pool: [] })
    );
    return () => {
      live = false;
    };
  }, [listed]);

  const gig = detail?.gig ?? listed;
  const when = [formatGigDate(gig.gig_date), formatGigTimes(gig)].filter(Boolean).join(" · ");
  const backdrop = artworkBackdrop(gig.dig?.cover ?? listed.dig?.cover, { opacity: 0.32, blur: 18 });

  return (
    <Link
      href={`/gigs/${gig.id}#prep`}
      className={cn(
        COHESIVE_INNER_CARD_CLASS,
        "group flex flex-col gap-3 px-4 py-3.5 transition-colors md:flex-row md:items-center md:gap-5",
        "hover:border-[#a855f7]/40 focus-visible:border-[#a855f7]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/30",
        backdrop.className
      )}
      style={{ ...cohesiveSurfaceStyle(), ...backdrop.style }}
    >
      <div className="min-w-0 md:w-64 md:flex-shrink-0">
        <p className="truncate text-sm font-semibold text-foreground group-hover:text-[#c084fc]">{gig.name}</p>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <CalendarDays className="size-3.5 flex-shrink-0" />
          <span className="truncate">{when || "No date yet"}</span>
        </p>
        <CycleIndicator status={gig.status} variant="compact" className="mt-2" />
      </div>
      <div className="min-w-0 flex-1">{detail ? <ChecklistSummary gig={gig} pool={detail.pool} /> : <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Checking" />}</div>
      <span className="inline-flex flex-shrink-0 items-center gap-1 text-xs font-medium text-[#c084fc]">
        Open Prep
        <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}

function ChecklistSummary({ gig, pool }: { gig: Gig; pool: PoolTrack[] }) {
  const { checklist, loading, subject } = useGigPrep(gig, pool);
  if (loading) return <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Checking" />;
  const done = checklist.items.filter((item) => item.done).length;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs text-muted-foreground">
        <span className={cn("font-semibold", checklist.complete ? "text-emerald-300" : "text-foreground")}>
          {done} of {checklist.items.length} ready
        </span>
        {" · "}
        {subject.kind === "set" ? `the set, ${subject.tracks.length} tracks` : subject.tracks.length > 0 ? `the pool, ${subject.tracks.length} tracks` : "nothing to check yet"}
      </p>
      <ul className="grid gap-x-4 gap-y-1 sm:grid-cols-2" aria-label={`${gig.name} Prep checklist`}>
        {checklist.items.map((item) => (
          <li key={item.id} className="flex min-w-0 items-center gap-1.5 text-xs">
            {item.done ? <Check className="size-3.5 flex-shrink-0 text-emerald-300" strokeWidth={3} /> : <Circle className="size-3.5 flex-shrink-0 text-muted-foreground/50" />}
            <span className={cn("truncate", item.done ? "text-foreground/80" : "text-muted-foreground")} title={item.detail}>
              {item.label}
              <span className="sr-only">{item.done ? ", done" : `, to do: ${item.detail}`}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
