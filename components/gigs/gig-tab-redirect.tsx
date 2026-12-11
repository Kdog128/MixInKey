"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { CYCLE_STAGES, gigStageHref, type CycleStage } from "@/lib/cycle";
import { fetchGigs } from "@/lib/gigs/client";
import { currentGig, localIsoDate } from "@/lib/gigs/model";

/**
 * The old stage pages (`/dig`, `/prep`, a bare `/perform`): open that stage's
 * tab on the current gig (the next one to play, else the last one played),
 * or the gig list when there's no gig or it can't be read.
 */
export function GigTabRedirect({ stage }: { stage: CycleStage["id"] }) {
  const router = useRouter();

  useEffect(() => {
    let live = true;
    const tab = CYCLE_STAGES.find((s) => s.id === stage)!;
    fetchGigs()
      .then((gigs) => currentGig(gigs, localIsoDate()), () => null)
      .then((gig) => live && router.replace((gig && gigStageHref(gig.id, tab)) ?? "/gigs"));
    return () => {
      live = false;
    };
  }, [router, stage]);

  return (
    <main className="flex min-h-screen items-center justify-center">
      <Loader2 className="size-6 animate-spin text-muted-foreground" aria-label="Opening your gig" />
    </main>
  );
}
