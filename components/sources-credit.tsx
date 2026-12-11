/**
 * One quiet line naming the providers MixInKey reads and what each supplies.
 * Used at the bottom of the Compatibility search card, the Set Planner,
 * Favorites, Recommendations and History, and as the body of the
 * Compatibility results' Data sources section.
 * Key exports: `SourcesCredit`, `DATA_SOURCES`.
 */
import { Fragment } from "react";
import { cn } from "@/lib/utils";

/** What each provider supplies, in display order. */
export const DATA_SOURCES = [
  { role: "Tracks", names: ["Spotify"] },
  { role: "BPM and key", names: ["ReccoBeats", "SoundNet", "GetSongBPM"] },
  { role: "Previews", names: ["Deezer"] },
  { role: "Genres", names: ["Last.fm"] },
] as const;

export function SourcesCredit({ className }: { className?: string }) {
  return (
    <p className={cn("text-center text-xs text-muted-foreground", className)}>
      {DATA_SOURCES.map(({ role, names }, i) => (
        <Fragment key={role}>
          {i > 0 && " · "}
          <span className="whitespace-nowrap">
            {role}: <span className="text-foreground/80">{names.join(", ")}</span>
          </span>
        </Fragment>
      ))}
    </p>
  );
}
