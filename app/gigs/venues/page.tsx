"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronRight, Gauge, Loader2, MapPin, Music, Plus, Ticket } from "lucide-react";
import { GigsUnavailable } from "@/components/gigs/gigs-unavailable";
import { LabeledField } from "@/components/labeled-field";
import { PageHeader } from "@/components/page-header";
import { venueLine } from "@/components/venues/venue-detail";
import { GigsApiError, isGigsUnavailable } from "@/lib/gigs/client";
import { formatGigDate } from "@/lib/gigs/model";
import {
  ACCENT_BUTTON_CLASS,
  COHESIVE_INNER_CARD_CLASS,
  EYEBROW_CLASS,
  FIELD_CLASS,
  PAGE_CONTENT_CLASS,
  PAGE_SECTION_CARD_CLASS,
  SKELETON_CLASS,
  cohesiveCardStyle,
  cohesiveSurfaceStyle,
} from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";
import { createVenue, fetchVenues } from "@/lib/venues/client";
import type { VenueSummary } from "@/lib/venues/model";

export default function VenuesPage() {
  const [venues, setVenues] = useState<VenueSummary[] | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [unavailable, setUnavailable] = useState<GigsApiError | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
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
        <PageHeader icon="map-pin" title="Venues" />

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
                <ul className="flex flex-col gap-2" aria-label="Loading venues" aria-busy="true">
                  {[0, 1].map((i) => (
                    <li key={i} className={cn(COHESIVE_INNER_CARD_CLASS, "flex items-center gap-3 px-4 py-3.5")}>
                      <span className={cn(SKELETON_CLASS, "size-4 rounded-full")} />
                      <span className="flex flex-1 flex-col gap-2">
                        <span className={cn(SKELETON_CLASS, "h-4 w-40")} />
                        <span className={cn(SKELETON_CLASS, "h-3 w-64 max-w-full")} />
                      </span>
                    </li>
                  ))}
                </ul>
              ) : error ? (
                <p className="text-sm text-red-400">{error}</p>
              ) : active.length === 0 && !showArchived ? (
                <p className="text-sm text-muted-foreground">No venues yet. Add the rooms you play above, then pick one on a gig&rsquo;s page.</p>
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

function VenueRow({ venue }: { venue: VenueSummary }) {
  const details = [venueLine(venue), venue.archived ? "Archived" : null].filter(Boolean).join(" · ");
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
      <MapPin className="size-4 flex-shrink-0 self-start mt-0.5 text-muted-foreground group-hover:text-[#c084fc]" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-foreground group-hover:text-[#c084fc]">{venue.name}</p>
        {details && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{details}</p>}
        <VenueStats stats={venue.stats} />
      </div>
      <ChevronRight className="size-4 flex-shrink-0 text-muted-foreground/60 group-hover:text-[#c084fc]" aria-hidden="true" />
    </Link>
  );
}

const shortDate = (iso: string) => formatGigDate(iso)?.replace(/, \d{4}$/, "") ?? iso;

/**
 * What the room has seen, each fact when known: last and next gig, gig count,
 * peak tempo, top genres. A new room says how it starts learning; a room
 * with gigs but no reviewed one says where tempo and genres come from.
 */
function VenueStats({ stats }: { stats: VenueSummary["stats"] }) {
  const profileKnown = stats.peak_bpm != null || stats.genres.length > 0;
  const facts = [
    stats.last_gig_date && { icon: CalendarDays, label: "Last gig", value: shortDate(stats.last_gig_date) },
    stats.next_gig_date && { icon: CalendarDays, label: "Next gig", value: shortDate(stats.next_gig_date) },
    stats.gigs > 0 && { icon: Ticket, label: null, value: `${stats.gigs} ${stats.gigs === 1 ? "gig" : "gigs"}` },
    stats.peak_bpm && { icon: Gauge, label: "Peak", value: `${stats.peak_bpm.min}–${stats.peak_bpm.max} BPM` },
    stats.genres.length > 0 && { icon: Music, label: "Genres", value: stats.genres.join(", ") },
  ].filter((fact) => !!fact);

  if (stats.gigs === 0 && !profileKnown) {
    return <p className="mt-2 text-xs text-muted-foreground/80">No gigs here yet. Pick it on a gig&rsquo;s page and it starts learning the room.</p>;
  }
  return (
    <>
      <dl className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        {facts.map(({ icon: Icon, label, value }) => (
          <div key={label ?? value} className="flex min-w-0 items-center gap-1.5">
            <dt className="flex flex-shrink-0 items-center gap-1.5 text-muted-foreground">
              <Icon className="size-3.5" aria-hidden="true" />
              {label ?? <span className="sr-only">Gigs</span>}
            </dt>
            <dd className="truncate text-foreground/90">{value}</dd>
          </div>
        ))}
      </dl>
      {!profileKnown && <p className="mt-1 text-xs text-muted-foreground/70">Tempo and genres show once a gig here is reviewed.</p>}
    </>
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
