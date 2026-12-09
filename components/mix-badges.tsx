"use client";

import { Tooltip } from "@base-ui/react/tooltip";
import { getKeyCompatStyle, type KeyCompatibility } from "@/lib/camelot";
import { MIX_BADGES, mixBadge, type MixBadge, type MixBadgeTone, type MixBadgeTrack } from "@/lib/mix-badges";
import { cn } from "@/lib/utils";

/** Coloured by how hard the blend is (Krate's badges rendered uncoloured: §13 quirk 1). */
const TONE: Record<MixBadgeTone, string> = {
  good: "border-emerald-400/35 bg-emerald-500/10 text-emerald-300",
  ok: "border-sky-400/35 bg-sky-500/10 text-sky-300",
  caution: "border-amber-400/35 bg-amber-500/10 text-amber-300",
  hard: "border-red-400/35 bg-red-500/10 text-red-300",
};

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : "±"}${Math.abs(Math.round(n))}`;

function keyLabel(track: MixBadgeTrack): string | null {
  const key = track.camelot ?? track.camelot_label ?? null;
  return typeof key === "object" && key ? key.label : key;
}

function BadgeTooltip({ badge, children }: { badge: MixBadge; children: React.ReactElement }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger delay={150} render={children} />
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={6} className="z-[250]">
          <Tooltip.Popup className="max-w-[16rem] rounded-md border border-border bg-popover px-2.5 py-1.5 text-center text-[11px] leading-snug text-popover-foreground shadow-lg">
            {badge.tooltip}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

/**
 * The multi-factor mix badge (`lib/mix-badges.ts`) for mixing `from` into
 * `to`; nothing when either lacks a BPM or key. `inline` (the Dig pool,
 * between rows) spells out keys and tempo; `compact` (track lists) shows the
 * label, with the rest on hover; `large` (Perform mode's up next, read from
 * a metre away) spells it all out at booth size, with the badge's one-line
 * advice under it.
 */
export function TransitionBadge({
  from,
  to,
  variant = "inline",
  className,
}: {
  from: MixBadgeTrack;
  to: MixBadgeTrack;
  variant?: "inline" | "compact" | "large";
  className?: string;
}) {
  const badge = mixBadge(from, to);
  if (!badge) return null;

  if (variant === "large") {
    return (
      <div className={cn("flex flex-col items-start gap-1.5", className)}>
        <span
          data-mix-badge={badge.kind}
          className={cn("inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-base font-semibold md:text-lg", TONE[badge.tone])}
        >
          {badge.label}
          <span aria-hidden="true" className="opacity-50">·</span>
          <span className="font-mono text-sm text-foreground/85 md:text-base">
            {keyLabel(from)} → {keyLabel(to)}, {signed(badge.bpmDelta)} BPM
          </span>
        </span>
        <span className="text-sm text-foreground/70">{MIX_BADGES[badge.kind].description}</span>
      </div>
    );
  }

  if (variant === "compact") {
    return (
      <BadgeTooltip badge={badge}>
        <span
          data-mix-badge={badge.kind}
          className={cn(
            "inline-flex max-w-[7.5rem] cursor-default items-center justify-center truncate rounded-full border px-2.5 py-1 text-[11px] font-semibold",
            TONE[badge.tone],
            className
          )}
        >
          {badge.label}
        </span>
      </BadgeTooltip>
    );
  }

  return (
    <div className={cn("flex justify-center", className)}>
      <span
        title={badge.tooltip}
        data-mix-badge={badge.kind}
        className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide", TONE[badge.tone])}
      >
        <span className="text-foreground/80">
          {keyLabel(from)} → {keyLabel(to)}
        </span>
        <span aria-hidden="true">·</span>
        {signed(badge.bpmDelta)} BPM
        <span aria-hidden="true">·</span>
        {badge.label}
      </span>
    </div>
  );
}

/** A Camelot key chip, tinted by how it sits with the next track's key (`keyCompatBetween`) when given. */
export function CamelotBadge({ label, compat }: { label: string; compat?: KeyCompatibility | null }) {
  const style = compat ? getKeyCompatStyle(compat.type) : null;

  return (
    <span
      className={cn(
        "inline-flex items-center justify-center min-w-[2.25rem] px-1.5 py-0.5 rounded-full border text-[11px] font-bold font-mono",
        !style && "border-border bg-white/5 text-foreground"
      )}
      // The tint sits on an opaque dark base, so artwork behind the row can't wash out the key's colour.
      style={style ? { color: style.color, background: `linear-gradient(${style.bg}, ${style.bg}), rgb(9 9 11 / 0.92)`, borderColor: style.border } : undefined}
      title={compat?.description}
    >
      {label}
    </span>
  );
}
