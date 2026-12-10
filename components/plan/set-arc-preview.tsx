"use client";

import { lineColors } from "@/lib/arc-colors";

const W = 600;
const H = 96;
const PAD_X = 10;
const PAD_Y = 10;

/**
 * An auto-built set at a glance: the arc shape's target (dashed) and where
 * each placed track sits (0–1 within the pool), dots and line in the colour
 * language (blue building, red peak, purple comedown) from their BPMs.
 */
export function SetArcPreview({ tracks, levels, targets }: { tracks: readonly { bpm: number | null }[]; levels: readonly number[]; targets: readonly number[] }) {
  if (levels.length === 0) return null;
  const colors = lineColors(tracks.map((t) => t.bpm), "phases");
  const x = (i: number) => (levels.length === 1 ? W / 2 : PAD_X + (i / (levels.length - 1)) * (W - 2 * PAD_X));
  const y = (v: number) => PAD_Y + (1 - v) * (H - 2 * PAD_Y);
  const path = (values: readonly number[]) => values.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-24 w-full" role="img" aria-label="The built set against the arc shape">
        <path d={path(targets)} fill="none" stroke="rgba(192,132,252,0.55)" strokeWidth="2" strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />
        {levels.slice(1).map((v, i) => (
          <line key={i} x1={x(i)} y1={y(levels[i])} x2={x(i + 1)} y2={y(v)} stroke={colors[i]} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      <div className="relative -mt-24 h-24" aria-hidden="true">
        {levels.map((v, i) => (
          <span
            key={i}
            className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-black/60"
            style={{ left: `${(x(i) / W) * 100}%`, top: `${(y(v) / H) * 100}%`, background: colors[i] }}
          />
        ))}
      </div>
      <figcaption className="mt-1 flex items-center gap-3 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block w-4 border-t-2 border-dashed border-[#c084fc]/70" />
          Arc shape
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2 rounded-full bg-[#3b82f6]" />
          <span aria-hidden="true" className="-ml-1 size-2 rounded-full bg-[#ef4444]" />
          <span aria-hidden="true" className="-ml-1 size-2 rounded-full bg-[#a855f7]" />
          The set: building, peak, comedown
        </span>
      </figcaption>
    </figure>
  );
}
