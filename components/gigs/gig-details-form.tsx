"use client";

import { useState } from "react";
import { Check, Loader2, Save } from "lucide-react";
import type { Gig, UpdateGigInput } from "@/lib/gigs/model";
import {
  ACCENT_BUTTON_CLASS,
  FIELD_CLASS,
  PAGE_SECTION_CARD_CLASS,
  cohesiveCardStyle,
} from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const FIELDS = ["name", "gig_date", "start_time", "peak_time", "end_time", "venue_notes", "vibe_notes", "brief"] as const;
type Field = (typeof FIELDS)[number];
type Form = Record<Field, string>;

/** Fields that are cleared to null rather than to an empty string. */
const NULLABLE = new Set<Field>(["gig_date", "start_time", "peak_time", "end_time"]);

const formFrom = (gig: Gig): Form =>
  Object.fromEntries(FIELDS.map((field) => [field, gig[field] ?? ""])) as Form;

/**
 * Name, date, times and notes for a gig. Saves only the fields that differ
 * from the `gig` prop; once the parent passes the saved gig back, nothing
 * differs and "Saved" shows. A brief changed elsewhere (the venue card adds
 * the venue to it) replaces the brief here unless it's been edited, and
 * leaves the other unsaved fields alone.
 */
export function GigDetailsForm({ gig, onSave }: { gig: Gig; onSave: (patch: UpdateGigInput) => Promise<void> }) {
  const initial = formFrom(gig);
  const [form, setForm] = useState(initial);
  const [briefFrom, setBriefFrom] = useState(gig.brief);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const changed = FIELDS.filter((field) => form[field].trim() !== initial[field].trim());

  if (gig.brief !== briefFrom) {
    setBriefFrom(gig.brief);
    if (form.brief.trim() === briefFrom.trim()) setForm((current) => ({ ...current, brief: gig.brief }));
  }

  const set = (field: Field) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm((current) => ({ ...current, [field]: e.target.value }));
    setError(null);
    setSaved(false);
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      setError("Give the gig a name");
      return;
    }
    const patch = Object.fromEntries(
      changed.map((field) => [field, NULLABLE.has(field) && !form[field] ? null : form[field].trim()])
    ) as UpdateGigInput;
    setSaving(true);
    try {
      await onSave(patch);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the gig");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-4")}
      style={cohesiveCardStyle()}
      aria-labelledby="gig-details-title"
    >
      <h2 id="gig-details-title" className="text-sm font-semibold tracking-wide text-foreground">
        Details
      </h2>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
        <Labeled label="Name">
          <input value={form.name} onChange={set("name")} maxLength={200} className={FIELD_CLASS} />
        </Labeled>
        <Labeled label="Date">
          <input type="date" value={form.gig_date} onChange={set("gig_date")} className={cn(FIELD_CLASS, "[color-scheme:dark]")} />
        </Labeled>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Labeled label="Start">
          <input type="time" value={form.start_time} onChange={set("start_time")} className={cn(FIELD_CLASS, "[color-scheme:dark]")} />
        </Labeled>
        <Labeled label="Peak">
          <input type="time" value={form.peak_time} onChange={set("peak_time")} className={cn(FIELD_CLASS, "[color-scheme:dark]")} />
        </Labeled>
        <Labeled label="End">
          <input type="time" value={form.end_time} onChange={set("end_time")} className={cn(FIELD_CLASS, "[color-scheme:dark]")} />
        </Labeled>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Labeled label="Venue notes">
          <textarea
            value={form.venue_notes}
            onChange={set("venue_notes")}
            rows={3}
            maxLength={2000}
            placeholder="Room, booth, sound system, set times"
            className={cn(FIELD_CLASS, "resize-y")}
          />
        </Labeled>
        <Labeled label="Vibe notes">
          <textarea
            value={form.vibe_notes}
            onChange={set("vibe_notes")}
            rows={3}
            maxLength={2000}
            placeholder="Crowd, energy, what's worked before"
            className={cn(FIELD_CLASS, "resize-y")}
          />
        </Labeled>
      </div>

      <Labeled label="Brief" hint="Describe the night in plain English: room, crowd, vibe, tracks you already want.">
        <textarea
          value={form.brief}
          onChange={set("brief")}
          rows={4}
          maxLength={4000}
          placeholder="Warehouse party, 300 people, 23:00–03:00. Start deep and rolling, peak with garage…"
          className={cn(FIELD_CLASS, "resize-y")}
        />
      </Labeled>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {error && <p className="mr-auto text-sm text-red-400">{error}</p>}
        {saved && changed.length === 0 && (
          <p className="mr-auto inline-flex items-center gap-1.5 text-sm text-emerald-400" role="status">
            <Check className="size-4" />
            Saved
          </p>
        )}
        <button type="submit" disabled={saving || changed.length === 0} className={ACCENT_BUTTON_CLASS}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          Save changes
        </button>
      </div>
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
