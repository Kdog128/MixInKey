"use client";

import { useCallback, useEffect, useId, useRef, useState, type FocusEvent, type PointerEvent } from "react";
import { cachedWaveform, loadWaveform, WAVEFORM_BINS, type WaveformSource } from "@/lib/waveform";
import { cn } from "@/lib/utils";

const HOVER_DELAY_MS = 150;
/** Taps on these toggle nothing: they're the row's own controls. */
const CONTROLS = "button, a, input, select, textarea, [role='button'], [data-rfd-drag-handle-draggable-id]";

/**
 * When a row's waveform shows: after a short hover (a mouse sweeping down a
 * list doesn't load every track), while anything in the row has keyboard
 * focus, and on touch, toggled by a tap on the row outside its controls.
 * Spread `bind` on the row.
 */
export function useWaveformReveal() {
  const [shown, setShown] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const clear = () => window.clearTimeout(timer.current);
  useEffect(() => clear, []);

  const bind = {
    onPointerEnter: useCallback((e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      clear();
      timer.current = window.setTimeout(() => setShown(true), HOVER_DELAY_MS);
    }, []),
    onPointerLeave: useCallback((e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      clear();
      setShown(false);
    }, []),
    onPointerUp: useCallback((e: PointerEvent) => {
      if (e.pointerType === "mouse" || (e.target as Element).closest(CONTROLS)) return;
      setShown((v) => !v);
    }, []),
    onFocus: useCallback((e: FocusEvent) => {
      if (e.target.matches(":focus-visible")) setShown(true);
    }, []),
    onBlur: useCallback((e: FocusEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setShown(false);
    }, []),
  };
  return { shown, bind };
}

/** The bars as one path in a 0–BINS × 0–100 box, mirrored around the middle. */
function barsPath(peaks: Uint8Array): string {
  let d = "";
  peaks.forEach((peak, i) => {
    const h = Math.max(4, (peak / 255) * 96);
    d += `M${i + 0.5} ${50 - h / 2}V${50 + h / 2}`;
  });
  return d;
}

/**
 * A track's 30-second preview as a waveform strip: loaded the first time
 * it's shown (decoded in the browser, cached in memory and IndexedDB), drawn
 * as bars in the app's purple→blue, with the part already played brighter.
 * Decorative (`aria-hidden`); position it with `className` (it fills its
 * box and never changes the row's layout).
 */
export function WaveformPeek({ source, shown, progress, className }: { source: WaveformSource | null; shown: boolean; progress?: number | null; className?: string }) {
  const id = source?.id ?? null;
  const [loaded, setLoaded] = useState<{ id: string; peaks: Uint8Array | null } | null>(null);
  const peaks = id == null ? null : loaded?.id === id ? loaded.peaks : cachedWaveform(id);
  const latest = useRef(source);
  useEffect(() => {
    latest.current = source;
  });
  const gradient = useId();
  const want = shown && id != null && peaks === undefined;

  useEffect(() => {
    const current = latest.current;
    if (!want || !current) return;
    let live = true;
    void loadWaveform(current).then((result) => live && setLoaded({ id: current.id, peaks: result }));
    return () => {
      live = false;
    };
  }, [want, id]);

  if (peaks === null) return null;
  const played = progress != null ? Math.max(0, Math.min(1, progress)) * 100 : 0;
  return (
    <div
      aria-hidden="true"
      data-waveform={peaks ? "ready" : "loading"}
      className={cn("pointer-events-none flex items-center transition-opacity duration-200", shown ? "opacity-100" : "opacity-0", className)}
    >
      {peaks ? (
        <svg viewBox={`0 0 ${WAVEFORM_BINS} 100`} preserveAspectRatio="none" className="size-full">
          <defs>
            <linearGradient id={gradient} x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#a855f7" />
              <stop offset="1" stopColor="#3b82f6" />
            </linearGradient>
          </defs>
          <path d={barsPath(peaks)} stroke={`url(#${gradient})`} strokeWidth={2} strokeLinecap="round" opacity={0.6} vectorEffect="non-scaling-stroke" />
          {played > 0 && (
            <path d={barsPath(peaks)} stroke="#e9d5ff" strokeWidth={2} strokeLinecap="round" vectorEffect="non-scaling-stroke" style={{ clipPath: `inset(0 ${100 - played}% 0 0)` }} />
          )}
        </svg>
      ) : (
        shown && <div className="h-px w-full animate-pulse bg-gradient-to-r from-[#a855f7]/60 to-[#3b82f6]/60" />
      )}
    </div>
  );
}
