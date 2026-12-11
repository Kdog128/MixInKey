"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Archive, ArchiveRestore, CalendarDays, Check, Gauge, Loader2, Save } from "lucide-react";
import { GigsUnavailable } from "@/components/gigs/gigs-unavailable";
import { LabeledField } from "@/components/labeled-field";
import { PageHeader } from "@/components/page-header";
import { VenueFitTracks } from "@/components/venues/venue-fit-tracks";
import { VenueProfileSummary } from "@/components/venues/venue-profile-summary";
import { CYCLE_STAGES } from "@/lib/cycle";
import { GigsApiError, isGigsUnavailable } from "@/lib/gigs/client";
import { formatGigDate } from "@/lib/gigs/model";
import {
  ACCENT_BUTTON_CLASS,
  COHESIVE_INNER_CARD_CLASS,
  FIELD_CLASS,
  PAGE_CONTENT_CLASS,
  PAGE_SECTION_CARD_CLASS,
  SECONDARY_BUTTON_CLASS,
  SKELETON_CLASS,
  cohesiveCardStyle,
  cohesiveSurfaceStyle,
} from "@/lib/ui-surfaces";
import { useDocumentTitle } from "@/lib/use-document-title";
import { cn } from "@/lib/utils";
import { fetchVenue, updateVenue } from "@/lib/venues/client";
import type { UpdateVenueInput, Venue, VenueDetail as Detail } from "@/lib/venues/model";

type LoadState = { kind: "loading" } | { kind: "ready" } | { kind: "missing" } | { kind: "unavailable"; error: GigsApiError } | { kind: "error"; message: string };

export function venueLine(venue: Venue): string {
  return [
    venue.residency ? "Residency" : null,
    venue.city,
    venue.room_size ? `room of about ${venue.room_size}` : null,
    venue.usual_start && venue.usual_end ? `usually ${venue.usual_start}–${venue.usual_end}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

const VENUES_CRUMB = [{ href: "/gigs/venues", label: "Venues" }];

/**
 * A venue: what its reviewed gigs taught, the DJ's read of the room, its
 * details, its gigs, tracks that fit. The header and section outlines render
 * at once; the venue fills them in.
 */
export function VenueDetail({ id }: { id: string }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [load, setLoad] = useState<LoadState>({ kind: "loading" });

  useEffect(() => {
    fetchVenue(id)
      .then((next) => {
        setDetail(next);
        setLoad({ kind: "ready" });
      })
      .catch((err: unknown) => {
        if (isGigsUnavailable(err)) setLoad({ kind: "unavailable", error: err });
        else if (err instanceof GigsApiError && err.status === 404) setLoad({ kind: "missing" });
        else setLoad({ kind: "error", message: err instanceof Error ? err.message : "Couldn't load the venue" });
      });
  }, [id]);

  useDocumentTitle(detail?.venue.name);

  async function save(patch: UpdateVenueInput) {
    await updateVenue(id, patch);
    setDetail(await fetchVenue(id));
  }

  const venue = load.kind === "ready" ? detail?.venue : undefined;

  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "gap-4")}>
        <PageHeader
          icon="map-pin"
          breadcrumbs={VENUES_CRUMB}
          {...headerFor(load, venue)}
          titleExtra={venue?.archived && <span className="flex-shrink-0 rounded-full border border-amber-400/40 bg-amber-400/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">Archived</span>}
        />

        {load.kind === "loading" && <VenueSkeleton />}
        {load.kind === "unavailable" && <GigsUnavailable error={load.error} />}

        {load.kind === "ready" && detail && (
          <>
            <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3")} style={cohesiveCardStyle()} aria-labelledby="venue-profile-title">
              <RoomHeading />
              <VenueProfileSummary profile={detail.profile} learnedFrom={detail.learned.gigs} />
              {detail.learned.gigs === 0 && (
                <p className="text-xs text-muted-foreground">
                  After a gig here is reviewed, its perform log and crowd reactions fill in the peak, the tempo, what landed and what got iced.
                </p>
              )}
            </section>
            {/* Not keyed on updated_at: remounting after a save would drop its "Saved" and the other form's unsaved edits. */}
            <ReadOfTheRoom detail={detail} onSave={save} />
            <VenueFitTracks profile={detail.profile} />
            <GigsHere gigs={detail.gigs} />
            <VenueDetailsForm venue={detail.venue} onSave={save} />
          </>
        )}
      </div>
    </main>
  );
}

/** The header says what loaded: the venue and its details, why it didn't, or placeholder bars while it loads. */
function headerFor(load: LoadState, venue: Venue | undefined): { title: string | null; meta?: string | null } {
  if (venue) return { title: venue.name, meta: venueLine(venue) || "Add its city, room size and usual times under Details." };
  if (load.kind === "missing") return { title: "Venue not found", meta: "It may belong to another browser." };
  if (load.kind === "error") return { title: "Couldn't load the venue", meta: load.message };
  if (load.kind === "unavailable") return { title: "Venue" };
  return { title: null, meta: null };
}

function RoomHeading() {
  return (
    <div className="flex items-center gap-2.5">
      <Gauge className="size-5 flex-shrink-0 text-[#a855f7]" />
      <h2 id="venue-profile-title" className="text-sm font-semibold tracking-wide text-foreground">
        The room
      </h2>
    </div>
  );
}

/** The page's outline while the venue loads: the room's card and the form below it, as placeholder bars. */
function VenueSkeleton() {
  const bar = (width: string) => <span className={cn(SKELETON_CLASS, "block h-3.5", width)} />;
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading venue">
      <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3")} style={cohesiveCardStyle()}>
        <RoomHeading />
        {bar("w-32")}
        {bar("w-56")}
        {bar("w-48")}
        {bar("w-64")}
      </section>
      <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3")} style={cohesiveCardStyle()}>
        <h2 className="text-sm font-semibold tracking-wide text-foreground">Your read of the room</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[15rem_minmax(0,1fr)]">
          <span className={cn(SKELETON_CLASS, "h-9")} />
          <span className={cn(SKELETON_CLASS, "h-9")} />
        </div>
      </section>
    </div>
  );
}

function useSave(onSave: (patch: UpdateVenueInput) => Promise<void>) {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(patch: UpdateVenueInput) {
    setSaving(true);
    setError(null);
    try {
      await onSave(patch);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  }
  return { saving, saved, error, run };
}

function SaveRow({ saving, saved, error, disabled, label }: { saving: boolean; saved: boolean; error: string | null; disabled: boolean; label: string }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-3">
      {error && <p className="mr-auto text-sm text-red-400">{error}</p>}
      {saved && disabled && (
        <p className="mr-auto inline-flex items-center gap-1.5 text-sm text-emerald-400" role="status">
          <Check className="size-4" />
          Saved
        </p>
      )}
      <button type="submit" disabled={saving || disabled} className={ACCENT_BUTTON_CLASS}>
        {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
        {label}
      </button>
    </div>
  );
}

/** The DJ's overrides: each field set here wins over what reviewed gigs taught. */
function ReadOfTheRoom({ detail, onSave }: { detail: Detail; onSave: (patch: UpdateVenueInput) => Promise<void> }) {
  const { profile } = detail.venue;
  const learned = detail.learned;
  const initial = {
    min: profile.peak_bpm_min?.toString() ?? "",
    max: profile.peak_bpm_max?.toString() ?? "",
    genres: (profile.genres ?? []).join(", "),
    works: profile.works ?? "",
    avoid: profile.avoid ?? "",
  };
  const [form, setForm] = useState(initial);
  const { saving, saved, error, run } = useSave(onSave);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const bpm = (value: string) => (value.trim() ? Number(value) : null);
  const toProfile = (f: typeof form) => ({
    peak_bpm_min: bpm(f.min),
    peak_bpm_max: bpm(f.max),
    genres: f.genres.split(",").map((g) => g.trim()).filter(Boolean),
    works: f.works.trim(),
    avoid: f.avoid.trim(),
  });
  // Compares what would be saved, so "house,garage" matches the stored "house, garage" once it's saved.
  const changed = JSON.stringify(toProfile(form)) !== JSON.stringify(toProfile(initial));

  return (
    <form
      className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-4")}
      style={cohesiveCardStyle()}
      aria-labelledby="venue-read-title"
      onSubmit={(e) => {
        e.preventDefault();
        void run({ profile: toProfile(form) });
      }}
    >
      <div>
        <h2 id="venue-read-title" className="text-sm font-semibold tracking-wide text-foreground">
          Your read of the room
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">Anything you set here wins over what reviewed gigs taught. Briefs and recommendations use it.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[15rem_minmax(0,1fr)]">
        <fieldset className="min-w-0">
          <legend className="mb-1.5 text-xs text-muted-foreground">Peak BPM</legend>
          <div className="flex items-center gap-2">
            <input aria-label="Peak BPM from" type="number" inputMode="numeric" min={40} max={250} value={form.min} onChange={set("min")} placeholder={learned.peak_bpm?.min.toString() ?? "e.g. 124"} className={cn(FIELD_CLASS, "tabular-nums")} />
            <span className="flex-shrink-0 text-sm text-muted-foreground" aria-hidden="true">
              –
            </span>
            <input aria-label="Peak BPM to" type="number" inputMode="numeric" min={40} max={250} value={form.max} onChange={set("max")} placeholder={learned.peak_bpm?.max.toString() ?? "e.g. 128"} className={cn(FIELD_CLASS, "tabular-nums")} />
          </div>
        </fieldset>
        <LabeledField label="Genres that work" hint="Comma-separated.">
          <input value={form.genres} onChange={set("genres")} placeholder={learned.genres.map((g) => g.name).join(", ") || "e.g. UK garage, house"} className={FIELD_CLASS} />
        </LabeledField>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <LabeledField label="What works">
          <textarea value={form.works} onChange={set("works")} rows={2} maxLength={1000} placeholder="e.g. Vocal garage after midnight" className={cn(FIELD_CLASS, "resize-y")} />
        </LabeledField>
        <LabeledField label="Avoid">
          <textarea value={form.avoid} onChange={set("avoid")} rows={2} maxLength={1000} placeholder="e.g. Anything over 132 BPM" className={cn(FIELD_CLASS, "resize-y")} />
        </LabeledField>
      </div>
      <SaveRow saving={saving} saved={saved} error={error} disabled={!changed} label="Save read" />
    </form>
  );
}

function GigsHere({ gigs }: { gigs: Detail["gigs"] }) {
  return (
    <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3")} style={cohesiveCardStyle()} aria-labelledby="venue-gigs-title">
      <div className="flex items-center gap-2.5">
        <CalendarDays className="size-5 flex-shrink-0 text-[#a855f7]" />
        <h2 id="venue-gigs-title" className="text-sm font-semibold tracking-wide text-foreground">
          Gigs here
        </h2>
      </div>
      {gigs.length === 0 ? (
        <p className="text-sm text-muted-foreground">No gigs here yet. Pick this venue on a gig&rsquo;s page.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {gigs.map((gig) => (
            <li key={gig.id}>
              <Link
                href={`/gigs/${gig.id}`}
                className={cn(COHESIVE_INNER_CARD_CLASS, "flex flex-col gap-0.5 px-3 py-2.5 transition-colors hover:border-[#a855f7]/40 sm:flex-row sm:items-center sm:gap-3")}
                style={cohesiveSurfaceStyle()}
              >
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{gig.name}</span>
                <span className="flex-shrink-0 text-xs text-muted-foreground">
                  {formatGigDate(gig.gig_date) ?? "No date"} · {CYCLE_STAGES.find((s) => s.status === gig.status)?.label}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function VenueDetailsForm({ venue, onSave }: { venue: Venue; onSave: (patch: UpdateVenueInput) => Promise<void> }) {
  const initial = {
    name: venue.name,
    city: venue.city ?? "",
    room_size: venue.room_size?.toString() ?? "",
    typical_crowd: venue.typical_crowd,
    usual_start: venue.usual_start ?? "",
    usual_end: venue.usual_end ?? "",
  };
  const [form, setForm] = useState(initial);
  const [residency, setResidency] = useState(venue.residency);
  const { saving, saved, error, run } = useSave(onSave);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const toDetails = (f: typeof form) => ({
    name: f.name.trim(),
    city: f.city.trim() || null,
    room_size: f.room_size.trim() ? Number(f.room_size) : null,
    typical_crowd: f.typical_crowd.trim(),
    usual_start: f.usual_start || null,
    usual_end: f.usual_end || null,
  });
  // Compares what would be saved, so "090" matches the stored 90 once it's saved.
  const changed = residency !== venue.residency || JSON.stringify(toDetails(form)) !== JSON.stringify(toDetails(initial));

  return (
    <form
      className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-4")}
      style={cohesiveCardStyle()}
      aria-labelledby="venue-details-title"
      onSubmit={(e) => {
        e.preventDefault();
        if (!form.name.trim()) return;
        void run({ ...toDetails(form), residency });
      }}
    >
      <h2 id="venue-details-title" className="text-sm font-semibold tracking-wide text-foreground">
        Details
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_8rem]">
        <div className="col-span-2 sm:col-span-1">
          <LabeledField label="Name">
            <input value={form.name} onChange={set("name")} maxLength={200} className={FIELD_CLASS} />
          </LabeledField>
        </div>
        <LabeledField label="City">
          <input value={form.city} onChange={set("city")} maxLength={100} placeholder="e.g. San Francisco" className={FIELD_CLASS} />
        </LabeledField>
        <LabeledField label="Room size">
          <input type="number" inputMode="numeric" min={1} value={form.room_size} onChange={set("room_size")} placeholder="people" className={FIELD_CLASS} />
        </LabeledField>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1fr)_9rem_9rem]">
        <div className="col-span-2 sm:col-span-1">
          <LabeledField label="Typical crowd">
            <input value={form.typical_crowd} onChange={set("typical_crowd")} maxLength={2000} placeholder="Who comes, and what they came for" className={FIELD_CLASS} />
          </LabeledField>
        </div>
        <LabeledField label="Usual start">
          <input type="time" value={form.usual_start} onChange={set("usual_start")} className={cn(FIELD_CLASS, "[color-scheme:dark]")} />
        </LabeledField>
        <LabeledField label="Usual end">
          <input type="time" value={form.usual_end} onChange={set("usual_end")} className={cn(FIELD_CLASS, "[color-scheme:dark]")} />
        </LabeledField>
      </div>
      <label className="flex items-center gap-2.5 text-sm text-foreground">
        <input type="checkbox" checked={residency} onChange={(e) => setResidency(e.target.checked)} className="size-4 accent-[#a855f7] [color-scheme:dark]" />
        Residency
      </label>
      {venue.archived && <p className="text-xs text-amber-300">Archived: hidden from venue lists. Its gigs keep it.</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void run({ archived: !venue.archived })}
          disabled={saving}
          className={cn(SECONDARY_BUTTON_CLASS, "text-muted-foreground")}
          style={cohesiveSurfaceStyle()}
        >
          {venue.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
          {venue.archived ? "Restore venue" : "Archive venue"}
        </button>
        <div className="flex-1">
          <SaveRow saving={saving} saved={saved} error={error} disabled={!changed} label="Save details" />
        </div>
      </div>
    </form>
  );
}
