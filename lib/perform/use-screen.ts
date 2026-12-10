"use client";

/**
 * Keeping the booth screen on and full (React):
 *
 * - `useWakeLock(active)` holds a Screen Wake Lock while `active`, and takes
 *   it again whenever the tab is shown (browsers release it on hide).
 *   Status: `on`, `off` (released, refused or not yet taken) or
 *   `unsupported` (no Wake Lock API: Perform mode shows a note to turn off
 *   auto-lock instead).
 * - `useFullscreen()` follows and toggles the Fullscreen API on the page.
 *
 * Key exports: `useWakeLock`, `WakeLockStatus`, `useFullscreen`,
 * `enterFullscreen`.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

export type WakeLockStatus = "on" | "off" | "unsupported";

const noSubscription = () => () => {};
const wakeLockSupported = () => typeof navigator !== "undefined" && "wakeLock" in navigator;

export function useWakeLock(active: boolean): WakeLockStatus {
  const supported = useSyncExternalStore(noSubscription, wakeLockSupported, () => true);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!active || !wakeLockSupported()) return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      if (document.visibilityState !== "visible" || (sentinel && !sentinel.released)) return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (cancelled) {
          void next.release();
          return;
        }
        sentinel = next;
        setHeld(true);
        next.addEventListener("release", () => setHeld(false));
      } catch {
        // Refused (battery saver, permissions policy, hidden tab): shown as "may sleep".
        setHeld(false);
      }
    };
    const onVisibility = () => void acquire();
    void acquire();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      void sentinel?.release();
      setHeld(false);
    };
  }, [active]);

  return !supported ? "unsupported" : held ? "on" : "off";
}

function subscribeFullscreen(onChange: () => void) {
  document.addEventListener("fullscreenchange", onChange);
  return () => document.removeEventListener("fullscreenchange", onChange);
}

/** Asks for full screen (needs a click or key press); fine to call where it isn't supported. */
export function enterFullscreen() {
  if (document.fullscreenElement || !document.documentElement.requestFullscreen) return;
  document.documentElement.requestFullscreen().catch(() => {
    // Refused (no user gesture, iPhone Safari): the overlay still fills the window.
  });
}

export function useFullscreen() {
  const active = useSyncExternalStore(subscribeFullscreen, () => document.fullscreenElement != null, () => false);
  const supported = useSyncExternalStore(noSubscription, () => typeof document.documentElement.requestFullscreen === "function", () => false);
  const toggle = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else enterFullscreen();
  }, []);
  return { active, supported, toggle };
}
