"use client";

import { useState } from "react";
import { PHASE_COLORS, PHASE_LABELS, coolToWarm } from "@/lib/arc-colors";
import { bpmTicks, computeYAxisRange } from "@/lib/energy-arc";
import { formatDuration } from "@/lib/perform/timing";
import type { CurvePoint, SetReview } from "@/lib/review/review";
import { cn } from "@/lib/utils";

const W = 640;
const H = 200;
const PAD = { top: 14, right: 12, bottom: 24, left: 34 };

/** The first point at the peak, or null when the line has no peak. */
const peakAt = (points: readonly CurvePoint[]) => points.find((p) => p.phase === "peak")?.offset ?? null;

/**
 * BPM and energy, planned vs actual, on one clock and one BPM axis (the
 * Energy Arc's, `computeYAxisRange`): the plan as a dashed grey line, the set
 * as played in the colour language (blue building, red peak, purple
 * comedown), each node filled cool → warm by its energy — the tempo within
 * the night, the Energy Arc's measure, on one scale for both lines. Under the
 * chart, both lines' build / peak / comedown as bars, with when each peak
 * landed. Hover or tab to a node for its track.
 */
export function SetCurves({ review }: { review: SetReview }) {
  const { planned, played } = review.curve;
  const [focus, setFocus] = useState<{ line: "planned" | "played"; index: number } | null>(null);
  const bpms = [...planned, ...played].flatMap((p) => (p.bpm != null ? [p.bpm] : []));
  if (bpms.length === 0) return <p className="text-sm text-muted-foreground">No BPMs were logged for this set, so there's no curve to draw.</p>;

  const total = Math.max(review.length.planned_ms, review.length.played_ms, 1);
  const { yMin, yMax } = computeYAxisRange(Math.min(...bpms), Math.max(...bpms));
  const ticks = bpmTicks(yMin, yMax);
  const mid = (offset: number, ms: number) => offset + ms / 2;
  const x = (ms: number) => PAD.left + (ms / total) * (W - PAD.left - PAD.right);
  const y = (bpm: number) => PAD.top + (1 - (bpm - yMin) / (yMax - yMin)) * (H - PAD.top - PAD.bottom);
  const plannedXY = planned.map((p, i) => ({ ...p, cx: x(mid(p.offset, review.planned[i].ms)), cy: p.bpm != null ? y(p.bpm) : null }));
  const playedXY = played.map((p, i) => ({ ...p, cx: x(mid(p.offset, review.played[i].ms)), cy: p.bpm != null ? y(p.bpm) : null }));
  const known = <T extends { cy: number | null }>(points: T[]) => points.filter((p): p is T & { cy: number } => p.cy != null);
  const line = (points: { cx: number; cy: number }[]) => points.map((p, i) => `${i ? "L" : "M"} ${p.cx.toFixed(1)} ${p.cy.toFixed(1)}`).join(" ");
  const playedKnown = known(playedXY);
  const peaks = { planned: peakAt(planned), played: peakAt(played) };
  const focused = focus ? (focus.line === "planned" ? { slot: review.planned[focus.index], point: planned[focus.index] } : { slot: review.played[focus.index], point: played[focus.index] }) : null;
  const summary = `Planned ${range(planned)}${peaks.planned != null ? `, peaking at ${formatDuration(peaks.planned)}` : ""}; played ${range(played)}${peaks.played != null ? `, peaking at ${formatDuration(peaks.played)}` : ""}.`;

  return (
    <div className="flex flex-col gap-3">
      <figure className="flex flex-col gap-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`BPM over the set. ${summary}`} onMouseLeave={() => setFocus(null)}>
          {ticks.map((bpm) => (
            <g key={bpm}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(bpm)} y2={y(bpm)} stroke="rgba(255,255,255,0.06)" />
              <text x={PAD.left - 6} y={y(bpm)} textAnchor="end" dominantBaseline="middle" fontSize="10" fill="rgba(255,255,255,0.45)" className="tabular-nums">
                {bpm}
              </text>
            </g>
          ))}
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <text key={t} x={x(t * total)} y={H - 6} textAnchor={t === 0 ? "start" : t === 1 ? "end" : "middle"} fontSize="10" fill="rgba(255,255,255,0.45)" className="tabular-nums">
              {Math.round((t * total) / 60_000)}m
            </text>
          ))}
          <path d={line(known(plannedXY))} fill="none" stroke="rgba(212,212,216,0.55)" strokeWidth={2} strokeDasharray="5 5" strokeLinejoin="round" />
          {playedKnown.slice(1).map((p, i) => (
            <line key={i} x1={playedKnown[i].cx} y1={playedKnown[i].cy} x2={p.cx} y2={p.cy} stroke={PHASE_COLORS[playedKnown[i].phase]} strokeWidth={2.5} strokeLinecap="round" />
          ))}
          {plannedXY.map((p, i) =>
            p.cy == null ? null : (
              <circle
                key={`p${i}`}
                cx={p.cx}
                cy={p.cy}
                r={focus?.line === "planned" && focus.index === i ? 5.5 : 4}
                fill="#18181b"
                stroke="rgba(212,212,216,0.7)"
                strokeWidth={1.5}
                tabIndex={0}
                aria-label={`Planned ${i + 1}: ${review.planned[i].track.name}, ${p.bpm} BPM`}
                onMouseEnter={() => setFocus({ line: "planned", index: i })}
                onFocus={() => setFocus({ line: "planned", index: i })}
                className="cursor-default outline-none focus-visible:stroke-white"
              />
            )
          )}
          {playedXY.map((p, i) =>
            p.cy == null ? null : (
              <circle
                key={`a${i}`}
                cx={p.cx}
                cy={p.cy}
                r={focus?.line === "played" && focus.index === i ? 7 : 5}
                fill={coolToWarm(p.energy ?? 0.5)}
                stroke="#09090b"
                strokeWidth={2}
                tabIndex={0}
                aria-label={`Played ${i + 1}: ${review.played[i].track.name}, ${p.bpm} BPM, ${PHASE_LABELS[p.phase]}`}
                onMouseEnter={() => setFocus({ line: "played", index: i })}
                onFocus={() => setFocus({ line: "played", index: i })}
                className="cursor-default outline-none focus-visible:stroke-white"
              />
            )
          )}
        </svg>
        <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <svg width="22" height="6" aria-hidden="true">
              <line x1="0" y1="3" x2="22" y2="3" stroke="rgba(212,212,216,0.7)" strokeWidth="2" strokeDasharray="4 3" />
            </svg>
            Planned
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-[3px] w-[22px] rounded-full" style={{ background: `linear-gradient(90deg, ${PHASE_COLORS.building}, ${PHASE_COLORS.peak}, ${PHASE_COLORS.comedown})` }} aria-hidden="true" />
            Played (building · peak · comedown)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2.5 rounded-full" style={{ background: `linear-gradient(90deg, ${coolToWarm(0)}, ${coolToWarm(1)})` }} aria-hidden="true" />
            Node: energy, cool → warm
          </span>
        </figcaption>
      </figure>

      <p className="min-h-[1.25rem] text-xs text-muted-foreground" aria-live="polite">
        {focused
          ? `${focus!.line === "planned" ? "Planned" : "Played"} ${focus!.index + 1} at ${formatDuration(focused.point.offset)}: ${focused.slot.track.name} · ${focused.point.bpm ?? "?"} BPM · ${PHASE_LABELS[focused.point.phase]}${focused.point.energy != null ? ` · energy ${Math.round(focused.point.energy * 100)}%` : ""}`
          : summary}
      </p>

      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5" aria-label="Build, peak and comedown, planned and played">
        <PhaseLane label="Planned" points={planned} lengths={review.planned.map((s) => s.ms)} total={total} peak={peaks.planned} />
        <PhaseLane label="Played" points={played} lengths={review.played.map((p) => p.ms)} total={total} peak={peaks.played} />
      </div>
    </div>
  );
}

function range(points: readonly CurvePoint[]): string {
  const bpms = points.flatMap((p) => (p.bpm != null ? [Math.round(p.bpm)] : []));
  if (bpms.length === 0) return "with no BPMs";
  return `${bpms[0]} → ${Math.max(...bpms)} BPM`;
}

function PhaseLane({ label, points, lengths, total, peak }: { label: string; points: readonly CurvePoint[]; lengths: number[]; total: number; peak: number | null }) {
  return (
    <>
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="relative flex h-2.5 overflow-hidden rounded-full bg-white/5" title={peak != null ? `${label} peak at ${formatDuration(peak)}` : `${label}: no clear peak`}>
        {points.map((p, i) => (
          <span key={i} className={cn("h-full border-r border-zinc-950/60 last:border-r-0")} style={{ width: `${(lengths[i] / total) * 100}%`, backgroundColor: PHASE_COLORS[p.phase] }} />
        ))}
      </div>
    </>
  );
}
