"use client";

import { useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Check, Clock, Disc3, Link2Off, Loader2, PartyPopper, Send, X } from "lucide-react";
import { Artwork } from "@/components/artwork";
import { GuestReactions } from "@/components/guest/guest-reactions";
import { GuestSearch, type GuestPick } from "@/components/guest/guest-search";
import { sendRequest, useGuestView } from "@/components/guest/use-guest-api";
import { formatGigDate } from "@/lib/gigs/model";
import { GUEST_NAME_MAX, MESSAGE_MAX, type GuestKind, type GuestView, type RequestStatus } from "@/lib/requests/model";
import { ACCENT_BUTTON_CLASS, EYEBROW_CLASS, FIELD_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const NAME_KEY = "mixinkey:guest-name";

const COPY: Record<GuestKind, { eyebrow: string; heading: string; pick: string; send: string; sent: string; mine: string }> = {
  request: { eyebrow: "Requests", heading: "Request a track", pick: "Search for a track to request", send: "Send request", sent: "Sent to the DJ", mine: "Your requests" },
  collab: { eyebrow: "Party playlist", heading: "Add tracks for the party", pick: "Search for a track to suggest", send: "Suggest it", sent: "Suggested", mine: "Your suggestions" },
};

const STATUS: Record<GuestKind, Record<RequestStatus, { text: string; tone: string }>> = {
  request: {
    pending: { text: "With the DJ", tone: "text-foreground/70" },
    accepted: { text: "In the set", tone: "text-emerald-300" },
    played: { text: "Played", tone: "text-emerald-300" },
    dismissed: { text: "Not this time", tone: "text-subtle-foreground" },
  },
  collab: {
    pending: { text: "Waiting for the DJ", tone: "text-foreground/70" },
    // Add puts it in the gig's pool, or on its bench when the pool is full: either way it's on the DJ's list.
    accepted: { text: "Added by the DJ", tone: "text-emerald-300" },
    played: { text: "Played", tone: "text-emerald-300" },
    dismissed: { text: "Not this time", tone: "text-subtle-foreground" },
  },
};

const noop = () => () => {};

/** Over the app's shell (no DJ navigation for guests), straight into <body> once mounted. */
function GuestShell({ children }: { children: React.ReactNode }) {
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  if (!mounted) return null;
  return createPortal(
    <div className="app-texture fixed inset-0 z-[100] overflow-y-auto overscroll-contain bg-background text-foreground" data-guest-page>
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,rgba(168,85,247,0.28),transparent_70%)]" aria-hidden="true" />
      <main className="relative mx-auto flex min-h-full w-full max-w-md flex-col gap-6 px-4 pt-6 pb-[max(2rem,env(safe-area-inset-bottom))]">{children}</main>
    </div>,
    document.body
  );
}

/**
 * The guest pages (no login): `/request/<token>` during a set — what's
 * playing with 🔥/❄️/🙌 to tap, and search + request — and `/party/<token>`
 * before a gig — search + suggest for the pool. Both list the guest's own
 * requests with what the DJ did with them. Phone-first: one column, big
 * targets, the keyboard's search key, the name remembered on this phone.
 */
export function GuestPage({ token }: { token: string }) {
  const { load, refresh } = useGuestView(token);
  return (
    <GuestShell>
      {load.status === "loading" && (
        <p className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Finding the party…
        </p>
      )}
      {(load.status === "gone" || load.status === "error") && <Gone message={load.message} />}
      {load.status === "ready" && <GuestBody token={token} view={load.view} onSent={refresh} />}
    </GuestShell>
  );
}

function Gone({ message }: { message: string }) {
  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-3 text-center" data-testid="guest-gone">
      <Link2Off className="size-10 text-foreground/40" />
      <p className="text-lg font-semibold">{message}</p>
      <p className="max-w-xs text-sm text-muted-foreground">The DJ can show a fresh QR code.</p>
    </section>
  );
}

function GuestBody({ token, view, onSent }: { token: string; view: GuestView; onSent: () => void }) {
  const copy = COPY[view.kind];
  const [pick, setPick] = useState<GuestPick | null>(null);
  const [sent, setSent] = useState<{ name: string; duplicate: boolean } | null>(null);
  const date = formatGigDate(view.gig_date);

  return (
    <>
      <header className="flex flex-col gap-1">
        <p className={cn(EYEBROW_CLASS, "flex items-center gap-1.5 text-[#c084fc]")}>
          {view.kind === "collab" ? <PartyPopper className="size-3.5" /> : <Disc3 className="size-3.5" />}
          {copy.eyebrow}
          {date && view.kind === "collab" && <span className="text-muted-foreground"> · {date}</span>}
        </p>
        <h1 className="gradient-flow-text text-3xl font-bold tracking-tight">{view.title ?? copy.heading}</h1>
        {view.title && view.kind === "collab" && <p className="text-sm text-muted-foreground">{copy.heading}</p>}
      </header>

      {view.kind === "request" && (
        <section aria-label="Now playing" className="flex flex-col gap-4 rounded-3xl border border-white/10 bg-white/[0.03] p-4">
          <div className="flex items-center gap-3">
            {view.now?.image ? <Artwork src={view.now.image} className="size-14 rounded-2xl" /> : <span className="flex size-14 items-center justify-center rounded-2xl bg-[#a855f7]/15"><Disc3 className={cn("size-7 text-[#c084fc]", view.live && "animate-spin [animation-duration:4s] motion-reduce:animate-none")} /></span>}
            <div className="min-w-0">
              <p className={EYEBROW_CLASS}>{view.live ? "Now playing" : "Before the music"}</p>
              <p className="truncate text-lg font-semibold" data-testid="guest-now">
                {view.now ? view.now.name : view.live ? "React to what’s on" : "The set hasn’t started"}
              </p>
              {view.now && <p className="truncate text-sm text-muted-foreground">{view.now.artist}</p>}
            </div>
          </div>
          {/* A new track starts the taps and the room's totals afresh (the server counts per track too). */}
          <GuestReactions key={view.position ?? "off"} token={token} live={view.live} position={view.position} />
        </section>
      )}

      <section aria-label={copy.heading} className="flex flex-col gap-3">
        {view.kind === "request" && <h2 className="text-lg font-semibold">{copy.heading}</h2>}
        {sent ? (
          <Sent kind={view.kind} name={sent.name} duplicate={sent.duplicate} onMore={() => setSent(null)} />
        ) : pick ? (
          <Compose
            token={token}
            kind={view.kind}
            pick={pick}
            onBack={() => setPick(null)}
            onSent={(duplicate) => {
              setSent({ name: pick.name, duplicate });
              setPick(null);
              onSent();
            }}
          />
        ) : (
          <GuestSearch label={copy.pick} onPick={setPick} />
        )}
      </section>

      {view.mine.length > 0 && (
        <section aria-label={copy.mine} className="flex flex-col gap-2">
          <h2 className={EYEBROW_CLASS}>{copy.mine}</h2>
          <ul className="flex flex-col divide-y divide-white/5 rounded-2xl border border-white/10 bg-white/[0.02]" data-testid="guest-mine">
            {view.mine.map((r) => {
              const status = STATUS[view.kind][r.status];
              return (
                <li key={r.id} className="flex items-center gap-3 px-3.5 py-3" data-status={r.status}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{r.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{r.artist}</span>
                  </span>
                  <span className={cn("flex flex-shrink-0 items-center gap-1 text-xs font-medium", status.tone)}>
                    {r.status === "accepted" || r.status === "played" ? <Check className="size-3.5" /> : r.status === "pending" ? <Clock className="size-3.5" /> : <X className="size-3.5" />}
                    {status.text}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <p className="mt-auto pt-4 text-center text-xs text-subtle-foreground">MixInKey · no login · your name only goes to the DJ</p>
    </>
  );
}

function rememberedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

function Compose({ token, kind, pick, onBack, onSent }: { token: string; kind: GuestKind; pick: GuestPick; onBack: () => void; onSent: (duplicate: boolean) => void }) {
  const copy = COPY[kind];
  const [name, setName] = useState(rememberedName);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      localStorage.setItem(NAME_KEY, name.trim());
    } catch {
      // Not remembered; fine.
    }
    const result = await sendRequest(token, { track: pick, guest_name: name.trim() || undefined, message: message.trim() || undefined });
    setBusy(false);
    if (result.ok) onSent(result.duplicate);
    else setError(result.message);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" data-testid="guest-compose">
      <div className="flex items-center gap-3 rounded-2xl border border-[#a855f7]/40 bg-[#a855f7]/10 p-2.5">
        <Artwork src={pick.image} className="size-14 rounded-xl" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{pick.name}</p>
          <p className="truncate text-sm text-muted-foreground">{pick.artist}</p>
        </div>
        {/* Not while a request is on its way: its answer would replace a track picked meanwhile. */}
        <button type="button" onClick={onBack} disabled={busy} aria-label="Pick another track" className="flex size-10 flex-shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground disabled:opacity-40">
          <ArrowLeft className="size-5" />
        </button>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Your name <span className="font-normal text-muted-foreground">(optional)</span></span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={GUEST_NAME_MAX} autoComplete="given-name" enterKeyHint="next" className={cn(FIELD_CLASS, "h-12 rounded-xl text-base")} data-testid="guest-name" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">A word for the DJ <span className="font-normal text-muted-foreground">(optional)</span></span>
        <input value={message} onChange={(e) => setMessage(e.target.value)} maxLength={MESSAGE_MAX} enterKeyHint="send" placeholder={kind === "request" ? "It’s Ana’s birthday!" : "This one always gets us going"} className={cn(FIELD_CLASS, "h-12 rounded-xl text-base")} data-testid="guest-message" />
      </label>
      {error && (
        <p role="alert" className="rounded-xl border border-amber-300/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-100" data-testid="guest-error">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className={cn(ACCENT_BUTTON_CLASS, "h-14 rounded-2xl text-base")}>
        {busy ? <Loader2 className="size-5 animate-spin" /> : <Send className="size-5" />}
        {copy.send}
      </button>
    </form>
  );
}

function Sent({ kind, name, duplicate, onMore }: { kind: GuestKind; name: string; duplicate: boolean; onMore: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-3xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-6 text-center" data-testid="guest-sent">
      <span className="flex size-12 items-center justify-center rounded-full bg-emerald-500/20">
        <Check className="size-6 text-emerald-300" />
      </span>
      <p className="text-lg font-semibold">{duplicate ? "Already on the list" : COPY[kind].sent}</p>
      <p className="text-sm text-foreground/70">
        {duplicate ? `Someone beat you to ${name} — it’s with the DJ.` : kind === "request" ? `${name} is with the DJ. Watch this page for what happens to it.` : `${name} is waiting for the DJ’s OK.`}
      </p>
      <button type="button" onClick={onMore} className={cn(ACCENT_BUTTON_CLASS, "mt-1 h-11 rounded-xl px-5")}>
        {kind === "request" ? "Request another" : "Suggest another"}
      </button>
    </div>
  );
}
