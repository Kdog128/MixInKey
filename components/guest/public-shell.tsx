"use client";

import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

const noop = () => () => {};

/**
 * The frame of the pages strangers open from a DJ's link (guest requests,
 * the party playlist, shared tracklists and pools): over the app's shell, so
 * no DJ navigation, straight into <body> once mounted. One phone-width column,
 * or `wide` (up to the app's page width) for reading lists on a laptop.
 */
export function PublicShell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  if (!mounted) return null;
  return createPortal(
    <div className="app-texture fixed inset-0 z-[100] overflow-y-auto overscroll-contain bg-background text-foreground" data-guest-page>
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,rgba(168,85,247,0.28),transparent_70%)]" aria-hidden="true" />
      <main className={cn("relative mx-auto flex min-h-full w-full flex-col gap-6 px-4 pt-6 pb-[max(2rem,env(safe-area-inset-bottom))]", wide ? "max-w-3xl md:gap-8 md:pt-12" : "max-w-md")}>{children}</main>
    </div>,
    document.body
  );
}
