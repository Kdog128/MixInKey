"use client";

/**
 * `useStillAnalyzing(active)`: true once `active` has stayed true for
 * `STILL_ANALYZING_AFTER_MS` (`lib/analysis-timing.ts`), so a waiting UI can
 * switch from "Analyzing…" to "Still analyzing…" instead of looking stuck;
 * false again as soon as `active` ends. Used by Compatibility's loading card
 * and the Set Planner's Add Track.
 */
import { useEffect, useState } from "react";
import { STILL_ANALYZING_AFTER_MS } from "@/lib/analysis-timing";

export function useStillAnalyzing(active: boolean, afterMs = STILL_ANALYZING_AFTER_MS): boolean {
  const [still, setStill] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => setStill(true), afterMs);
    return () => {
      window.clearTimeout(timer);
      setStill(false);
    };
  }, [active, afterMs]);
  return active && still;
}
