"use client";

import type { ReactNode } from "react";
import { Eye, EyeOff, MonitorUp } from "lucide-react";
import { EYEBROW_CLASS, SECONDARY_BUTTON_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export function crowdScreensText(screens: number): string {
  if (screens === 0) return "No crowd screen open";
  return screens === 1 ? "Crowd screen connected" : `${screens} crowd screens connected`;
}

/** A green dot and the connected count, or a grey one. */
export function CrowdStatus({ screens, className }: { screens: number; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)} data-testid="crowd-link-status" data-screens={screens}>
      <span aria-hidden="true" className={cn("size-1.5 rounded-full", screens > 0 ? "bg-emerald-400 shadow-[0_0_6px_#34d399]" : "bg-muted-foreground/60")} />
      {crowdScreensText(screens)}
    </span>
  );
}

/**
 * The crowd screen's controls at the top of Perform mode's Visuals tab: the
 * pairing status, "Open crowd screen" (a second window for the projector),
 * whether the crowd sees now playing, and `remote` (the link for another
 * device).
 */
export function CrowdControls({
  screens,
  onOpen,
  showTrack,
  onShowTrack,
  remote,
}: {
  screens: number;
  onOpen: () => void;
  showTrack: boolean;
  onShowTrack: (show: boolean) => void;
  remote?: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border p-3.5" style={cohesiveSurfaceStyle()} aria-labelledby="crowd-screen-title">
      <div className="flex items-center justify-between gap-3">
        <h3 id="crowd-screen-title" className={EYEBROW_CLASS}>
          Crowd screen
        </h3>
        <CrowdStatus screens={screens} className="text-xs text-foreground/80" />
      </div>
      <button type="button" onClick={onOpen} className={cn(SECONDARY_BUTTON_CLASS, "h-10 justify-center")} style={cohesiveSurfaceStyle()}>
        <MonitorUp className="size-4" />
        {screens > 0 ? "Bring the crowd screen forward" : "Open crowd screen"}
      </button>
      <p className="-mt-1 text-xs text-muted-foreground">A second window for the projector or TV: drag it there and press F for full screen. It follows the set and the visuals chosen below.</p>
      <button
        type="button"
        role="switch"
        aria-checked={showTrack}
        onClick={() => onShowTrack(!showTrack)}
        className="flex items-start gap-3 rounded-lg px-1 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
      >
        {showTrack ? <Eye className="mt-0.5 size-4 flex-shrink-0 text-muted-foreground" /> : <EyeOff className="mt-0.5 size-4 flex-shrink-0 text-muted-foreground" />}
        <span>
          <span className="block text-sm font-medium text-foreground">{showTrack ? "Showing now playing" : "Now playing hidden"}</span>
          <span className="block text-[11px] leading-snug text-muted-foreground">
            {showTrack ? "The crowd sees the title, artist and cover. Tap to hide your IDs." : "The crowd sees the visuals and the key only. Tap to show the title, artist and cover."}
          </span>
        </span>
      </button>
      {remote}
    </section>
  );
}
