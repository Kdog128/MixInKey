"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/toast";
import { DigApiError, startResearch } from "@/lib/dig/client";
import { createGig } from "@/lib/gigs/client";
import type { CreateGigInput } from "@/lib/gigs/model";

/**
 * Both ways into Dig end here: create the gig, start its research, open the
 * gig page (where the pool streams in). The gig is saved even when research
 * can't start (paused, or a cache miss while paused); the page then shows why.
 */
export function useStartDig() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start(input: CreateGigInput) {
    setPending(true);
    setError(null);
    let gigId: string;
    try {
      gigId = (await createGig(input)).id;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create the gig");
      setPending(false);
      return;
    }
    try {
      await startResearch(gigId);
    } catch (err) {
      const paused = err instanceof DigApiError && err.paused;
      toast({
        title: paused ? "Gig saved. Research is paused" : "Gig saved, but research didn't start",
        description: err instanceof Error ? err.message : undefined,
        variant: paused ? "default" : "destructive",
      });
    }
    router.push(`/gigs/${gigId}`);
  }

  return { start, pending, error };
}
