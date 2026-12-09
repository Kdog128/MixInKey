"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, DatabaseZap, Loader2, Rss, Save } from "lucide-react";
import { deletePublication, fetchPublication, savePublication } from "@/lib/gig-feed/client";
import type { Publication } from "@/lib/gig-feed/model";
import { isGigsUnavailable } from "@/lib/gigs/client";
import { formatGigDate, formatGigTimes, localIsoDate, type Gig } from "@/lib/gigs/model";
import { ACCENT_BUTTON_CLASS, FIELD_CLASS, PAGE_SECTION_CARD_CLASS, cohesiveCardStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

interface Form {
  on: boolean;
  venue: string;
  show_times: boolean;
  flyer_url: string;
  tracklist_url: string;
}

const formFrom = (publication: Publication | null): Form => ({
  on: publication != null,
  venue: publication?.venue ?? "",
  show_times: publication?.show_times ?? true,
  flyer_url: publication?.flyer_url ?? "",
  tracklist_url: publication?.tracklist_url ?? "",
});

const same = (a: Form, b: Form) => (Object.keys(a) as (keyof Form)[]).every((key) => String(a[key]).trim() === String(b[key]).trim());

type State =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "error"; message: string }
  | { kind: "ready"; publication: Publication | null; feedOn: boolean; sharedTracklistUrl: string | null };

/** Whether the gig is on the public feed, and what the feed shows about it. */
export function GigPublicationCard({ gig }: { gig: Gig }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [form, setForm] = useState<Form>(formFrom(null));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchPublication(gig.id)
      .then(({ publication, feed_on, shared_tracklist_url }) => {
        setState({ kind: "ready", publication, feedOn: feed_on, sharedTracklistUrl: shared_tracklist_url });
        setForm(formFrom(publication));
      })
      .catch((err: unknown) =>
        setState(isGigsUnavailable(err) ? { kind: "unavailable" } : { kind: "error", message: err instanceof Error ? err.message : "Couldn't load the feed settings" })
      );
  }, [gig.id]);

  const ready = state.kind === "ready" ? state : null;
  const initial = formFrom(ready?.publication ?? null);
  const changed = ready != null && !same(form, initial);
  const past = (gig.gig_date != null && gig.gig_date < localIsoDate()) || gig.status === "played" || gig.status === "reviewed";

  const update = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setSaved(false);
    setError(null);
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setSaving(true);
    setError(null);
    try {
      let publication: Publication | null = null;
      if (form.on) {
        publication = await savePublication(gig.id, {
          venue: form.venue.trim() || null,
          show_times: form.show_times,
          flyer_url: form.flyer_url.trim() || null,
          tracklist_url: past ? form.tracklist_url.trim() || null : (ready.publication?.tracklist_url ?? null),
        });
      } else {
        await deletePublication(gig.id);
      }
      setState({ ...ready, publication });
      setForm(formFrom(publication));
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  }

  const times = form.show_times ? formatGigTimes({ ...gig, peak_time: null }) : null;
  const tracklist = past && (ready?.sharedTracklistUrl || form.tracklist_url.trim()) ? "Tracklist" : null;
  const preview = [formatGigDate(gig.gig_date) ?? "Date TBA", times, form.venue.trim() || null, form.flyer_url.trim() ? "Flyer" : null, tracklist]
    .filter(Boolean)
    .join(" · ");

  return (
    <form
      onSubmit={handleSubmit}
      className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-4")}
      style={cohesiveCardStyle()}
      aria-labelledby="gig-publication-title"
    >
      <div className="flex items-center gap-2.5">
        <Rss className="size-5 flex-shrink-0 text-[#a855f7]" />
        <h2 id="gig-publication-title" className="flex-1 text-sm font-semibold tracking-wide text-foreground">
          Public feed
        </h2>
        {ready && (
          <span
            className={cn(
              "rounded-full border px-2 py-0.5 text-[11px] font-semibold",
              ready.publication ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-border text-muted-foreground"
            )}
          >
            {ready.publication ? "On your feed" : "Private"}
          </span>
        )}
      </div>

      {state.kind === "loading" && <Loader2 className="mx-auto my-2 size-5 animate-spin text-muted-foreground" aria-label="Loading feed settings" />}
      {state.kind === "unavailable" && (
        <p className="flex items-start gap-2 text-sm text-muted-foreground" role="status">
          <DatabaseZap className="mt-0.5 size-4 flex-shrink-0 text-[#a855f7]" />
          The public feed needs a database update that hasn&rsquo;t been applied to this site yet.
        </p>
      )}
      {state.kind === "error" && <p className="text-sm text-red-400">{state.message}</p>}

      {ready && (
        <>
          <label className="flex items-center gap-2.5 text-sm text-foreground">
            <input type="checkbox" checked={form.on} onChange={(e) => update("on", e.target.checked)} className="size-4 accent-[#a855f7] [color-scheme:dark]" />
            Show this gig on my public feed
          </label>

          <fieldset disabled={!form.on || saving} className="flex flex-col gap-3 disabled:opacity-50">
            <div className="grid gap-3 sm:grid-cols-2">
              <Labeled label="Venue (public)" hint="Your venue notes stay private.">
                <input value={form.venue} onChange={(e) => update("venue", e.target.value)} maxLength={200} placeholder="e.g. The Blue Light, San Francisco" className={FIELD_CLASS} />
              </Labeled>
              <Labeled label="Flyer link">
                <input type="url" value={form.flyer_url} onChange={(e) => update("flyer_url", e.target.value)} placeholder="https://" className={FIELD_CLASS} />
              </Labeled>
            </div>
            <label className="flex items-center gap-2.5 text-sm text-foreground">
              <input type="checkbox" checked={form.show_times} onChange={(e) => update("show_times", e.target.checked)} className="size-4 accent-[#a855f7] [color-scheme:dark]" />
              Show set times
              <span className="text-xs text-muted-foreground">(off: the date only)</span>
            </label>
            {past && (
              <Labeled
                label="Tracklist link"
                hint={
                  ready.sharedTracklistUrl
                    ? "Your shared MixInKey tracklist is attached, so this link isn't used."
                    : "After the show: a 1001Tracklists, Mixcloud or SoundCloud link. A shared MixInKey tracklist replaces it automatically."
                }
              >
                <input
                  type="url"
                  value={form.tracklist_url}
                  onChange={(e) => update("tracklist_url", e.target.value)}
                  placeholder={ready.sharedTracklistUrl ?? "https://"}
                  className={FIELD_CLASS}
                />
              </Labeled>
            )}
          </fieldset>

          {form.on && (
            <p className="text-xs text-muted-foreground">
              <span className="text-foreground/80">Your site shows: </span>
              {gig.name} · {preview}
            </p>
          )}
          {!ready.feedOn && (
            <p className="text-xs text-amber-300">
              Your public feed is off.{" "}
              <Link href="/gigs" className="font-medium underline-offset-2 hover:underline">
                Turn it on from Gigs
              </Link>{" "}
              and public gigs show up on your site.
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3">
            {error && <p className="mr-auto text-sm text-red-400">{error}</p>}
            {saved && !changed && (
              <p className="mr-auto inline-flex items-center gap-1.5 text-sm text-emerald-400" role="status">
                <Check className="size-4" />
                Saved
              </p>
            )}
            <button type="submit" disabled={saving || !changed} className={ACCENT_BUTTON_CLASS}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              Save feed settings
            </button>
          </div>
        </>
      )}
    </form>
  );
}

function Labeled({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="text-[11px] leading-snug text-muted-foreground/70">{hint}</span>}
    </label>
  );
}
