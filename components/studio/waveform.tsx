"use client";

import { useEffect, useRef } from "react";
import type { StereoChannels } from "@/lib/studio/separator-protocol";
import { cn } from "@/lib/utils";

/** Min/max peak waveform of a stereo source, drawn once per size change. */
export function Waveform({
  audio,
  color,
  className,
  start = 0,
  end,
}: {
  audio: StereoChannels;
  color: string;
  className?: string;
  /** Sample range to draw (defaults to all of it). */
  start?: number;
  end?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const draw = () => {
      const { width, height } = el.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      el.width = Math.max(1, Math.round(width * ratio));
      el.height = Math.max(1, Math.round(height * ratio));
      const ctx = el.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, el.width, el.height);
      ctx.fillStyle = color;
      const from = Math.max(0, start);
      const to = Math.min(audio.left.length, end ?? audio.left.length);
      const perPixel = Math.max(1, (to - from) / el.width);
      const mid = el.height / 2;
      for (let x = 0; x < el.width; x++) {
        let peak = 0;
        const a = Math.floor(from + x * perPixel);
        const b = Math.min(to, Math.floor(a + perPixel));
        for (let i = a; i < b; i += Math.max(1, Math.floor(perPixel / 64))) {
          peak = Math.max(peak, Math.abs(audio.left[i]), Math.abs(audio.right[i]));
        }
        const h = Math.max(1, peak * mid);
        ctx.fillRect(x, mid - h, 1, h * 2);
      }
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    return () => observer.disconnect();
  }, [audio, color, start, end]);

  return <canvas ref={canvas} aria-hidden className={cn("block h-12 w-full", className)} />;
}
