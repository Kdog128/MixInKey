"use client";

import { useId, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { ARC_SHAPES, arcTarget, type ArcShape } from "@/lib/plan/auto-build";
import { cn } from "@/lib/utils";

const PREVIEW_POINTS = 24;

/** The arc shape's target curve as an SVG path in a `w` × `h` box (0 at the bottom). */
function curvePath(shape: ArcShape, curve: readonly number[], w: number, h: number, pad = 3): string {
  return Array.from({ length: PREVIEW_POINTS + 1 }, (_, i) => {
    const x = i / PREVIEW_POINTS;
    const y = arcTarget(shape, x, curve);
    return `${i === 0 ? "M" : "L"}${(pad + x * (w - 2 * pad)).toFixed(1)},${(pad + (1 - y) * (h - 2 * pad)).toFixed(1)}`;
  }).join(" ");
}

export function ArcShapePreview({ shape, curve, className }: { shape: ArcShape; curve: readonly number[]; className?: string }) {
  const gradient = useId();
  return (
    <svg viewBox="0 0 64 28" className={cn("h-7 w-16", className)} aria-hidden="true">
      <defs>
        <linearGradient id={gradient} x1="0" x2="1">
          <stop offset="0" stopColor="#3b82f6" />
          <stop offset="0.55" stopColor="#d946ef" />
          <stop offset="1" stopColor="#f97316" />
        </linearGradient>
      </defs>
      <path d={curvePath(shape, curve, 64, 28)} fill="none" stroke={`url(#${gradient})`} strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The five arc shapes as a radio group of cards, each with its curve. */
export function ArcShapePicker({ value, curve, onChange }: { value: ArcShape; curve: readonly number[]; onChange: (shape: ArcShape) => void }) {
  return (
    <div role="radiogroup" aria-label="Arc shape" className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      {ARC_SHAPES.map((shape) => {
        const checked = shape.id === value;
        return (
          <button
            key={shape.id}
            type="button"
            role="radio"
            aria-checked={checked}
            title={shape.hint}
            onClick={() => onChange(shape.id)}
            className={cn(
              "flex min-h-[5.5rem] flex-col items-start justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-[colors,box-shadow]",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
              checked
                ? "border-[#a855f7]/70 bg-[#a855f7]/20 shadow-[0_0_20px_rgba(168,85,247,0.3)]"
                : "border-border bg-zinc-950/60 hover:border-[#a855f7]/40 hover:bg-[#a855f7]/10",
              shape.id === "custom" && "col-span-2 sm:col-span-1"
            )}
          >
            <ArcShapePreview shape={shape.id} curve={curve} />
            <span className="text-xs font-semibold leading-tight text-foreground">
              <span aria-hidden="true" className="mr-1">
                {shape.emoji}
              </span>
              {shape.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

const EDITOR_W = 320;
const EDITOR_H = 112;
const EDITOR_PAD = 14;
const STEP = 0.05;

/**
 * The custom arc: a handful of points spread over the set, each dragged up or
 * down (or focused and moved with ↑ ↓, Shift for bigger steps). Heights are 0–1.
 */
export function CurveEditor({ points, onChange }: { points: readonly number[]; onChange: (points: number[]) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef<number | null>(null);
  const xAt = (i: number) => EDITOR_PAD + (i / (points.length - 1)) * (EDITOR_W - 2 * EDITOR_PAD);
  const yAt = (v: number) => EDITOR_PAD + (1 - v) * (EDITOR_H - 2 * EDITOR_PAD);
  const set = (i: number, v: number) => onChange(points.map((p, j) => (j === i ? Math.round(Math.max(0, Math.min(1, v)) * 100) / 100 : p)));

  function valueFromPointer(e: PointerEvent) {
    const box = svg.current?.getBoundingClientRect();
    if (!box) return null;
    const y = ((e.clientY - box.top) / box.height) * EDITOR_H;
    return 1 - (y - EDITOR_PAD) / (EDITOR_H - 2 * EDITOR_PAD);
  }

  function onKey(i: number, e: KeyboardEvent) {
    const delta = { ArrowUp: STEP, ArrowDown: -STEP, PageUp: 0.2, PageDown: -0.2 }[e.key];
    if (delta == null) return;
    e.preventDefault();
    set(i, points[i] + delta * (e.shiftKey ? 3 : 1));
  }

  const line = points.map((v, i) => `${i === 0 ? "M" : "L"}${xAt(i)},${yAt(v)}`).join(" ");
  return (
    <div className="max-w-md rounded-xl border border-border bg-zinc-950/60 p-2">
      <svg
        ref={svg}
        viewBox={`0 0 ${EDITOR_W} ${EDITOR_H}`}
        className="h-auto w-full touch-none select-none"
        onPointerMove={(e) => {
          if (dragging.current == null) return;
          const v = valueFromPointer(e);
          if (v != null) set(dragging.current, v);
        }}
        onPointerUp={() => (dragging.current = null)}
        onPointerCancel={() => (dragging.current = null)}
      >
        {[0.25, 0.5, 0.75].map((g) => (
          <line key={g} x1={EDITOR_PAD} x2={EDITOR_W - EDITOR_PAD} y1={yAt(g)} y2={yAt(g)} stroke="rgba(255,255,255,0.07)" strokeDasharray="3 4" />
        ))}
        <text x={EDITOR_PAD} y={EDITOR_H - 2} className="fill-muted-foreground text-[9px]">Start</text>
        <text x={EDITOR_W - EDITOR_PAD} y={EDITOR_H - 2} textAnchor="end" className="fill-muted-foreground text-[9px]">End</text>
        <path d={line} fill="none" stroke="#c084fc" strokeWidth="2.5" strokeLinejoin="round" />
        {points.map((v, i) => (
          <circle
            key={i}
            cx={xAt(i)}
            cy={yAt(v)}
            r="8"
            role="slider"
            tabIndex={0}
            aria-label={`Energy at point ${i + 1} of ${points.length}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(v * 100)}
            className="cursor-ns-resize fill-[#a855f7] stroke-white/80 outline-none focus-visible:stroke-white focus-visible:[stroke-width:3]"
            strokeWidth="1.5"
            onKeyDown={(e) => onKey(i, e)}
            onPointerDown={(e) => {
              e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId);
              dragging.current = i;
            }}
          />
        ))}
      </svg>
      <p className="px-1 pt-1 text-[11px] text-muted-foreground">Drag the points (or focus one and press ↑ ↓) to draw the energy you want across the set.</p>
    </div>
  );
}
