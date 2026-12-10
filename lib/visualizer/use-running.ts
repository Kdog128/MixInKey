"use client";

/**
 * Whether a visualizer is running in this window, for things that should
 * step back while one does: the artwork mosaic behind every page stops
 * cycling its covers (GPU and decode budget). Each mounted visualizer holds
 * a claim (`claimVisualizer`) until it unmounts.
 *
 * Key exports: `claimVisualizer`, `useVisualizerRunning`.
 */
import { useSyncExternalStore } from "react";

let running = 0;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((listener) => listener());

/** Marks a visualizer as running; call the returned function when it stops (twice is harmless). */
export function claimVisualizer(): () => void {
  running++;
  emit();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    running--;
    emit();
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useVisualizerRunning(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => running > 0,
    () => false
  );
}
