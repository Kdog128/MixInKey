"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, MapPin } from "lucide-react";
import { WaysIn } from "@/components/dig/ways-in";
import { GigFeedCard } from "@/components/gig-feed/gig-feed-card";
import { GigCard } from "@/components/gigs/gig-card";
import { GigsUnavailable } from "@/components/gigs/gigs-unavailable";
import { GradientFlowIcon } from "@/components/gradient-flow-icon";
import { PageHeader } from "@/components/page-header";
import { fetchGigs, GigsApiError, isGigsUnavailable } from "@/lib/gigs/client";
import { localIsoDate, splitGigsByDate, type Gig } from "@/lib/gigs/model";
import { EYEBROW_CLASS, PAGE_CONTENT_CLASS, PAGE_SECTION_CARD_CLASS, cohesiveCardStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const LIST_POLL_MS = 3000;

export default function GigsPage() {
  const [gigs, setGigs] = useState<Gig[] | null>(null);
  const [unavailable, setUnavailable] = useState<GigsApiError | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Gigs | MixInKey";
    fetchGigs()
      .then(setGigs)
      .catch((err: unknown) => {
        if (isGigsUnavailable(err)) setUnavailable(err);
        else setLoadError(err instanceof Error ? err.message : "Couldn't load your gigs");
        setGigs([]);
      });
  }, []);

  // Krate polled the list every 3 s while any gig was researching, so pool sizes count up live.
  const researching = gigs?.some((gig) => gig.dig?.researching) ?? false;
  useEffect(() => {
    if (!researching) return;
    const timer = window.setInterval(() => void fetchGigs().then(setGigs, () => undefined), LIST_POLL_MS);
    return () => window.clearInterval(timer);
  }, [researching]);

  const { upcoming, past } = splitGigsByDate(gigs ?? [], localIsoDate());

  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "gap-4")}>
        <PageHeader
          icon="shovel"
          title="Gigs"
          description="Every set starts with a gig. Brief the night, dig its pool of 50, and link the set you'll play."
        />
        <Link href="/gigs/venues" className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-[#c084fc]">
          <MapPin className="size-3.5" />
          Venues
        </Link>

        {unavailable ? (
          <GigsUnavailable error={unavailable} />
        ) : (
          <>
            <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3")} style={cohesiveCardStyle()} aria-labelledby="new-gig-title">
              <div className="flex items-baseline justify-between gap-3">
                <h2 id="new-gig-title" className="text-sm font-semibold tracking-wide text-foreground">
                  Dig a new gig
                </h2>
                <Link href="/taste" className="text-xs font-medium text-muted-foreground transition-colors hover:text-[#c084fc]">
                  Your taste profile →
                </Link>
              </div>
              <WaysIn />
            </section>

            <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-5")} style={cohesiveCardStyle()}>
              {gigs == null ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Loading gigs" />
                </div>
              ) : loadError ? (
                <p className="py-6 text-center text-sm text-red-400">{loadError}</p>
              ) : gigs.length === 0 ? (
                <div className="flex flex-col items-center gap-3 py-10 text-center">
                  <GradientFlowIcon name="shovel" className="size-8 opacity-50" />
                  <p className="text-sm text-muted-foreground">No gigs yet. Brief your first one above, or seed it with one track.</p>
                </div>
              ) : (
                <>
                  <GigGroup title="Upcoming" gigs={upcoming} />
                  <GigGroup title="Past" gigs={past} />
                </>
              )}
            </section>

            <GigFeedCard />
          </>
        )}
      </div>
    </main>
  );
}

function GigGroup({ title, gigs }: { title: string; gigs: Gig[] }) {
  if (gigs.length === 0) return null;
  const id = `gigs-${title.toLowerCase()}`;
  return (
    <div className="flex flex-col gap-2">
      <h2 id={id} className={EYEBROW_CLASS}>
        {title}
      </h2>
      <ul aria-labelledby={id} className="flex flex-col gap-2">
        {gigs.map((gig) => (
          <li key={gig.id}>
            <GigCard gig={gig} />
          </li>
        ))}
      </ul>
    </div>
  );
}
