"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Link2, PartyPopper, RefreshCw, Unlink, X } from "lucide-react";
import { Artwork } from "@/components/artwork";
import { QrCode } from "@/components/crowd/qr-code";
import { toast } from "@/components/ui/toast";
import type { GuestRequest } from "@/lib/requests/model";
import { ACCENT_BUTTON_CLASS, COHESIVE_INNER_CARD_CLASS, EYEBROW_CLASS, PAGE_SECTION_CARD_CLASS, SECONDARY_BUTTON_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";
import { visitorFetch } from "@/lib/visitor-id";

const SMALL = cn(SECONDARY_BUTTON_CLASS, "h-8 px-2.5 text-xs");
const POLL_MS = 15_000;

type Party = { status: "loading" | "ready" | "needs-migration" | "error"; token: string | null; suggestions: GuestRequest[]; error: string | null };

const json = (body: unknown) => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

function useParty(gigId: string) {
  const [party, setParty] = useState<Party>({ status: "loading", token: null, suggestions: [], error: null });
  /** A failed share, new link or turn-off: kept (polls don't clear it) until the next one works, so a link that's still on says so. */
  const [linkError, setLinkError] = useState<string | null>(null);
  const base = `/api/gigs/${gigId}/party`;

  const refresh = useCallback(async () => {
    const res = await visitorFetch(base).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { token?: string | null; suggestions?: GuestRequest[]; code?: string; error?: string } | null;
    if (res?.ok && body) return setParty({ status: "ready", token: body.token ?? null, suggestions: body.suggestions ?? [], error: null });
    setParty((p) => ({ ...p, status: body?.code === "needs_migration" ? "needs-migration" : "error", error: body?.error ?? "Couldn't load the party playlist." }));
  }, [base]);

  useEffect(() => {
    const first = window.setTimeout(() => void refresh(), 0);
    const id = window.setInterval(() => document.visibilityState === "visible" && void refresh(), POLL_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [refresh]);

  const link = useCallback(
    async (method: "POST" | "DELETE", rotate = false) => {
      const res = await visitorFetch(base, { method, ...(method === "POST" && json({ rotate })) }).catch(() => null);
      if (!res?.ok) {
        const body = (await res?.json().catch(() => null)) as { error?: string } | null;
        const what = method === "DELETE" ? "Couldn't turn the link off, so it still works." : "Couldn't change the link.";
        return setLinkError(body?.error ? `${what} ${body.error}` : what);
      }
      setLinkError(null);
      await refresh();
    },
    [base, refresh]
  );

  const moderate = useCallback(
    async (request: GuestRequest, action: "approve" | "reject") => {
      setParty((p) => ({ ...p, suggestions: p.suggestions.map((s) => (s.id === request.id ? { ...s, status: action === "approve" ? "accepted" : "dismissed" } : s)) }));
      const res = await visitorFetch(`${base}/${request.id}`, { method: "POST", ...json({ action }) }).catch(() => null);
      const body = (await res?.json().catch(() => null)) as { added?: number; benched?: number; skipped?: number; error?: string } | null;
      // Undone here, not left to refresh(): that can fail too, and the suggestion would sit as decided until the next poll.
      if (!res?.ok) setParty((p) => ({ ...p, suggestions: p.suggestions.map((s) => (s.id === request.id ? { ...s, status: request.status } : s)) }));
      await refresh();
      return res?.ok ? body : null;
    },
    [base, refresh]
  );

  return { party, linkError, link, moderate };
}

/**
 * The gig page's party playlist: a link (and QR) friends use to suggest
 * tracks before the gig (`/party/<token>`, no login), and the moderation
 * queue — approve puts a suggestion in the pool through the pool's own
 * import (the pool stays at 50, the rest goes on the bench), reject drops it.
 * Decided suggestions stay listed for a while so the DJ sees what happened.
 */
export function PartySection({ gigId, onPoolChanged }: { gigId: string; onPoolChanged: () => void }) {
  const { party, linkError, link, moderate } = useParty(gigId);
  const [copied, setCopied] = useState(false);
  const url = party.token && typeof window !== "undefined" ? `${window.location.origin}/party/${party.token}` : null;
  const pending = party.suggestions.filter((s) => s.status === "pending");
  const decided = party.suggestions.filter((s) => s.status !== "pending");

  if (party.status === "loading") return null;

  async function decide(request: GuestRequest, action: "approve" | "reject") {
    const result = await moderate(request, action);
    if (!result) return toast({ title: action === "approve" ? "Couldn't add it" : "Couldn't turn it down", description: "Try again in a moment." });
    if (action === "reject") return;
    onPoolChanged();
    const where = result.added ? "In the pool." : result.benched ? "The pool is full, so it’s on the bench." : "It was already in the pool or on the bench.";
    toast({ title: `${request.track.name}`, description: where });
  }

  return (
    <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-4")} style={cohesiveCardStyle()} aria-labelledby="party-title" data-testid="party-section">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="party-title" className="flex items-center gap-2 text-base font-semibold text-foreground">
            <PartyPopper className="size-4 text-muted-foreground" />
            Party playlist
            {pending.length > 0 && <span className="rounded-full bg-[#a855f7]/20 px-2 py-0.5 text-xs font-semibold text-[#d8b4fe]">{pending.length} to review</span>}
          </h2>
          <p className="text-sm text-muted-foreground">Friends add tracks ahead of time; you decide what goes in the pool.</p>
        </div>
        {!url && party.status === "ready" && (
          <button type="button" onClick={() => void link("POST")} className={cn(ACCENT_BUTTON_CLASS, "h-10 px-4")}>
            <Link2 className="size-4" />
            Share a party link
          </button>
        )}
      </div>

      {party.status === "needs-migration" && <p className="text-sm text-amber-200">{party.error}</p>}
      {party.status === "error" && <p className="text-sm text-amber-200">{party.error}</p>}
      {linkError && (
        <p className="text-sm text-amber-200" role="alert">
          {linkError}
        </p>
      )}

      {url && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center" data-testid="party-link">
          <QrCode value={url} label="QR code for the party playlist" className="size-28 flex-shrink-0 p-1" />
          <div className="flex min-w-0 flex-col gap-2">
            <code className="truncate rounded bg-black/40 px-2 py-1 text-xs text-foreground/85" data-testid="party-url">
              {url}
            </code>
            <p className="text-xs text-muted-foreground">Anyone with the link can suggest tracks — no login. Rate-limited, and strong language is turned away.</p>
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
              <button type="button" className={SMALL} style={cohesiveSurfaceStyle()} onClick={() => void link("POST", true)} title="A fresh link; the old one stops working">
                <RefreshCw className="size-3.5" />
                New link
              </button>
              <button type="button" className={SMALL} style={cohesiveSurfaceStyle()} onClick={() => void link("DELETE")}>
                <Unlink className="size-3.5" />
                Turn off
              </button>
            </div>
          </div>
        </div>
      )}

      {pending.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className={EYEBROW_CLASS}>To review</p>
          <ul className="grid gap-2 lg:grid-cols-2" aria-label="Suggestions to review">
            {pending.map((s) => (
              <li key={s.id} className={cn(COHESIVE_INNER_CARD_CLASS, "flex min-w-0 items-center gap-3 p-2.5")} style={cohesiveSurfaceStyle()} data-testid="party-suggestion">
                <Artwork src={s.track.image} className="size-11" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{s.track.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {s.track.artist}
                    {s.track.bpm != null && ` · ${Math.round(s.track.bpm)} BPM`}
                    {s.track.camelot_label && ` · ${s.track.camelot_label}`}
                  </p>
                  <p className="truncate text-xs text-foreground/70">
                    {s.guest_name ?? "A friend"}
                    {s.message && ` · “${s.message}”`}
                  </p>
                </div>
                <div className="flex flex-shrink-0 gap-1.5">
                  <button type="button" onClick={() => void decide(s, "approve")} className={cn(ACCENT_BUTTON_CLASS, "h-9 px-3")} aria-label={`Add suggestion ${s.track.name} to the pool`}>
                    <Check className="size-4" />
                    <span className="hidden sm:inline">Add</span>
                  </button>
                  <button type="button" onClick={() => void decide(s, "reject")} className={cn(SECONDARY_BUTTON_CLASS, "h-9 px-2.5")} style={cohesiveSurfaceStyle()} aria-label={`Reject suggestion ${s.track.name}`}>
                    <X className="size-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {url && pending.length === 0 && <p className="text-sm text-muted-foreground">No suggestions waiting. New ones show up here.</p>}

      {decided.length > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="party-decided">
          Decided: {decided.filter((s) => s.status === "accepted").length} added · {decided.filter((s) => s.status === "dismissed").length} turned down
        </p>
      )}
    </section>
  );
}
