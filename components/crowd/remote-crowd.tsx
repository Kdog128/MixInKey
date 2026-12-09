"use client";

import { useState } from "react";
import { Check, Copy, Link2, RefreshCw, Unlink } from "lucide-react";
import { QrCode } from "@/components/crowd/qr-code";
import type { RemoteCrowd } from "@/components/crowd/use-remote-crowd";
import { SECONDARY_BUTTON_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const SMALL = cn(SECONDARY_BUTTON_CLASS, "h-8 px-2.5 text-xs");

/**
 * The crowd screen on another device, in the crowd section of Perform mode's
 * Visuals tab: share a read-only link (QR to scan from the TV, tablet or
 * phone), see how many screens are on it, rotate it (the old one stops
 * working) or stop sharing.
 */
export function RemoteCrowdControls({ remote, ready }: { remote: RemoteCrowd; ready: boolean }) {
  const [copied, setCopied] = useState(false);
  const url = remote.token && typeof window !== "undefined" ? `${window.location.origin}/crowd/${remote.token}` : null;

  return (
    <div className="flex flex-col gap-2.5 border-t border-border/60 pt-3" data-testid="remote-crowd" data-status={remote.status}>
      <p className="text-sm font-medium text-foreground">On another device</p>
      {url ? (
        <>
          <div className="flex items-start gap-3">
            <QrCode value={url} label="QR code for the crowd screen link" className="size-28 flex-shrink-0 p-1" />
            <div className="flex min-w-0 flex-col gap-1.5">
              <p className="text-xs text-muted-foreground">Scan it on the TV, tablet or phone, or open the link there. Read-only, no login.</p>
              <code className="truncate rounded bg-black/40 px-1.5 py-1 text-[11px] text-foreground/85" data-testid="remote-crowd-url">
                {url}
              </code>
              <p className="inline-flex items-center gap-1.5 text-xs text-foreground/80" data-testid="remote-crowd-screens" data-screens={remote.screens}>
                <span aria-hidden="true" className={cn("size-1.5 rounded-full", remote.screens > 0 ? "bg-emerald-400" : "bg-muted-foreground/60")} />
                {remote.screens === 0 ? "No screen on the link yet" : remote.screens === 1 ? "1 screen on the link" : `${remote.screens} screens on the link`}
                {remote.realtime ? " · live" : " · updates every few seconds"}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={SMALL}
              style={cohesiveSurfaceStyle()}
              onClick={() => {
                void navigator.clipboard?.writeText(url).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                });
              }}
            >
              {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              {copied ? "Copied" : "Copy link"}
            </button>
            <button type="button" className={SMALL} style={cohesiveSurfaceStyle()} onClick={() => void remote.share(true)} title="A fresh link; the old one stops working">
              <RefreshCw className="size-3.5" />
              New link
            </button>
            <button type="button" className={SMALL} style={cohesiveSurfaceStyle()} onClick={() => void remote.stop()}>
              <Unlink className="size-3.5" />
              Stop sharing
            </button>
          </div>
          {remote.error && <p className="text-xs text-amber-200">{remote.error}</p>}
        </>
      ) : (
        <>
          <button
            type="button"
            className={cn(SECONDARY_BUTTON_CLASS, "h-9 justify-center")}
            style={cohesiveSurfaceStyle()}
            disabled={!ready || remote.status === "starting"}
            onClick={() => void remote.share()}
          >
            <Link2 className="size-4" />
            {remote.status === "starting" ? "Making a link…" : "Share a crowd link"}
          </button>
          <p className={cn("text-xs", remote.status === "off" ? "text-muted-foreground" : "text-amber-200")}>
            {remote.status === "needs-migration" || remote.status === "error" || remote.status === "unavailable"
              ? remote.error
              : ready
                ? "A read-only link for a TV, tablet or phone: no login, and you can turn it off any time."
                : "Start the set to share a link: it needs the set saved on the server."}
          </p>
        </>
      )}
    </div>
  );
}
