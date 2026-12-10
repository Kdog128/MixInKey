"use client";

import { useEffect, useRef, useState } from "react";
import { PRESET_DEFINITIONS } from "@/components/visualizer/presets";
import type { ArcPhase } from "@/lib/arc-colors";
import type { BeatClock } from "@/lib/visualizer/clock";
import { VisualizerEngine } from "@/lib/visualizer/engine";
import { artworkPalette } from "@/lib/visualizer/palette";
import type { PresetId } from "@/lib/visualizer/settings";
import { claimVisualizer } from "@/lib/visualizer/use-running";
import { cn } from "@/lib/utils";

export interface VisualizerScene {
  /** The set's beat; null before the set starts. */
  clock: BeatClock | null;
  /** The clock came from a tap: it re-phases the beat even while the audio leads. */
  tapped?: boolean;
  camelot: string | null;
  energy: number;
  phase: ArcPhase;
  /** The playing track's cover, for the particle colours. */
  image: string | null;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}

const covers = new Map<string, string[]>();
const NO_COLORS: string[] = [];

/** The cover's vivid colours (from a 24 × 24 copy); empty without a cover or when it can't be read (a CDN without CORS). */
function useCoverPalette(url: string | null): string[] {
  const [loaded, setLoaded] = useState<{ url: string; colors: string[] } | null>(null);
  useEffect(() => {
    if (!url || covers.has(url)) return;
    let cancelled = false;
    const done = (colors: string[]) => {
      covers.set(url, colors);
      if (!cancelled) setLoaded({ url, colors });
    };
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 24;
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(image, 0, 0, 24, 24);
        done(artworkPalette(ctx.getImageData(0, 0, 24, 24).data));
      } catch {
        done([]);
      }
    };
    image.onerror = () => done([]);
    image.src = url;
    return () => {
      cancelled = true;
    };
  }, [url]);
  if (!url) return NO_COLORS;
  return loaded?.url === url ? loaded.colors : (covers.get(url) ?? NO_COLORS);
}

/**
 * The live visualizer: a canvas the engine (`lib/visualizer/engine.ts`)
 * draws the chosen preset into, on the beat of `scene.clock` pulled into
 * line by `analyser` when there is one, in the set's energy colours, with
 * photosensitivity-safe mode when `safe`. Fills its parent; pauses the
 * artwork mosaic while mounted. Used by Perform mode (background or panel)
 * and the crowd screen.
 */
export function Visualizer({
  preset,
  safe,
  scene,
  analyser,
  className,
}: {
  preset: PresetId;
  safe: boolean;
  scene: VisualizerScene;
  analyser: AnalyserNode | null;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<VisualizerEngine | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const cover = useCoverPalette(scene.image);

  useEffect(() => {
    const next = new VisualizerEngine(host.current!, PRESET_DEFINITIONS);
    const release = claimVisualizer();
    setEngine(next);
    return () => {
      release();
      next.destroy();
      setEngine(null);
    };
  }, []);

  const { clock, tapped, camelot, energy, phase } = scene;
  useEffect(() => {
    if (!engine) return;
    if (tapped && clock) engine.tap(clock);
    else engine.setScene({ clock });
  }, [engine, clock, tapped]);

  useEffect(() => {
    if (!engine) return;
    engine.setScene({ preset, safe, camelot, energy, phase, cover, reducedMotion });
    engine.start();
  }, [engine, preset, safe, camelot, energy, phase, cover, reducedMotion]);

  useEffect(() => engine?.setAnalyser(analyser), [engine, analyser]);

  return <div ref={host} data-visualizer className={cn("relative overflow-hidden bg-[#05040a]", className)} aria-hidden="true" />;
}
