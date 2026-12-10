"use client";

/**
 * Which key presses are Perform mode's and Chill mode's own shortcuts
 * (Space, arrows, letters), for both full-screen modes:
 *
 * - `isShortcut(event, tabFocused)`: not with a modifier, not typed into a
 *   field, and not Space on a button the DJ tabbed to, since Space presses
 *   that button as it does everywhere else. On a button they clicked or
 *   tapped (Chromium leaves it focused), Space stays the shortcut. That way
 *   a Space after clicking End set doesn't confirm it, and one after
 *   clicking Back doesn't go back again.
 * - `tabFocusTracker()`: remembers the element that Tab or Shift+Tab last
 *   moved focus to, counting every focus change while Tab is down (a
 *   dialog's focus trap passes focus on from a guard element). A click, a
 *   tap or any other way of moving focus forgets it. Pure, so it can be
 *   tested.
 * - `useTabFocus()` runs a tracker on the document while mounted.
 *
 * `:focus-visible` can't tell the two cases apart: Chromium turns it on for
 * a clicked button as soon as a key goes down, before the keydown handler
 * runs.
 *
 * Key exports: `isShortcut`, `tabFocusTracker`, `useTabFocus`, `TabFocus`.
 */
import { useEffect, useState } from "react";

const TYPING = "input, textarea, select, [contenteditable='true']";
const BUTTON = "button, [role='button']";

export interface TabFocus {
  /** The element Tab last focused, while it still has focus from that Tab. */
  readonly tabbed: EventTarget | null;
  keydown(key: string): void;
  keyup(key: string): void;
  pointerdown(): void;
  focusin(target: EventTarget | null): void;
}

export function tabFocusTracker(): TabFocus {
  let tabbing = false;
  let tabbed: EventTarget | null = null;
  return {
    get tabbed() {
      return tabbed;
    },
    keydown(key) {
      tabbing = key === "Tab";
    },
    keyup(key) {
      if (key === "Tab") tabbing = false;
    },
    pointerdown() {
      tabbing = false;
    },
    focusin(target) {
      tabbed = tabbing ? target : null;
    },
  };
}

/** A tracker listening on the document (capture phase, so it sees every key, pointer and focus change first). */
export function useTabFocus(): TabFocus {
  const [tracker] = useState(tabFocusTracker);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => tracker.keydown(event.key);
    const keyup = (event: KeyboardEvent) => tracker.keyup(event.key);
    const pointerdown = () => tracker.pointerdown();
    const focusin = (event: FocusEvent) => tracker.focusin(event.target);
    document.addEventListener("keydown", keydown, true);
    document.addEventListener("keyup", keyup, true);
    document.addEventListener("pointerdown", pointerdown, true);
    document.addEventListener("focusin", focusin, true);
    return () => {
      document.removeEventListener("keydown", keydown, true);
      document.removeEventListener("keyup", keyup, true);
      document.removeEventListener("pointerdown", pointerdown, true);
      document.removeEventListener("focusin", focusin, true);
    };
  }, [tracker]);
  return tracker;
}

/** Whether a key press is the page's shortcut; `tabFocused` is `useTabFocus().tabbed`. */
export function isShortcut(event: Pick<KeyboardEvent, "key" | "target" | "metaKey" | "ctrlKey" | "altKey">, tabFocused: EventTarget | null): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  const target = event.target as Element | null;
  if (target?.closest(TYPING)) return false;
  return !(event.key === " " && target != null && target === tabFocused && target.closest(BUTTON) != null);
}
