"use client";

import { Tooltip } from "@base-ui/react/tooltip";
import type { PoolTrack, Reaction } from "@/lib/dig/model";
import { REACTIONS } from "@/lib/dig/view";
import { cn } from "@/lib/utils";

const ACTIVE: Partial<Record<Reaction, string>> = {
  fire: "border-fuchsia-400/60 bg-fuchsia-500/25 shadow-[0_0_14px_rgba(217,70,239,0.35)]",
  keep: "border-emerald-400/60 bg-emerald-500/20",
};

/**
 * 🔥 👍 👎 🧊 for a pool track (Krate §6). 44 px targets for one-thumb use;
 * the label + hint is the accessible name and a tooltip on hover/focus (on
 * touch the toast that follows says what happened). Tapping the active 🔥/👍
 * takes it back; 👎/🧊 are disabled on a locked track.
 */
export function ReactionButtons({
  track,
  busy,
  onReact,
  className,
}: {
  track: PoolTrack;
  busy: boolean;
  onReact: (reaction: Reaction | null) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={`React to ${track.title}`} className={cn("flex items-center gap-1", className)}>
      {REACTIONS.map(({ reaction, emoji, label, hint, removes }) => {
        const active = track.reaction === reaction;
        const disabled = busy || (removes && track.locked);
        return (
          <Tooltip.Root key={reaction}>
            <Tooltip.Trigger
              delay={300}
              render={
                <button
                  type="button"
                  aria-label={`${label}: ${hint}`}
                  aria-pressed={removes ? undefined : active}
                  disabled={disabled}
                  onClick={() => onReact(active ? null : reaction)}
                />
              }
              className={cn(
                "flex size-11 items-center justify-center rounded-xl border text-lg leading-none transition-[colors,box-shadow,opacity] sm:size-9 sm:text-base",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50 disabled:cursor-not-allowed disabled:opacity-30",
                active ? ACTIVE[reaction] : "border-transparent hover:border-border hover:bg-white/10"
              )}
            >
              <span aria-hidden="true">{emoji}</span>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Positioner sideOffset={6} className="z-[250]">
                <Tooltip.Popup className="rounded-md border border-border bg-popover px-2.5 py-1.5 text-[11px] text-popover-foreground shadow-lg">
                  <span className="font-semibold">{label}</span> · {hint}
                </Tooltip.Popup>
              </Tooltip.Positioner>
            </Tooltip.Portal>
          </Tooltip.Root>
        );
      })}
    </div>
  );
}
