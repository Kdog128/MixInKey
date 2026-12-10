"use client";

import type { CSSProperties } from "react";
import { PHASE_LABELS } from "@/lib/arc-colors";
import type { SetClock } from "@/lib/perform/timing";
import { formatDuration } from "@/lib/perform/timing";
import type { SetTimeline } from "@/lib/perform/intel";
import { cn } from "@/lib/utils";

const HEIGHT = 44;
const PAD = 8;

/**
 * The set across the top of Perform mode: elapsed and remaining time either
 * side of the colour-language arc (the planner's colours: blue building, red
 * peak, purple comedown; `lib/arc-colors.ts`), laid out in time, with a
 * "you are here" marker; under it the progress bar in the same colours.
 * Played time is drawn full, what's to come dimmed.
 */
export function SetArc({
  timeline,
  clock,
  playing,
  count,
}: {
  timeline: SetTimeline;
  clock: SetClock;
  /** Position playing, or null before the start. */
  playing: number | null;
  count: number;
}) {
  const { tracks, totalMs, here } = timeline;
  const visible = tracks.filter((t) => t.startMs < totalMs || totalMs === 0);
  const bpms = visible.flatMap((t) => (t.bpm != null ? [t.bpm] : []));
  const [lo, hi] = bpms.length ? [Math.min(...bpms) - 2, Math.max(...bpms) + 2] : [0, 1];
  const x = (ms: number) => (totalMs > 0 ? Math.min(100, (ms / totalMs) * 100) : 0);
  const y = (bpm: number | null) => (bpm == null ? HEIGHT / 2 : PAD + (1 - (bpm - lo) / (hi - lo)) * (HEIGHT - 2 * PAD));
  const points = visible.map((t) => ({ x: x((t.startMs + Math.min(t.endMs, totalMs || t.endMs)) / 2), y: y(t.bpm), color: t.color, played: t.endMs <= timeline.nowMs }));
  const segments = visible.map((t) => ({ width: x(Math.min(t.endMs, totalMs || t.endMs)) - x(t.startMs), color: t.color }));
  const phase = playing != null ? tracks[playing]?.phase : null;
  const percent = Math.round(here * 100);

  return (
    <section aria-label="Set progress" className="grid grid-cols-2 items-end gap-x-3 gap-y-2 md:grid-cols-[auto_minmax(0,1fr)_auto] md:gap-x-6 md:pt-6">
      <Timer label="Elapsed" value={formatDuration(clock.elapsedMs)} />
      <div className="order-last col-span-2 min-w-0 pt-6 md:order-none md:col-span-1 md:pt-0">
        <div className="relative" style={{ height: HEIGHT }}>
          <svg viewBox={`0 0 100 ${HEIGHT}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden="true">
            {points.slice(1).map((point, i) => {
              const from = points[i];
              return (
                <line
                  key={i}
                  x1={from.x}
                  y1={from.y}
                  x2={point.x}
                  y2={point.y}
                  stroke={from.color}
                  strokeWidth={3}
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                  opacity={from.x < here * 100 ? 1 : 0.4}
                />
              );
            })}
          </svg>
          {points.map((point, i) => (
            <span
              key={i}
              aria-hidden="true"
              className={cn("absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full", i === playing && "size-3 ring-2 ring-white")}
              style={{ left: `${point.x}%`, top: point.y, backgroundColor: point.color, opacity: point.played || i === playing ? 1 : 0.45 }}
            />
          ))}
          <div className="absolute -top-6 bottom-0 w-px bg-white/80" style={{ left: `${here * 100}%` }} data-testid="you-are-here">
            <span
              className={cn(
                "absolute top-0 whitespace-nowrap rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-zinc-950",
                // Keep the label inside the arc at either end.
                here < 0.08 ? "left-0" : here > 0.92 ? "right-0" : "left-1/2 -translate-x-1/2"
              )}
            >
              You are here
            </span>
          </div>
        </div>
        <div className="relative mt-2 h-2 overflow-hidden rounded-full bg-white/5" role="progressbar" aria-label="Set progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          {/* The colour language dimmed for the whole set, and lit up to where we are. */}
          <PhaseBar segments={segments} className="opacity-30" />
          <PhaseBar segments={segments} style={{ clipPath: `inset(0 ${100 - here * 100}% 0 0)` }} />
        </div>
        <p className="mt-1.5 flex items-center justify-center gap-2 text-xs text-foreground/75 md:text-sm">
          <span>{playing == null ? `${count} tracks` : `Track ${playing + 1} of ${count}`}</span>
          <span aria-hidden="true">·</span>
          <span>{percent}% through</span>
          {phase && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-semibold" style={{ color: tracks[playing!].color }}>
                {PHASE_LABELS[phase]}
              </span>
            </>
          )}
        </p>
      </div>
      <Timer label="Remaining" value={formatDuration(clock.remainingMs)} align="right" />
    </section>
  );
}

function PhaseBar({ segments, className, style }: { segments: { width: number; color: string }[]; className?: string; style?: CSSProperties }) {
  return (
    <div className={cn("absolute inset-0 flex", className)} style={style} aria-hidden="true">
      {segments.map((segment, i) => (
        <span key={i} className="h-full" style={{ width: `${segment.width}%`, backgroundColor: segment.color }} />
      ))}
    </div>
  );
}

function Timer({ label, value, align = "left" }: { label: string; value: string; align?: "left" | "right" }) {
  return (
    <div className={cn("flex flex-col", align === "right" && "items-end text-right")}>
      <span className="text-[10px] font-semibold uppercase tracking-widest text-foreground/60 md:text-xs">{label}</span>
      <span className="font-mono text-2xl font-bold tabular-nums text-foreground md:text-[2rem] md:leading-none">{value}</span>
    </div>
  );
}
