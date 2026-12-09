"use client";

import { QrCode } from "@/components/crowd/qr-code";

/** The guest request page's QR on Chill mode's screen, big enough to scan from across a living room. */
export function RequestQr({ url }: { url: string }) {
  return (
    <figure className="flex w-full flex-shrink-0 items-center gap-4 rounded-2xl border border-white/10 bg-black/45 p-3 backdrop-blur-md md:w-auto md:flex-col md:gap-2.5 md:p-3.5" data-testid="chill-request-qr">
      <QrCode value={url} label="Scan to request a song" className="size-24 p-1.5 md:size-32" />
      <figcaption className="text-sm font-semibold text-foreground md:text-center">
        Request a song
        <span className="block text-xs font-normal text-foreground/60">Scan with your phone · or send a 🔥</span>
      </figcaption>
    </figure>
  );
}
