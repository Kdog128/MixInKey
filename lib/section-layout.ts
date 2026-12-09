"use client";

/**
 * Which Compatibility result sections the visitor opened or collapsed,
 * remembered per browser in localStorage.
 *
 * Only sections the visitor toggled are stored; every other section follows
 * the defaults the caller passes, so a default can depend on the pair (Key
 * Shift opens when the keys clash) or the viewport (the Camelot wheel starts
 * collapsed on phones). "Reset layout" clears the stored choices.
 *
 * Used by `components/collapsible-section.tsx`. Key exports:
 * `useSectionLayout(defaults)` → `{ isOpen, toggle, setAll, reset, allOpen, allClosed, customized }`,
 * and `sectionLayoutStore` (the localStorage-backed store behind it).
 */
import { useSyncExternalStore } from "react";

export type SectionStates = Readonly<Record<string, boolean>>;

const STORAGE_KEY = "mixinkey:compatibility-sections";
const EMPTY: SectionStates = {};

function load(): SectionStates {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return Object.fromEntries(
        Object.entries(parsed).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean")
      );
    }
  } catch {
    // Storage blocked or corrupt: fall back to the defaults.
  }
  return EMPTY;
}

let current: SectionStates | null = null;
const listeners = new Set<() => void>();

export const sectionLayoutStore = {
  get(): SectionStates {
    return (current ??= load());
  },

  set(next: SectionStates) {
    current = Object.keys(next).length > 0 ? next : EMPTY;
    try {
      if (current === EMPTY) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
    } catch {
      // Storage blocked: the layout still applies for this page view.
    }
    for (const listener of listeners) listener();
  },

  subscribe(listener: () => void): () => void {
    // Another tab changed the layout.
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      current = load();
      listener();
    };
    listeners.add(listener);
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  },
};

const serverSnapshot = () => EMPTY;

/**
 * Open/closed state for the sections named in `defaults` (section id → open
 * by default). `setAll`, `allOpen` and `allClosed` cover only those sections.
 */
export function useSectionLayout(defaults: SectionStates) {
  const stored = useSyncExternalStore(sectionLayoutStore.subscribe, sectionLayoutStore.get, serverSnapshot);
  const isOpen = (id: string) => stored[id] ?? defaults[id] ?? true;
  const ids = Object.keys(defaults);

  return {
    isOpen,
    toggle: (id: string) => sectionLayoutStore.set({ ...stored, [id]: !isOpen(id) }),
    setAll: (open: boolean) =>
      sectionLayoutStore.set({ ...stored, ...Object.fromEntries(ids.map((id) => [id, open])) }),
    reset: () => sectionLayoutStore.set(EMPTY),
    /** Every listed section is open / collapsed. */
    allOpen: ids.every(isOpen),
    allClosed: ids.every((id) => !isOpen(id)),
    /** The visitor has toggled at least one section. */
    customized: Object.keys(stored).length > 0,
  };
}

export type SectionLayout = ReturnType<typeof useSectionLayout>;
