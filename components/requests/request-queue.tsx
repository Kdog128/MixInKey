"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Inbox, Link2, RefreshCw, Unlink, X } from "lucide-react";
import { Artwork } from "@/components/artwork";
import { QrCode } from "@/components/crowd/qr-code";
import { TransitionBadge } from "@/components/mix-badges";
import type { GuestRequests } from "@/components/requests/use-guest-requests";
import type { MixBadgeTrack } from "@/lib/mix-badges";
import type { GuestRequest } from "@/lib/requests/model";
import { scoreRequest, VERDICT_LABELS, type RequestFit, type RequestVerdict } from "@/lib/requests/score";
import { ACCENT_BUTTON_CLASS, COHESIVE_INNER_CARD_CLASS, EYEBROW_CLASS, SECONDARY_BUTTON_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const SMALL = cn(SECONDARY_BUTTON_CLASS, "h-8 px-2.5 text-xs");

const VERDICT_TONE: Record<RequestVerdict, string> = {
  fits_now: "border-emerald-400/40 bg-emerald-500/15 text-emerald-200",
  fits_later: "border-sky-400/40 bg-sky-500/15 text-sky-200",
  tricky: "border-amber-300/40 bg-amber-500/15 text-amber-100",
  unknown: "border-white/15 bg-white/5 text-foreground/70",
};

/** Now, refreshed every 30 s (enough for "3 min ago"). */
function useMinuteClock(): number {
  const [at, setAt] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setAt(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return at;
}

const ago = (iso: string, at: number) => {
  const minutes = Math.max(0, Math.round((at - Date.parse(iso)) / 60_000));
  return minutes < 1 ? "just now" : `${minutes} min ago`;
};

/**
 * The DJ's request queue (Perform mode's Requests tab, Chill mode's panel):
 * the request page's link (QR unless it's already on screen, copy, new link, close), then every pending
 * request scored against now playing and the rest of the running order
 * (`scoreRequest`: 0–100, a verdict, the badge out of now playing, and its
 * best slot with the badges either side), best first. Accept hands the
 * request and its fit to `onAccept` (which slots it in) and marks it
 * accepted; Dismiss drops it.
 */
export function RequestQueue({
  requests,
  ready,
  order,
  from,
  qrOnScreen = false,
  onAccept,
}: {
  requests: GuestRequests;
  /** The session is on the server (the set started and its log saved). */
  ready: boolean;
  order: readonly (MixBadgeTrack & { name: string })[];
  /** The first position a request may take (up next). */
  from: number;
  /** The room already sees the QR on this screen (Chill mode): the link section leaves it out. */
  qrOnScreen?: boolean;
  onAccept: (request: GuestRequest, fit: RequestFit) => void;
}) {
  const scored = useMemo(
    () => requests.pending.map((request) => ({ request, fit: scoreRequest(order, from, request.track) })).sort((a, b) => b.fit.score - a.fit.score || a.request.created_at.localeCompare(b.request.created_at)),
    [requests.pending, order, from]
  );
  const playing = from > 0 ? (order[from - 1] ?? null) : null;
  const at = useMinuteClock() + requests.skewMs;

  return (
    <div className="flex flex-col gap-4" data-testid="request-queue" data-status={requests.status}>
      <RequestLink requests={requests} ready={ready} qrOnScreen={qrOnScreen} />
      {requests.url && (
        <div className="flex flex-col gap-2">
          <p className={EYEBROW_CLASS}>{scored.length === 0 ? "Requests" : `${scored.length} waiting · best fit first`}</p>
          {scored.length === 0 ? (
            <p className="flex items-center gap-2 rounded-lg border border-dashed border-border px-3 py-4 text-sm text-muted-foreground">
              <Inbox className="size-4 flex-shrink-0" />
              No requests yet. They show up here, scored against what’s playing.
            </p>
          ) : (
            <ol className="flex flex-col gap-2" aria-label="Guest requests">
              {scored.map(({ request, fit }) => (
                <RequestRow
                  key={request.id}
                  request={request}
                  fit={fit}
                  playing={playing}
                  slotLabel={slotLabel(fit, order)}
                  age={ago(request.created_at, at)}
                  onAccept={() => {
                    onAccept(request, fit);
                    void requests.decide(request.id, "accepted", fit.score);
                  }}
                  onDismiss={() => void requests.decide(request.id, "dismissed")}
                />
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}

function slotLabel(fit: RequestFit, order: readonly { name: string }[]): string {
  const { position, wait } = fit.slot;
  if (wait === 0) return "Best slot: up next";
  const before = order[position - 1];
  return `Best slot: in ${wait} ${wait === 1 ? "track" : "tracks"}${before ? `, after ${before.name}` : ""}`;
}

function RequestRow({
  request,
  fit,
  playing,
  slotLabel,
  age,
  onAccept,
  onDismiss,
}: {
  request: GuestRequest;
  fit: RequestFit;
  playing: MixBadgeTrack | null;
  slotLabel: string;
  age: string;
  onAccept: () => void;
  onDismiss: () => void;
}) {
  const { track } = request;
  return (
    <li className={cn(COHESIVE_INNER_CARD_CLASS, "flex flex-col gap-2.5 p-3")} style={cohesiveSurfaceStyle()} data-testid="guest-request" data-score={fit.score} data-slot={fit.slot.position}>
      <div className="flex min-w-0 items-start gap-3">
        <Artwork src={track.image} className="size-11" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{track.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {track.artist} · {track.bpm != null ? `${Math.round(track.bpm)} BPM` : "BPM —"} · {track.camelot_label ?? "key —"}
          </p>
          <p className="mt-0.5 line-clamp-2 text-xs text-foreground/70">
            {request.guest_name ?? "A guest"} · {age}
            {request.message && <span className="text-foreground/85"> · “{request.message}”</span>}
          </p>
        </div>
        <div className="flex flex-shrink-0 flex-col items-end gap-1">
          <span className="font-mono text-lg font-bold leading-none text-foreground" aria-label={`Score ${fit.score} of 100`}>
            {fit.score}
            <span className="text-xs font-medium text-foreground/50" aria-hidden="true">/100</span>
          </span>
          <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider", VERDICT_TONE[fit.verdict])}>{VERDICT_LABELS[fit.verdict]}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-foreground/75">
        {playing && (
          <span className="inline-flex items-center gap-1.5">
            Now <TransitionBadge from={playing} to={track} variant="compact" />
          </span>
        )}
        <span>{slotLabel}</span>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={onAccept} className={cn(ACCENT_BUTTON_CLASS, "h-9 flex-1 justify-center text-sm")} aria-label={`Accept ${track.name}`}>
          <Check className="size-4" />
          Accept
        </button>
        <button type="button" onClick={onDismiss} className={cn(SECONDARY_BUTTON_CLASS, "h-9 px-3 text-sm")} style={cohesiveSurfaceStyle()} aria-label={`Dismiss ${track.name}`}>
          <X className="size-4" />
          Dismiss
        </button>
      </div>
    </li>
  );
}

/** Open / show / rotate / close the request page's link, with its QR for the booth or a flyer. */
function RequestLink({ requests, ready, qrOnScreen }: { requests: GuestRequests; ready: boolean; qrOnScreen: boolean }) {
  const [copied, setCopied] = useState(false);
  const { url, status, error } = requests;
  if (!url) {
    return (
      <div className="flex flex-col gap-2">
        <button
          type="button"
          className={cn(SECONDARY_BUTTON_CLASS, "h-10 justify-center")}
          style={cohesiveSurfaceStyle()}
          disabled={!ready || status === "starting"}
          onClick={() => void requests.open()}
        >
          <Link2 className="size-4" />
          {status === "starting" ? "Opening requests…" : "Open requests"}
        </button>
        <p className={cn("text-xs", status === "off" || status === "starting" ? "text-muted-foreground" : "text-amber-200")}>
          {status === "needs-migration" || status === "error" || status === "unavailable"
            ? error
            : ready
              ? "Guests scan a QR code to search and request tracks, and tap 🔥 ❄️ 🙌 on what’s playing. No login; you can close it any time."
              : "Start the set to open requests: they need the set saved on the server."}
        </p>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-3" data-testid="request-link">
      {!qrOnScreen && <QrCode value={url} label="QR code for the request page" className="size-28 flex-shrink-0 p-1" />}
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="text-xs text-muted-foreground">{qrOnScreen ? "Requests are open. The QR is on screen." : "Requests are open. It’s on the crowd screen too."}</p>
        <code className="truncate rounded bg-black/40 px-1.5 py-1 text-[11px] text-foreground/85" data-testid="request-url">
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
            {copied ? "Copied" : "Copy"}
          </button>
          <button type="button" className={SMALL} style={cohesiveSurfaceStyle()} onClick={() => void requests.open(true)} title="A fresh link; the old one stops working">
            <RefreshCw className="size-3.5" />
            New link
          </button>
          <button type="button" className={SMALL} style={cohesiveSurfaceStyle()} onClick={() => void requests.close()}>
            <Unlink className="size-3.5" />
            Close
          </button>
        </div>
        {error && <p className="text-xs text-amber-200">{error}</p>}
      </div>
    </div>
  );
}
