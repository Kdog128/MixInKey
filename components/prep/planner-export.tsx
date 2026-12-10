"use client";

import { useMemo } from "react";
import { ExportButton, toExportTracks } from "@/components/prep/export-dialog";
import { useLibraryMatch } from "@/components/prep/use-library-match";
import { updateGig } from "@/lib/gigs/client";
import type { SetlistTrack } from "@/lib/setlist";
import { normalizeTrack, type Track } from "@/lib/track";

/**
 * The Set Planner's Export: the working set in any export format, matched
 * against the last library scan (made in a gig's Prep). Exporting a set
 * that belongs to a gig ticks that gig's "Export done".
 */
export function PlannerExportButton({ rows, name, gigId }: { rows: SetlistTrack[]; name: string; gigId: string | null }) {
  const tracks = useMemo(() => rows.map((row) => normalizeTrack(row)).filter((t): t is Track => t != null), [rows]);
  const library = useLibraryMatch(null, tracks);
  const sources = [{ id: "working", label: "This set", tracks: toExportTracks(tracks, library.lookup) }];
  return (
    <ExportButton
      name={name}
      sources={sources}
      onExported={(format) => {
        if (gigId) void updateGig(gigId, { prep: { exported: { format, at: new Date().toISOString() } } }).catch(() => undefined);
      }}
    />
  );
}
