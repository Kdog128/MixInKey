"use client";

import { useState } from "react";
import { Check, ListPlus } from "lucide-react";
import { toast } from "@/components/ui/toast";
import { addTrackToSetlist, buildSetlistTrack } from "@/lib/setlist";
import { cn } from "@/lib/utils";

/** What's Next's "Add to Set" look, shared by every one-click add. */
export const ADD_TO_SET_BUTTON_CLASS =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#a855f7]/30 bg-[#a855f7]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#c084fc] transition-[colors,box-shadow,border-color] hover:border-[#a855f7]/50 hover:bg-[#a855f7]/20 hover:shadow-[0_0_16px_rgba(168,85,247,0.4)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50 disabled:cursor-not-allowed disabled:opacity-40";

/**
 * Adds any track shape `buildSetlistTrack` reads (search results, bridge
 * tracks, pool rows, recs picks: Spotify id, title/name, artist, artwork,
 * BPM, Camelot) to the Set Planner's working set. Returns false when it was
 * already there.
 */
export function addTrackToSet(track: object): boolean {
  return addTrackToSetlist(buildSetlistTrack(track)).added;
}

/**
 * One-click "Add to Set". Without `onAdd` it adds `track` to the working set
 * itself (`addTrackToSet`) and confirms with a toast — the drop-in for
 * surfaces outside the planner, e.g. bridge track cards on Compatibility.
 * The planner passes `onAdd` so its own state updates.
 */
export function AddToSetButton({
  track,
  onAdd,
  label = "Add to Set",
  className,
}: {
  track: { name?: string; title?: string } & object;
  onAdd?: () => boolean | void;
  label?: string;
  className?: string;
}) {
  const [added, setAdded] = useState(false);
  const name = track.title ?? track.name ?? "Track";
  return (
    <button
      type="button"
      disabled={added}
      aria-label={`${label}: ${name}`}
      onClick={() => {
        const ok = onAdd ? onAdd() !== false : addTrackToSet(track);
        if (!onAdd) toast(ok ? { title: "Added to your set", description: name } : { title: "Already in your set", description: name });
        if (ok) setAdded(true);
      }}
      className={cn(ADD_TO_SET_BUTTON_CLASS, className)}
    >
      {added ? <Check className="size-3.5" /> : <ListPlus className="size-3.5" />}
      {added ? "Added" : label}
    </button>
  );
}
