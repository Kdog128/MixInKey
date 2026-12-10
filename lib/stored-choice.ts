"use client";

/**
 * A remembered UI choice — one of a fixed set of strings — kept per browser
 * in localStorage and shared live by every component (and tab) that reads it.
 *
 * Used by the Energy Arc's line colour toggle (`mixinkey:arc-line`) and the
 * desktop sidebar's collapsible groups (`mixinkey:sidebar-group:<id>`). Key
 * exports: `useStoredChoice(key, choices, fallback)` → `[value, setValue]`,
 * `readStoredChoice`, `writeStoredChoice`.
 */
import { useCallback, useSyncExternalStore } from "react";

const listeners = new Map<string, Set<() => void>>();

/** The stored value when it is one of `choices`, else `fallback` (also when storage is blocked). */
export function readStoredChoice<T extends string>(key: string, choices: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return choices.includes(value as T) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeStoredChoice(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the choice still applies until the page reloads.
  }
  for (const listener of listeners.get(key) ?? []) listener();
}

function subscribe(key: string, listener: () => void): () => void {
  const set = listeners.get(key) ?? new Set();
  listeners.set(key, set.add(listener));
  const onStorage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    set.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** `[value, setValue]` for a choice remembered under `key`; `fallback` on the server and until hydration. */
export function useStoredChoice<T extends string>(key: string, choices: readonly T[], fallback: T): [T, (value: T) => void] {
  const value = useSyncExternalStore(
    useCallback((listener) => subscribe(key, listener), [key]),
    () => readStoredChoice(key, choices, fallback),
    () => fallback
  );
  const set = useCallback((next: T) => writeStoredChoice(key, next), [key]);
  return [value, set];
}
