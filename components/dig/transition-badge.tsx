import { mixBadge, type MixBadgeTone } from "@/lib/mix-badges";
import type { DigTrack } from "@/lib/dig/model";
import { cn } from "@/lib/utils";

/** Coloured by how hard the blend is (Krate's badges rendered uncoloured: §13 quirk 1). */
const TONE: Record<MixBadgeTone, string> = {
  good: "border-emerald-400/35 bg-emerald-500/10 text-emerald-300",
  ok: "border-sky-400/35 bg-sky-500/10 text-sky-300",
  caution: "border-amber-400/35 bg-amber-500/10 text-amber-300",
  hard: "border-red-400/35 bg-red-500/10 text-red-300",
};

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : "±"}${Math.abs(Math.round(n))}`;

/** The multi-factor mix badge (`lib/mix-badges.ts`) between two consecutive pool tracks; nothing when BPM or key is missing. */
export function TransitionBadge({ from, to, className }: { from: DigTrack; to: DigTrack; className?: string }) {
  const badge = mixBadge(from, to);
  if (!badge) return null;
  return (
    <div className={cn("flex justify-center", className)}>
      <span
        title={badge.tooltip}
        className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide", TONE[badge.tone])}
      >
        <span className="text-foreground/80">
          {from.camelot} → {to.camelot}
        </span>
        <span aria-hidden="true">·</span>
        {signed(badge.bpmDelta)} BPM
        <span aria-hidden="true">·</span>
        {badge.label}
      </span>
    </div>
  );
}
