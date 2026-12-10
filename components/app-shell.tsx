"use client";

import { usePathname } from "next/navigation";
import { ArtworkMosaicWall } from "@/components/artwork-mosaic-wall";
import { PageAmbientBackground } from "@/components/page-ambient-background";
import { isFullScreenPath } from "@/lib/full-screen-routes";

export function AppShell({ children }: { children: React.ReactNode }) {
  // Full-screen guest and crowd pages cover all of this; don't fetch a wall of covers behind them.
  const fullScreen = isFullScreenPath(usePathname() ?? "");
  return (
    <div className="min-h-screen bg-background">
      <div className="app-texture pointer-events-none fixed inset-0" aria-hidden="true" />
      {!fullScreen && <ArtworkMosaicWall active />}
      {!fullScreen && <PageAmbientBackground />}
      <div className="app-grain pointer-events-none fixed inset-0" aria-hidden="true" />
      <div className="relative z-10 min-h-screen min-w-0 w-full max-w-full overflow-x-clip pb-[calc(4.25rem+env(safe-area-inset-bottom))] md:ml-16 md:w-[calc(100%-4rem)] md:pb-0">
        {children}
      </div>
    </div>
  );
}
