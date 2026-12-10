"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, MapPin, Plus } from "lucide-react";
import { GigsUnavailable } from "@/components/gigs/gigs-unavailable";
import { LabeledField } from "@/components/labeled-field";
import { PageHeader } from "@/components/page-header";
import { venueLine } from "@/components/venues/venue-detail";
import { GigsApiError, isGigsUnavailable } from "@/lib/gigs/client";
import {
  ACCENT_BUTTON_CLASS,
  COHESIVE_INNER_CARD_CLASS,
  EYEBROW_CLASS,
  FIELD_CLASS,
  PAGE_CONTENT_CLASS,
  PAGE_SECTION_CARD_CLASS,
  cohesiveCardStyle,
  cohesiveSurfaceStyle,
} from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";
import { createVenue, fetchVenues } from "@/lib/venues/client";
import type { Venue } from "@/lib/venues/model";

export default function VenuesPage() {
  const [venues, setVenues] = useState<Venue[] | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [unavailable, setUnavailable] = useState<GigsApiError | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Venues | MixInKey";
    fetchVenues({ archived: true })
      .then(setVenues)
      .catch((err: unknown) => {
        if (isGigsUnavailable(err)) setUnavailable(err);
        else setError(err instanceof Error ? err.message : "Couldn't load your venues");
        setVenues([]);
      });
  }, []);

  const active = venues?.filter((v) => !v.archived) ?? [];
  const archived = venues?.filter((v) => v.archived) ?? [];

  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "gap-4")}>
        <Link href="/gigs" className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-[#c084fc]">
          <ArrowLeft className="size-3.5" />
          All gigs
        </Link>
        <PageHeader icon="map-pin" title="Venues" description="Every room you play, and what it has taught you. Briefs and recommendations start from here." />

        {unavailable ? (
          <GigsUnavailable error={unavailable} />
        ) : (
          <>
            <NewVenueForm />
            <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3")} style={cohesiveCardStyle()} aria-labelledby="venues-title">
              <h2 id="venues-title" className={EYEBROW_CLASS}>
                Your venues
              </h2>
              {venues == null ? (
                <Loader2 className="mx-auto my-6 size-5 animate-spin text-muted-foreground" aria-label="Loading venues" />
              ) : error ? (
                <p className="text-sm text-red-400">{error}</p>
              ) : (
                <ul aria-labelledby="venues-title" className="flex flex-col gap-2">
                  {[...active, ...(showArchived ? archived : [])].map((venue) => (
                    <li key={venue.id}>
                      <VenueRow venue={venue} />
                    </li>
                  ))}
                </ul>
              )}
              {archived.length > 0 && (
                <button type="button" onClick={() => setShowArchived((v) => !v)} className="w-fit text-xs font-medium text-muted-foreground hover:text-[#c084fc]">
                  {showArchived ? "Hide archived" : `Show archived (${archived.length})`}
                </button>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}

function VenueRow({ venue }: { venue: Venue }) {
  return (
    <Link
      href={`/gigs/venues/${venue.id}`}
      className={cn(
        COHESIVE_INNER_CARD_CLASS,
        "group flex items-center gap-3 px-4 py-3 transition-colors",
        "hover:border-[#a855f7]/40 focus-visible:border-[#a855f7]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/30",
        venue.archived && "opacity-60"
      )}
      style={cohesiveSurfaceStyle()}
    >
      <MapPin className="size-4 flex-shrink-0 text-muted-foreground group-hover:text-[#c084fc]" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-foreground group-hover:text-[#c084fc]">{venue.name}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{[venueLine(venue), venue.archived ? "Archived" : null].filter(Boolean).join(" · ") || "Add details"}</p>
      </div>
    </Link>
  );
}

function NewVenueForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Give the venue a name");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const venue = await createVenue({ name: name.trim(), city: city.trim() || null });
      router.push(`/gigs/venues/${venue.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't add the venue");
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3")} style={cohesiveCardStyle()} aria-labelledby="new-venue-title">
      <h2 id="new-venue-title" className="text-sm font-semibold tracking-wide text-foreground">
        New venue
      </h2>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <LabeledField label="Name">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Warehouse 9" maxLength={200} disabled={saving} className={FIELD_CLASS} />
          </LabeledField>
        </div>
        <div className="sm:w-48">
          <LabeledField label="City (optional)">
            <input value={city} onChange={(e) => setCity(e.target.value)} maxLength={100} disabled={saving} className={FIELD_CLASS} />
          </LabeledField>
        </div>
        <button type="submit" disabled={saving} className={ACCENT_BUTTON_CLASS}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
          Add venue
        </button>
      </div>
      {error && <p className="text-sm text-red-400">{error}</p>}
    </form>
  );
}
