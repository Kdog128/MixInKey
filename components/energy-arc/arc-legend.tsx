"use client";

import { Popover } from "@base-ui/react/popover";
import { CircleHelp } from "lucide-react";
import {
  COOL_TO_WARM,
  PHASE_COLORS,
  PHASE_LABELS,
  TONE_COLORS,
  TONE_LABELS,
  type ArcLineMode,
  type ArcPhase,
} from "@/lib/arc-colors";
import { MIX_BADGES, type MixBadgeTone } from "@/lib/mix-badges";
import { COHESIVE_SURFACE_CLASS, EYEBROW_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const TONES = Object.keys(TONE_COLORS) as MixBadgeTone[];
const PHASES = Object.keys(PHASE_COLORS) as ArcPhase[];
const badgesFor = (tone: MixBadgeTone) =>
  Object.values(MIX_BADGES)
    .filter((b) => b.tone === tone)
    .map((b) => b.label)
    .join(" · ");

const gradient = `linear-gradient(90deg, ${COOL_TO_WARM.join(", ")})`;

/** Swatch for a line mode: the cool → warm bar or the three phase dots. */
export function LineSwatch({ mode, className }: { mode: ArcLineMode; className?: string }) {
  if (mode === "energy") return <span aria-hidden="true" className={cn("inline-block h-1.5 w-5 rounded-full", className)} style={{ background: gradient }} />;
  return (
    <span aria-hidden="true" className={cn("inline-flex items-center gap-0.5", className)}>
      {PHASES.map((p) => (
        <span key={p} className="size-1.5 rounded-full" style={{ background: PHASE_COLORS[p] }} />
      ))}
    </span>
  );
}

/** The one-line key under the arc: what the line and the rings mean right now. */
export function ArcKey({ mode }: { mode: ArcLineMode }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-muted-foreground">
      {mode === "energy" ? (
        <span className="inline-flex items-center gap-1.5">
          <span>Slower</span>
          <span aria-hidden="true" className="inline-block h-1.5 w-14 rounded-full" style={{ background: gradient }} />
          <span>Faster</span>
        </span>
      ) : (
        <span className="inline-flex items-center gap-2.5">
          {PHASES.map((p) => (
            <span key={p} className="inline-flex items-center gap-1">
              <span aria-hidden="true" className="h-1.5 w-3 rounded-full" style={{ background: PHASE_COLORS[p] }} />
              {PHASE_LABELS[p]}
            </span>
          ))}
        </span>
      )}
      <span className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span>Ring: next mix</span>
        {TONES.map((tone) => (
          <span key={tone} className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="size-2.5 rounded-[3px] border-2" style={{ borderColor: TONE_COLORS[tone] }} />
            {TONE_LABELS[tone].split(":")[0]}
          </span>
        ))}
      </span>
    </div>
  );
}

/** The (?) popover: rings, line colours and the drag handle, in full. */
export function ArcLegend({ mode }: { mode: ArcLineMode }) {
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label="Energy Arc colour guide"
        className={cn(
          "flex size-7 items-center justify-center rounded-lg border border-border/60 text-muted-foreground transition-colors",
          "hover:border-[#a855f7]/30 hover:text-[#c084fc] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
          "data-[popup-open]:border-[#a855f7]/40 data-[popup-open]:bg-[#a855f7]/15 data-[popup-open]:text-[#c084fc]",
          COHESIVE_SURFACE_CLASS
        )}
        style={cohesiveSurfaceStyle()}
      >
        <CircleHelp className="size-4" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="end" collisionPadding={12} className="z-[250]">
          <Popover.Popup className="w-[min(20rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-border bg-popover shadow-2xl outline-none">
            <div className={cn("border-b border-border/50 px-3.5 py-2.5", COHESIVE_SURFACE_CLASS)} style={cohesiveSurfaceStyle()}>
              <Popover.Title className={EYEBROW_CLASS}>Reading the arc</Popover.Title>
              <Popover.Description className="mt-0.5 text-[11px] leading-snug text-muted-foreground/80">
                Height is BPM. Each cover is a track; drag it up or down (or focus it and press ↑ ↓) to change its BPM. A white tick marks the original BPM.
              </Popover.Description>
            </div>
            <div className="max-h-[min(24rem,70vh)] overflow-y-auto p-3.5">
              <p className={EYEBROW_CLASS}>Ring — the mix into the next track</p>
              <ul className="mt-2 flex flex-col gap-2">
                {TONES.map((tone) => (
                  <li key={tone} className="flex items-start gap-2.5">
                    <span aria-hidden="true" className="mt-0.5 size-3.5 flex-shrink-0 rounded-[4px] border-2" style={{ borderColor: TONE_COLORS[tone], boxShadow: `0 0 8px ${TONE_COLORS[tone]}66` }} />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold leading-tight text-foreground">{TONE_LABELS[tone]}</p>
                      <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{badgesFor(tone)}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <p className={cn(EYEBROW_CLASS, "mt-4")}>Line — {mode === "energy" ? "cool → warm" : "build · peak · comedown"}</p>
              {mode === "energy" ? (
                <p className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
                  <span aria-hidden="true" className="h-2 w-16 rounded-full" style={{ background: gradient }} />
                  The slowest track is blue, the fastest orange.
                </p>
              ) : (
                <ul className="mt-2 flex flex-col gap-1 text-[11px] text-muted-foreground">
                  <li className="flex items-center gap-2"><span aria-hidden="true" className="h-2 w-4 rounded-full" style={{ background: PHASE_COLORS.building }} />Building — before the set reaches its top tempo</li>
                  <li className="flex items-center gap-2"><span aria-hidden="true" className="h-2 w-4 rounded-full" style={{ background: PHASE_COLORS.peak }} />Peak — from the first to the last track near the top tempo</li>
                  <li className="flex items-center gap-2"><span aria-hidden="true" className="h-2 w-4 rounded-full" style={{ background: PHASE_COLORS.comedown }} />Comedown — after the peak</li>
                </ul>
              )}
              <p className="mt-3 text-[11px] text-muted-foreground/80">Switch the line with the Line menu; Perform mode uses the same colours.</p>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
