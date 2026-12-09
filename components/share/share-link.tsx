"use client";

import { useCallback, useEffect, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { Check, Copy, ExternalLink, Link2, Loader2, RefreshCw, Share2, Unlink } from "lucide-react";
import { ACCENT_BUTTON_CLASS, EYEBROW_CLASS, SECONDARY_BUTTON_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";
import { visitorFetch } from "@/lib/visitor-id";

export type ShareScope = "tracklist" | "pool";

type LinkState = { status: "loading" | "ready" | "needs-migration" | "error"; path: string | null; error: string | null; busy: boolean };

const SMALL = cn(SECONDARY_BUTTON_CLASS, "h-8 px-2.5 text-xs");

const COPY: Record<ShareScope, { make: string; about: string }> = {
  tracklist: { make: "Share the tracklist", about: "Anyone with the link sees what you played, when, with BPM and key — read-only, no login. Guests, notes and your rating stay private." },
  pool: { make: "Share the pool", about: "Anyone with the link sees this pool's tracks with BPM and key — read-only, no login. The brief, notes, bench and reactions stay private." },
};

/** The owner's read-only link of a gig for one scope (`/api/gigs/<id>/share?scope=`): load it, make it, rotate it, turn it off. */
export function useShareLink(gigId: string, scope: ShareScope) {
  const [link, setLink] = useState<LinkState>({ status: "loading", path: null, error: null, busy: false });
  const base = `/api/gigs/${gigId}/share?scope=${scope}`;

  const call = useCallback(
    async (init?: RequestInit) => {
      setLink((l) => ({ ...l, busy: true }));
      const res = await visitorFetch(base, init).catch(() => null);
      const body = (await res?.json().catch(() => null)) as { path?: string | null; code?: string; error?: string } | null;
      if (res?.ok) return setLink({ status: "ready", path: init?.method === "DELETE" ? null : (body?.path ?? null), error: null, busy: false });
      setLink((l) => ({ ...l, busy: false, status: body?.code === "needs_migration" ? "needs-migration" : l.status === "loading" ? "error" : l.status, error: body?.error ?? "Couldn’t reach the server. Try again." }));
    },
    [base]
  );

  useEffect(() => {
    const id = window.setTimeout(() => void call(), 0);
    return () => window.clearTimeout(id);
  }, [call]);

  const post = (rotate: boolean) => call({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rotate }) });
  return { link, open: () => post(false), rotate: () => post(true), off: () => call({ method: "DELETE" }) };
}

/**
 * Get, copy, renew or turn off a gig's read-only link — the same treatment
 * as the party playlist's link on the gig page: the address, Copy link, New
 * link (the old one stops working), Turn off.
 */
export function ShareLinkPanel({ gigId, scope }: { gigId: string; scope: ShareScope }) {
  const { link, open, rotate, off } = useShareLink(gigId, scope);
  const [copied, setCopied] = useState(false);
  const url = link.path && typeof window !== "undefined" ? `${window.location.origin}${link.path}` : null;
  const copy = COPY[scope];

  if (link.status === "loading") return <Loader2 className="size-4 animate-spin text-muted-foreground motion-reduce:animate-none" aria-label="Loading the link" />;
  if (link.status === "needs-migration") return <p className="text-sm text-amber-200">{link.error}</p>;

  return (
    <div className="flex min-w-0 flex-col gap-2.5" data-testid={`share-${scope}`}>
      <p className="text-xs text-muted-foreground">{copy.about}</p>
      {url ? (
        <>
          <code className="truncate rounded bg-black/40 px-2 py-1 text-xs text-foreground/85" data-testid={`share-${scope}-url`}>
            {url}
          </code>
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
            <a href={url} target="_blank" rel="noopener noreferrer" className={SMALL} style={cohesiveSurfaceStyle()}>
              <ExternalLink className="size-3.5" />
              Open
            </a>
            <button type="button" className={SMALL} style={cohesiveSurfaceStyle()} onClick={() => void rotate()} disabled={link.busy} title="A fresh link; the old one stops working">
              <RefreshCw className="size-3.5" />
              New link
            </button>
            <button type="button" className={SMALL} style={cohesiveSurfaceStyle()} onClick={() => void off()} disabled={link.busy}>
              <Unlink className="size-3.5" />
              Turn off
            </button>
          </div>
        </>
      ) : (
        <button type="button" onClick={() => void open()} disabled={link.busy} className={cn(ACCENT_BUTTON_CLASS, "h-10 self-start px-4")}>
          <Link2 className="size-4" />
          {copy.make}
        </button>
      )}
      {link.error && (
        <p className="text-xs text-amber-200" role="alert">
          {link.error}
        </p>
      )}
    </div>
  );
}

/** The pool toolbar's Share button: the pool's read-only link in a popover (loaded when it opens). */
export function SharePoolButton({ gigId }: { gigId: string }) {
  return (
    <Popover.Root>
      <Popover.Trigger className={cn(SECONDARY_BUTTON_CLASS, "min-h-10 data-[popup-open]:border-[#a855f7]/40 data-[popup-open]:text-[#c084fc]")} style={cohesiveSurfaceStyle()}>
        <Share2 className="size-4" />
        Share
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="end" collisionPadding={12} className="z-[250]">
          <Popover.Popup className="w-[min(26rem,calc(100vw-2rem))] rounded-xl border border-border bg-popover p-3.5 text-popover-foreground shadow-2xl outline-none">
            <Popover.Title className={cn(EYEBROW_CLASS, "mb-2")}>Read-only pool link</Popover.Title>
            <ShareLinkPanel gigId={gigId} scope="pool" />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
