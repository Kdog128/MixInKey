"use client";

/**
 * The Set Planner's pacing thresholds for this browser (localStorage),
 * shared live by every reader (the planner's pacing chips, Perform mode's
 * live chips). Key exports: `PACING_THRESHOLDS_KEY`, `usePacingThresholds`,
 * `readThresholds`, `writeThresholds`.
 */
import { useCallback, useSyncExternalStore } from "react";
import { DEFAULT_THRESHOLDS, parseThresholds, type PacingThresholds } from "@/lib/plan/pacing";

/** Per-visitor thresholds (this browser), shared live by every reader. */
export const PACING_THRESHOLDS_KEY = "mixinkey:pacing-thresholds";

const listeners = new Set<() => void>();
let cache: { raw: string | null; value: PacingThresholds } = { raw: null, value: DEFAULT_THRESHOLDS };

/** The thresholds as stored (or defaults), parsed once per stored value. */
export function readThresholds(): PacingThresholds {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(PACING_THRESHOLDS_KEY);
  } catch {
    // Storage blocked: defaults.
  }
  if (raw !== cache.raw) {
    let parsed: unknown = null;
    try {
      parsed = raw ? JSON.parse(raw) : null;
    } catch {
      parsed = null;
    }
    cache = { raw, value: parseThresholds(parsed) };
  }
  return cache.value;
}

/** Saves (or with null, resets) the thresholds and tells every reader. */
export function writeThresholds(value: PacingThresholds | null) {
  const raw = value ? JSON.stringify(value) : null;
  try {
    if (raw) localStorage.setItem(PACING_THRESHOLDS_KEY, raw);
    else localStorage.removeItem(PACING_THRESHOLDS_KEY);
    // The cache follows a successful write too: after an earlier failed write
    // it may hold a value storage never had (and a reset leaves raw unchanged).
    cache = { raw, value: value ?? DEFAULT_THRESHOLDS };
  } catch {
    // Storage blocked or full: the change lasts until reload.
    cache = { raw: cache.raw, value: value ?? DEFAULT_THRESHOLDS };
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function usePacingThresholds(): [PacingThresholds, (next: PacingThresholds | null) => void] {
  const value = useSyncExternalStore(subscribe, readThresholds, () => DEFAULT_THRESHOLDS);
  return [value, useCallback((next: PacingThresholds | null) => writeThresholds(next), [])];
}
