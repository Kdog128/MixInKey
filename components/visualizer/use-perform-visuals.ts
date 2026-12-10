"use client";

/**
 * The DJ's visuals for one set (React): the visualizer settings and where
 * Perform mode shows it, kept per browser; the beat clock — the playing
 * track's BPM from when it started, or the DJ's taps on it; and the scene
 * the visualizer and the crowd screen draw from (key, energy, phase, cover).
 *
 * Used by the launcher's `PerformSession`, which hands it to Perform mode
 * and the crowd link. Key exports: `usePerformVisuals`, `PerformVisuals`,
 * `VisualsPlacement`, `VISUALS_PLACEMENTS`, and the stored choice's
 * `readVisuals` / `writeVisuals` (the hook's store, exported for tests).
 */
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import type { VisualizerScene } from "@/components/visualizer/visualizer";
import { playingIndex, type PerformState } from "@/lib/perform/state";
import { tapClock, trackClock, type BeatClock } from "@/lib/visualizer/clock";
import { setEnergy } from "@/lib/visualizer/palette";
import { parseVisualizerSettings, type VisualizerSettings } from "@/lib/visualizer/settings";

export type VisualsPlacement = "off" | "background" | "panel";

export const VISUALS_PLACEMENTS: { id: VisualsPlacement; label: string }[] = [
  { id: "panel", label: "Panel" },
  { id: "background", label: "Background" },
  { id: "off", label: "Off" },
];

export interface VisualsChoice extends VisualizerSettings {
  placement: VisualsPlacement;
  /** Show now playing on the crowd screen. */
  showTrack: boolean;
}

const KEY = "mixinkey:perform-visuals";
const DEFAULT_CHOICE: VisualsChoice = { ...parseVisualizerSettings(null), placement: "panel", showTrack: false };

const listeners = new Set<() => void>();
let cached: { raw: string | null; choice: VisualsChoice } | null = null;

/** The stored choice, the same object until it changes (`useSyncExternalStore` needs a stable snapshot). */
export function readVisuals(): VisualsChoice {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    // Storage blocked: the default.
  }
  if (cached?.raw === raw) return cached.choice;
  let choice = DEFAULT_CHOICE;
  try {
    const stored = JSON.parse(raw ?? "null") as Partial<VisualsChoice> | null;
    if (stored)
      choice = {
        ...parseVisualizerSettings(stored),
        placement: VISUALS_PLACEMENTS.some((p) => p.id === stored.placement) ? stored.placement! : DEFAULT_CHOICE.placement,
        showTrack: stored.showTrack === true,
      };
  } catch {
    // Not JSON: the default.
  }
  cached = { raw, choice };
  return choice;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => event.key === KEY && listener();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function writeVisuals(patch: Partial<VisualsChoice>) {
  const next = { ...readVisuals(), ...patch };
  const raw = JSON.stringify(next);
  try {
    localStorage.setItem(KEY, raw);
    // Set even when the stored text didn't change: after a failed write the cache holds that write's choice under the old text.
    cached = { raw, choice: next };
  } catch {
    // Storage blocked: the choice holds in memory until the page reloads.
    cached = { raw: cached?.raw ?? null, choice: next };
  }
  listeners.forEach((listener) => listener());
}

export function usePerformVisuals(state: PerformState) {
  const choice = useSyncExternalStore(subscribe, readVisuals, () => DEFAULT_CHOICE);
  const update = useCallback((patch: Partial<VisualsChoice>) => writeVisuals(patch), []);

  const playing = playingIndex(state);
  const track = playing != null && state.endedAt == null ? state.order[playing] : null;
  const startedAt = playing != null ? state.starts[playing] : null;
  const base = useMemo(() => (track && startedAt != null ? trackClock(track.bpm, startedAt) : null), [track, startedAt]);
  const [tap, setTap] = useState<{ key: string; clock: BeatClock } | null>(null);
  const tapped = tap != null && tap.key === track?.key;
  const clock = tapped ? tap.clock : base;

  const onTaps = useCallback(
    (taps: readonly number[]) => {
      if (!track || !clock) return;
      setTap({ key: track.key, clock: tapClock(clock, taps) });
    },
    [track, clock]
  );

  const bpms = useMemo(() => state.order.map((t) => t.bpm), [state.order]);
  const { energy, phase } = setEnergy(bpms, playing);
  const scene: VisualizerScene = useMemo(
    () => ({ clock, tapped, camelot: track?.camelot_label ?? null, energy, phase, image: track?.image ?? null }),
    [clock, tapped, track, energy, phase]
  );

  return { choice, update, scene, clock, onTaps, track };
}

export type PerformVisuals = ReturnType<typeof usePerformVisuals>;
