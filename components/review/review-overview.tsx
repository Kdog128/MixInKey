"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays, Lightbulb, Loader2, Skull, Star } from "lucide-react";
import { CycleIndicator } from "@/components/cycle-indicator";
import { GigsUnavailable } from "@/components/gigs/gigs-unavailable";
import { GradientFlowIcon } from "@/components/gradient-flow-icon";
import { PageHeader } from "@/components/page-header";
import { GigsApiError, isGigsUnavailable } from "@/lib/gigs/client";
import { formatGigDate } from "@/lib/gigs/model";
import { formatDuration } from "@/lib/perform/timing";
import { fetchReviewOverview, type ReviewedGig, type ReviewOverview as Overview } from "@/lib/review/client";
import type { Insight } from "@/lib/review/patterns";
import { COHESIVE_INNER_CARD_CLASS, EYEBROW_CLASS, PAGE_CONTENT_CLASS, PAGE_SECTION_CARD_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** `/review`: what your sets say (insight cards from every set you've played) and every played gig, waiting for its review or reviewed. */
export function ReviewOverview() {
  const [data, setData] = useState<Overview | null>(null);
  const [unavailable, setUnavailable] = useState<GigsApiError | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchReviewOverview().then(setData, (err: unknown) => {
      if (isGigsUnavailable(err)) setUnavailable(err);
      else setError(err instanceof Error ? err.message : "Couldn't load your sets");
    });
  }, []);

  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "max-w-5xl gap-4")}>
        <PageHeader icon="star" title="Review" description="Look back on what actually happened at the decks, rate each set, and see what your sets say about how you play." />
        {unavailable ? (
          <GigsUnavailable error={unavailable} />
        ) : error ? (
          <p className="py-6 text-center text-sm text-red-400">{error}</p>
        ) : !data ? (
          <Loader2 className="mx-auto my-12 size-6 animate-spin text-muted-foreground" aria-label="Loading your sets" />
        ) : (
          <>
            <Insights insights={data.insights} sets={data.patterns.set_count} />
            <GraveyardLink />
            <PlayedGigs gigs={data.gigs} />
          </>
        )}
      </div>
    </main>
  );
}

function Insights({ insights, sets }: { insights: Insight[]; sets: number }) {
  return (
    <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-4")} style={cohesiveCardStyle()} aria-labelledby="insights-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="insights-title" className="text-sm font-semibold tracking-wide text-foreground">
          What your sets say
        </h2>
        <p className="text-xs text-muted-foreground">
          From {sets} played {sets === 1 ? "set" : "sets"} · feeds your{" "}
          <Link href="/taste" className="font-medium text-[#c084fc] hover:underline">
            taste profile
          </Link>
        </p>
      </div>
      {insights.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <GradientFlowIcon name="star" className="size-8 opacity-50" />
          <p className="max-w-md text-sm text-muted-foreground">
            {sets < 2
              ? "Play at least two sets in Perform mode and patterns start to show here — your keys, your BPM ramp, when you leave the plan, and what your best-rated sets have in common."
              : "Nothing stands out clearly enough yet. A few more sets and the patterns firm up; MixInKey won't call a pattern on too little."}
          </p>
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2" aria-label="Insights">
          {insights.map((insight) => (
            <li key={insight.id} className={cn(COHESIVE_INNER_CARD_CLASS, "flex flex-col gap-1.5 px-4 py-3.5")} style={cohesiveSurfaceStyle()} data-insight={insight.id} data-strength={insight.strength}>
              <div className="flex items-start gap-2.5">
                <Lightbulb className={cn("mt-0.5 size-4 flex-shrink-0", insight.strength === "strong" ? "text-amber-300" : "text-muted-foreground")} aria-hidden="true" />
                <p className="text-sm font-semibold leading-snug text-foreground">{insight.title}</p>
              </div>
              <p className="pl-[1.625rem] text-sm leading-relaxed text-muted-foreground">{insight.body}</p>
              <p className="flex items-center gap-1.5 pl-[1.625rem] text-[11px] text-muted-foreground/80">
                <span className={cn("rounded-full border px-1.5 py-px font-semibold uppercase tracking-wide", insight.strength === "strong" ? "border-amber-300/40 text-amber-200" : "border-border")}>
                  {insight.strength === "strong" ? "Clear" : "Early read"}
                </span>
                {insight.evidence}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function GraveyardLink() {
  return (
    <Link
      href="/review/graveyard"
      className={cn(
        PAGE_SECTION_CARD_CLASS,
        "group flex items-center gap-4 py-4 transition-colors hover:border-[#a855f7]/40 focus-visible:border-[#a855f7]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/30 md:py-4"
      )}
      style={cohesiveCardStyle()}
    >
      <Skull className="size-5 flex-shrink-0 text-muted-foreground group-hover:text-[#c084fc]" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-foreground group-hover:text-[#c084fc]">Track graveyard</span>
        <span className="block text-xs text-muted-foreground">Iced, skipped and never-played tracks, and your never-play and always-play lists. Bring a track back for the next gig.</span>
      </span>
      <ArrowRight className="size-4 flex-shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-[#c084fc]" />
    </Link>
  );
}

function PlayedGigs({ gigs }: { gigs: ReviewedGig[] }) {
  return (
    <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3")} style={cohesiveCardStyle()} aria-labelledby="played-title">
      <h2 id="played-title" className={EYEBROW_CLASS}>
        Played sets
      </h2>
      {gigs.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          No played gigs yet. End a set in{" "}
          <Link href="/perform" className="font-medium text-[#c084fc] hover:underline">
            Perform
          </Link>{" "}
          and it lands here, ready to review.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {gigs.map((item) => (
            <li key={item.gig.id}>
              <PlayedGigCard item={item} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PlayedGigCard({ item: { gig, summary } }: { item: ReviewedGig }) {
  const facts = summary
    ? [
        `${summary.played} ${summary.played === 1 ? "track" : "tracks"}`,
        formatDuration(summary.played_ms),
        summary.off_plan ? `${summary.off_plan} off-plan` : null,
        summary.requests ? `${summary.requests} ${summary.requests === 1 ? "request" : "requests"}` : null,
        summary.taps ? `${summary.taps} crowd taps` : null,
      ].filter(Boolean)
    : ["No set logged"];
  const waiting = gig.status === "played";
  return (
    <Link
      href={`/gigs/${gig.id}/review`}
      className={cn(
        COHESIVE_INNER_CARD_CLASS,
        "group flex flex-col gap-2 px-4 py-3.5 transition-colors md:flex-row md:items-center md:gap-5",
        "hover:border-[#a855f7]/40 focus-visible:border-[#a855f7]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/30"
      )}
      style={cohesiveSurfaceStyle()}
      data-testid="played-gig"
    >
      <div className="min-w-0 md:w-64 md:flex-shrink-0">
        <p className="truncate text-sm font-semibold text-foreground group-hover:text-[#c084fc]">{gig.name}</p>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <CalendarDays className="size-3.5 flex-shrink-0" />
          {formatGigDate(gig.gig_date) ?? "No date"}
        </p>
        <CycleIndicator status={gig.status} variant="compact" className="mt-2" />
      </div>
      <p className="min-w-0 flex-1 text-xs text-muted-foreground">{facts.join(" · ")}</p>
      <span className="flex flex-shrink-0 items-center gap-3">
        {gig.review.rating ? (
          <span className="inline-flex items-center gap-0.5" aria-label={`Rated ${gig.review.rating} of 5`}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Star key={n} className={cn("size-3.5", n <= gig.review.rating! ? "fill-amber-300 text-amber-300" : "text-muted-foreground/40")} aria-hidden="true" />
            ))}
          </span>
        ) : null}
        <span className={cn("inline-flex items-center gap-1 text-xs font-medium", waiting ? "text-[#c084fc]" : "text-muted-foreground group-hover:text-[#c084fc]")}>
          {waiting ? "Review it" : "Open"}
          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
        </span>
      </span>
    </Link>
  );
}
