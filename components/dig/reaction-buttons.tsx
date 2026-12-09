"use client";

import { Tooltip } from "@base-ui/react/tooltip";
import type { Reaction } from "@/lib/dig/model";
import { REACTIONS, type ReactionSpec } from "@/lib/dig/view";
import { cn } from "@/lib/utils";

const ACTIVE: Partial<Record<Reaction, string>> = {
  fire: "border-fuchsia-400/60 bg-fuchsia-500/25 shadow-[0_0_14px_rgba(217,70,239,0.35)]",
  keep: "border-emerald-400/60 bg-emerald-500/20",
  ice: "border-sky-300/60 bg-sky-400/20 shadow-[0_0_14px_rgba(125,211,252,0.3)]",
};

/**
 * 🔥 👍 👎 🧊 for a pool track (Krate §6). 44 px targets for one-thumb use;
 * the label + hint is the accessible name and a tooltip on hover/focus (on
 * touch the toast that follows says what happened). Tapping the active 🔥/👍
 * takes it back; 👎/🧊 are disabled on a locked track.
 *
 * `reactions` + `hints` narrow it for other lists: the Set Planner shows 🔥
 * and 🧊 as toggles (nothing leaves the set there), with its own hints.
 */
export function ReactionButtons({
  track,
  busy,
  onReact,
  reactions,
  hints,
  className,
}: {
  track: { title: string; reaction: Reaction | null; locked?: boolean };
  busy: boolean;
  onReact: (reaction: Reaction | null) => void;
  /** Only these, as toggles (default: Krate's four, 👎/🧊 one-shot). */
  reactions?: readonly Reaction[];
  hints?: Partial<Record<Reaction, string>>;
  className?: string;
}) {
  const specs: readonly ReactionSpec[] = reactions
    ? REACTIONS.filter((spec) => reactions.includes(spec.reaction)).map((spec) => ({ ...spec, removes: false, hint: hints?.[spec.reaction] ?? spec.hint }))
    : REACTIONS;
  return (
    <div role="group" aria-label={`React to ${track.title}`} className={cn("flex items-center gap-1", className)}>
      {specs.map(({ reaction, emoji, label, hint, removes }) => {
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
