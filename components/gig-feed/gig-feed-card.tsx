"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen, CalendarDays, DatabaseZap, Loader2, Power, RefreshCw, Rss } from "lucide-react";
import { CopyButton } from "@/components/gig-feed/copy-button";
import { deleteFeed, fetchFeed, saveFeed } from "@/lib/gig-feed/client";
import { lovablePrompt } from "@/lib/gig-feed/lovable-prompt";
import type { FeedSettings, PublishedGig } from "@/lib/gig-feed/model";
import { isGigsUnavailable } from "@/lib/gigs/client";
import { formatGigDate } from "@/lib/gigs/model";
import {
  ACCENT_BUTTON_CLASS,
  COHESIVE_INNER_CARD_CLASS,
  EYEBROW_CLASS,
  FIELD_CLASS,
  PAGE_SECTION_CARD_CLASS,
  SECONDARY_BUTTON_CLASS,
  cohesiveCardStyle,
  cohesiveSurfaceStyle,
} from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export const DJ_SITE_SYNC_DOC = "https://github.com/Kdog128/MixInKey/blob/main/docs/DJ_SITE_SYNC.md";

type State =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "error"; message: string }
  | { kind: "ready"; feed: FeedSettings | null; published: PublishedGig[] };

/** The Gigs page's public feed: turn it on, copy its URLs and the Lovable prompt, see which gigs are on it. */
export function GigFeedCard() {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    fetchFeed()
      .then(({ feed, published }) => setState({ kind: "ready", feed, published }))
      .catch((err: unknown) =>
        setState(isGigsUnavailable(err) ? { kind: "unavailable" } : { kind: "error", message: err instanceof Error ? err.message : "Couldn't load the feed" })
      );
  }, []);

  const feed = state.kind === "ready" ? state.feed : null;
  const setFeed = (next: FeedSettings | null) => setState((s) => (s.kind === "ready" ? { ...s, feed: next } : s));

  return (
    <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-4")} style={cohesiveCardStyle()} aria-labelledby="gig-feed-title">
      <div className="flex items-start gap-2.5">
        <Rss className="mt-0.5 size-5 flex-shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <h2 id="gig-feed-title" className="text-sm font-semibold text-foreground">
            Public gigs feed
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Your public gigs on your DJ site and in your fans&rsquo; calendars. Only gigs you make public are in it.
          </p>
        </div>
        {feed && (
          <span className="flex-shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
            On
          </span>
        )}
      </div>

      {state.kind === "loading" && <Loader2 className="mx-auto my-2 size-5 animate-spin text-muted-foreground" aria-label="Loading the feed" />}
      {state.kind === "unavailable" && (
        <p className="flex items-start gap-2 text-sm text-muted-foreground" role="status">
          <DatabaseZap className="mt-0.5 size-4 flex-shrink-0 text-muted-foreground" />
          The public feed needs a database update that hasn&rsquo;t been applied to this site yet. Your gigs keep working.
        </p>
      )}
      {state.kind === "error" && <p className="text-sm text-red-400">{state.message}</p>}
      {state.kind === "ready" &&
        (feed ? <FeedOn feed={feed} published={state.published} onChange={setFeed} /> : <TurnOn onDone={setFeed} />)}
    </section>
  );
}

function TurnOn({ onDone }: { onDone: (feed: FeedSettings) => void }) {
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      onDone(await saveFeed({ title: title.trim() }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't turn the feed on");
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-end" aria-label="Turn on the public feed">
      <label className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-xs text-muted-foreground">Name on the feed</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. DJ KYN" maxLength={100} disabled={saving} className={FIELD_CLASS} />
      </label>
      <button type="submit" disabled={saving} className={ACCENT_BUTTON_CLASS}>
        {saving ? <Loader2 className="size-4 animate-spin" /> : <Rss className="size-4" />}
        Turn on feed
      </button>
      {error && <p className="text-sm text-red-400">{error}</p>}
    </form>
  );
}

function FeedOn({ feed, published, onChange }: { feed: FeedSettings; published: PublishedGig[]; onChange: (feed: FeedSettings | null) => void }) {
  const [title, setTitle] = useState(feed.title);
  const [confirm, setConfirm] = useState<"new-link" | "off" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<FeedSettings | null>) {
    setBusy(true);
    setError(null);
    try {
      onChange(await action());
      setConfirm(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't update the feed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => saveFeed({ title: title.trim() }));
        }}
      >
        <label className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">Name on the feed</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. DJ KYN" maxLength={100} disabled={busy} className={FIELD_CLASS} />
        </label>
        <button type="submit" disabled={busy || title.trim() === feed.title} className={SECONDARY_BUTTON_CLASS} style={cohesiveSurfaceStyle()}>
          Save name
        </button>
      </form>

      <ul className="flex flex-col gap-2">
        <FeedUrl label="For your site (JSON)" url={feed.json_url} />
        <FeedUrl label="Calendar to subscribe to (iCal)" url={feed.ical_url} />
      </ul>

      <div className="flex flex-wrap items-center gap-2">
        <CopyButton
          text={lovablePrompt({ jsonUrl: feed.json_url, icalUrl: feed.ical_url })}
          label="Copy Lovable prompt"
          className="border-[#a855f7]/40 bg-[#a855f7]/15 text-[#c084fc] hover:bg-[#a855f7]/25"
        />
        <a href={DJ_SITE_SYNC_DOC} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-[#c084fc]">
          <BookOpen className="size-3.5" />
          How to add it to your site
        </a>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className={EYEBROW_CLASS}>On the feed</h3>
        {published.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {published.map((gig) => (
              <li key={gig.gig_id}>
                <Link href={`/gigs/${gig.gig_id}`} className="flex items-center gap-2 text-sm text-foreground/90 hover:text-[#c084fc]">
                  <CalendarDays className="size-3.5 flex-shrink-0 text-muted-foreground" />
                  <span className="truncate">{gig.name}</span>
                  <span className="flex-shrink-0 text-xs text-muted-foreground">{formatGigDate(gig.gig_date) ?? "Date TBA"}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No public gigs yet. Open a gig and tick &ldquo;Show this gig on my public feed&rdquo;.</p>
        )}
      </div>

      <div className="flex flex-col gap-2 border-t border-border/60 pt-3">
        {confirm ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center" role="alert">
            <p className="flex-1 text-xs text-amber-300">
              {confirm === "new-link"
                ? "The old links stop working. Update your site and calendar subscriptions with the new ones."
                : "Your site and calendars stop getting your gigs. Which gigs are public is kept for next time."}
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setConfirm(null)} disabled={busy} className={SECONDARY_BUTTON_CLASS} style={cohesiveSurfaceStyle()}>
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(confirm === "new-link" ? () => saveFeed({ title: feed.title, new_link: true }) : () => deleteFeed().then(() => null))}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 text-sm font-semibold text-red-400 transition-colors hover:bg-red-500/25 disabled:opacity-60"
              >
                {busy && <Loader2 className="size-4 animate-spin" />}
                {confirm === "new-link" ? "Replace links" : "Turn off feed"}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setConfirm("new-link")} className={cn(SECONDARY_BUTTON_CLASS, "text-xs")} style={cohesiveSurfaceStyle()}>
              <RefreshCw className="size-3.5" />
              New links
            </button>
            <button
              type="button"
              onClick={() => setConfirm("off")}
              className={cn(SECONDARY_BUTTON_CLASS, "text-xs text-muted-foreground hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-400")}
              style={cohesiveSurfaceStyle()}
            >
              <Power className="size-3.5" />
              Turn off
            </button>
          </div>
        )}
        {error && <p className="text-sm text-red-400">{error}</p>}
      </div>
    </>
  );
}

function FeedUrl({ label, url }: { label: string; url: string }) {
  return (
    <li className={cn(COHESIVE_INNER_CARD_CLASS, "flex items-center gap-3 px-3 py-2.5")} style={cohesiveSurfaceStyle()}>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted-foreground">{label}</p>
        <a href={url} target="_blank" rel="noopener noreferrer" className="block truncate font-mono text-xs text-foreground/90 hover:text-[#c084fc]">
          {url}
        </a>
      </div>
      <CopyButton text={url} label="Copy" />
    </li>
  );
}
