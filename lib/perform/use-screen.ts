"use client";

/**
 * Keeping the booth screen on and full (React):
 *
 * - `useWakeLock(active)` holds a Screen Wake Lock while `active`, and takes
 *   it again whenever the tab is shown (browsers release it on hide).
 *   Status: `on`, `off` (released, refused or not yet taken) or
 *   `unsupported` (no Wake Lock API: Perform mode shows a note to turn off
 *   auto-lock instead). The work is `holdWakeLock`, which makes one request
 *   at a time.
 * - `useFullscreen()` follows and toggles the Fullscreen API on the page.
 *
 * Key exports: `useWakeLock`, `holdWakeLock`, `WakeLockStatus`,
 * `useFullscreen`, `enterFullscreen`.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

export type WakeLockStatus = "on" | "off" | "unsupported";

const noSubscription = () => () => {};
const wakeLockSupported = () => typeof navigator !== "undefined" && "wakeLock" in navigator;

/**
 * Holds a screen wake lock while `doc` is visible, taking it again each time
 * it's shown; returns the function that stops and releases it. One request
 * at a time: a hide and show mid-request asks again once it settles, so a
 * second lock can't be taken and then never released.
 */
export function holdWakeLock(onHeld: (held: boolean) => void, wakeLock: WakeLock = navigator.wakeLock, doc: Document = document): () => void {
  let sentinel: WakeLockSentinel | null = null;
  let requesting = false;
  let askAgain = false;
  let stopped = false;
  const acquire = async () => {
    if (requesting) {
      askAgain = true;
      return;
    }
    if (stopped || doc.visibilityState !== "visible" || (sentinel && !sentinel.released)) return;
    requesting = true;
    try {
      const next = await wakeLock.request("screen");
      if (stopped) {
        void next.release();
        return;
      }
      sentinel = next;
      onHeld(true);
      next.addEventListener("release", () => onHeld(false));
    } catch {
      // Refused (battery saver, permissions policy, hidden tab): shown as "may sleep".
      onHeld(false);
    } finally {
      requesting = false;
    }
    if (askAgain) {
      askAgain = false;
      void acquire();
    }
  };
  const onVisibility = () => void acquire();
  void acquire();
  doc.addEventListener("visibilitychange", onVisibility);
  return () => {
    stopped = true;
    doc.removeEventListener("visibilitychange", onVisibility);
    void sentinel?.release();
    onHeld(false);
  };
}

export function useWakeLock(active: boolean): WakeLockStatus {
  const supported = useSyncExternalStore(noSubscription, wakeLockSupported, () => true);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!active || !wakeLockSupported()) return;
    return holdWakeLock(setHeld);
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
