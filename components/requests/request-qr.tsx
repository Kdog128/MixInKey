"use client";

import { QrCode } from "@/components/crowd/qr-code";

import { cn } from "@/lib/utils";

/** The guest request page's QR on a screen the room sees (Chill mode, the crowd screen), big enough to scan from across the room. */
export function RequestQr({ url, className }: { url: string; className?: string }) {
  return (
    <figure className={cn("flex flex-shrink-0 items-center gap-4 rounded-2xl border border-white/10 bg-black/45 p-3 backdrop-blur-md md:flex-col md:gap-2.5 md:p-3.5", className)} data-testid="request-qr">
      <QrCode value={url} label="Scan to request a song" className="size-24 p-1.5 md:size-32" />
      <figcaption className="text-sm font-semibold text-foreground md:text-center">
        Request a song
        <span className="block text-xs font-normal text-foreground/60">Scan with your phone · or send a 🔥</span>
      </figcaption>
    </figure>
  );
}
