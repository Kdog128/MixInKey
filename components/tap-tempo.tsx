"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Popover } from "@base-ui/react/popover";
import { RotateCcw } from "lucide-react";
import { addTap, compareTempo, TAP_RESET_MS, tapTempo, type TempoRelation } from "@/lib/tap-tempo";
import { EYEBROW_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const fmt = (bpm: number) => (Number.isInteger(bpm) ? String(bpm) : bpm.toFixed(1));

const RELATION: Record<TempoRelation, { tone: string; text: (listed: number, tapped: number) => string }> = {
  match: { tone: "text-emerald-300", text: (listed) => `Matches the listed ${fmt(listed)}.` },
  half: { tone: "text-sky-300", text: (listed) => `Half-time: you're tapping every other beat. That's the listed ${fmt(listed)}.` },
  double: { tone: "text-sky-300", text: (listed) => `Double-time: you're tapping eighths. That's the listed ${fmt(listed)}.` },
  off: {
    tone: "text-amber-300",
    text: (listed, tapped) => `${tapped > listed ? "+" : "−"}${fmt(Math.round(Math.abs(tapped - listed) * 10) / 10)} BPM from the listed ${fmt(listed)}.`,
  },
};

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/**
 * The pad and the reading; `T` taps while it's open. `onTaps` hears the
 * run of taps (epoch ms) after each one — the visualizer's BPM clock takes
 * its phase (and, once steady, its tempo) from them.
 */
export function TapPad({ listed, onTaps }: { listed: number | null; onTaps?: (taps: readonly number[]) => void }) {
  const [taps, setTaps] = useState<number[]>([]);
  const [paused, setPaused] = useState(false);
  const current = useRef<number[]>([]);
  const onTapsRef = useRef(onTaps);
  useEffect(() => {
    onTapsRef.current = onTaps;
  });
  const tap = useCallback(() => {
    const next = addTap(current.current, performance.now());
    current.current = next;
    setTaps(next);
    setPaused(false);
    onTapsRef.current?.(next.map((t) => performance.timeOrigin + t));
  }, []);
  const result = tapTempo(taps);
  const relation = result.bpm != null ? compareTempo(result.bpm, listed) : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "t" || e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      e.preventDefault();
      tap();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [tap]);

  useEffect(() => {
    if (taps.length === 0) return;
    const timer = window.setTimeout(() => setPaused(true), TAP_RESET_MS);
    return () => window.clearTimeout(timer);
  }, [taps]);

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onPointerDown={(e) => {
          if (e.button === 0) tap();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (!e.repeat) tap();
          }
        }}
        className="flex h-24 select-none touch-manipulation flex-col items-center justify-center rounded-xl border border-[#a855f7]/40 bg-[#a855f7]/10 transition-colors hover:bg-[#a855f7]/15 active:bg-[#a855f7]/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/60"
      >
        <span className="font-mono text-3xl font-semibold tabular-nums text-foreground" aria-live="polite">
          {result.bpm != null ? fmt(result.bpm) : "TAP"}
        </span>
        <span className="mt-0.5 text-[11px] text-muted-foreground">
          {result.taps === 1 ? "Keep tapping" : result.bpm == null ? "Tap along to the beat, or press T" : `BPM · ${result.taps} taps${result.stable ? " · steady" : ""}`}
        </span>
      </button>

      {result.bpm != null && (
        <div className="flex flex-col gap-1 text-xs leading-snug">
          {relation && <p className={RELATION[relation].tone}>{RELATION[relation].text(listed!, result.bpm)}</p>}
          <p className="font-mono text-[11px] text-muted-foreground">
            ½ {fmt(Math.round(result.bpm * 5) / 10)} · 2× {fmt(Math.round(result.bpm * 20) / 10)}
            {result.rejected > 0 && ` · ${result.rejected} stray ${result.rejected === 1 ? "tap" : "taps"} ignored`}
          </p>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-2.5 text-[11px] text-muted-foreground">
        <span>{paused ? "Paused: the next tap starts over." : "Starts over after 2 s without a tap."}</span>
        <button
          type="button"
          onClick={() => {
            current.current = [];
            setTaps([]);
            setPaused(false);
          }}
          disabled={taps.length === 0}
          className="inline-flex flex-shrink-0 items-center gap-1 font-medium text-[#c084fc] hover:underline disabled:opacity-40 disabled:no-underline"
        >
          <RotateCcw className="size-3" />
          Reset
        </button>
      </div>
    </div>
  );
}

/**
 * A BPM display that opens a tap-tempo pad: tap (or press T) along to the
 * track and compare with the listed BPM, half/double-time included. Wraps
 * the BPM wherever one is shown (pool and bench rows, set rows, track cards,
 * Prep); `children` is the BPM as that place shows it. In Perform mode
 * `onTaps` also lines the visualizer's beat up with the taps.
 */
export function TapTempo({
  bpm,
  title,
  children,
  className,
  onTaps,
}: {
  bpm: number | null;
  title?: string;
  children: ReactNode;
  className?: string;
  onTaps?: (taps: readonly number[]) => void;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={`Tap tempo${title ? ` for ${title}` : ""}: listed ${bpm != null ? `${fmt(bpm)} BPM` : "BPM unknown"}`}
        title="Tap tempo"
        className={cn(
          // A 24 px box (-m-1 keeps the row's layout as it was) and a 44 px hit area on touch screens.
          "touch-target -m-1 inline-block min-w-6 rounded-sm p-1 text-center underline decoration-white/25 decoration-dotted underline-offset-[3px] transition-colors",
          "hover:text-[#d8b4fe] hover:decoration-[#c084fc] focus-visible:-outline-offset-2 data-[popup-open]:text-[#d8b4fe]",
          className
        )}
      >
        {children}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} collisionPadding={12} className="z-[250]">
          <Popover.Popup className="w-[min(17rem,calc(100vw-2rem))] rounded-xl border border-border bg-popover p-3.5 text-popover-foreground shadow-2xl outline-none">
            <div className="mb-2.5 flex items-baseline justify-between gap-3">
              <Popover.Title className={EYEBROW_CLASS}>Tap tempo</Popover.Title>
              <span className="truncate font-mono text-[11px] text-muted-foreground">{bpm != null ? `listed ${fmt(bpm)}` : "no listed BPM"}</span>
            </div>
            {title && <Popover.Description className="-mt-1.5 mb-2.5 truncate text-xs text-foreground/80">{title}</Popover.Description>}
            <TapPad listed={bpm} onTaps={onTaps} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
