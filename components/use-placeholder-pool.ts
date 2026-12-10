"use client";

import { useEffect, useState } from "react";
import { EXAMPLE_TRACK_POOL, type ExampleTrackPlaceholder } from "@/lib/example-track-placeholders";

let loaded: Promise<ExampleTrackPlaceholder[]> | null = null;

/**
 * The hybrid placeholder pool (`lib/placeholder-pool.ts`, served by
 * `GET /api/placeholders`): recent cached tracks mixed with the seed pool.
 * The seed pool until it loads, and if it can't; fetched once per page load.
 */
export function usePlaceholderPool(): readonly ExampleTrackPlaceholder[] {
  const [pool, setPool] = useState<readonly ExampleTrackPlaceholder[]>(EXAMPLE_TRACK_POOL);
  useEffect(() => {
    let live = true;
    loaded ??= fetch("/api/placeholders")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { tracks?: ExampleTrackPlaceholder[] } | null) => (data?.tracks?.length ? data.tracks : [...EXAMPLE_TRACK_POOL]))
      .catch(() => [...EXAMPLE_TRACK_POOL]);
    void loaded.then((tracks) => live && setPool(tracks));
    return () => {
      live = false;
    };
  }, []);
  return pool;
}
