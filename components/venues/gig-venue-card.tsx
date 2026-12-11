"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, DatabaseZap, FilePenLine, Loader2, MapPin, Settings2 } from "lucide-react";
import { VenueProfileSummary } from "@/components/venues/venue-profile-summary";
import { isGigsUnavailable } from "@/lib/gigs/client";
import type { Gig, UpdateGigInput } from "@/lib/gigs/model";
import { FIELD_CLASS, PAGE_SECTION_CARD_CLASS, SECONDARY_BUTTON_CLASS, SKELETON_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";
import { briefWithVenue, hasVenueOpening, venueBriefSentences } from "@/lib/venues/brief";
import { fetchGigVenue, setGigVenue } from "@/lib/venues/client";
import type { GigVenue } from "@/lib/venues/model";

type State = { kind: "loading" } | { kind: "unavailable" } | { kind: "error"; message: string } | { kind: "ready"; data: GigVenue };

/** The gig's venue: pick it (or manage the list), see what the room has taught, and start the brief from it. */
export function GigVenueCard({ gig, onChange }: { gig: Gig; onChange: (patch: UpdateGigInput) => Promise<void> }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pickId = useId();

  useEffect(() => {
    fetchGigVenue(gig.id)
      .then((data) => setState({ kind: "ready", data }))
      .catch((err: unknown) =>
        setState(isGigsUnavailable(err) ? { kind: "unavailable" } : { kind: "error", message: err instanceof Error ? err.message : "Couldn't load venues" })
      );
  }, [gig.id]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't update the venue");
    } finally {
      setBusy(false);
    }
  }

  const data = state.kind === "ready" ? state.data : null;
  const opening = data?.venue && data.profile ? venueBriefSentences(data.venue, data.profile) : null;
  const briefHasIt = opening != null && hasVenueOpening(gig.brief, opening);
  // Within the brief's 4,000 characters (a long venue profile is cut at a sentence); null when the brief is full.
  const withVenue = opening != null ? briefWithVenue(gig.brief, opening) : null;

  return (
    <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-4")} style={cohesiveCardStyle()} aria-labelledby="gig-venue-title">
      <div className="flex items-center gap-2.5">
        <MapPin className="size-5 flex-shrink-0 text-[#a855f7]" />
        <h2 id="gig-venue-title" className="text-sm font-semibold tracking-wide text-foreground">
          Venue
        </h2>
      </div>

      {state.kind === "loading" && <span className={cn(SKELETON_CLASS, "block h-[3.75rem]")} aria-label="Loading venues" />}
      {state.kind === "unavailable" && (
        <p className="flex items-start gap-2 text-sm text-muted-foreground" role="status">
          <DatabaseZap className="mt-0.5 size-4 flex-shrink-0 text-[#a855f7]" />
          Venues need a database update that hasn&rsquo;t been applied to this site yet.
        </p>
      )}
      {state.kind === "error" && <p className="text-sm text-red-400">{state.message}</p>}

      {data && (
        <>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={pickId} className="text-xs text-muted-foreground">
              Where you&rsquo;re playing
            </label>
            <div className="flex flex-wrap gap-2">
              <select
                id={pickId}
                value={data.venue?.id ?? ""}
                disabled={busy}
                onChange={(e) => void run(async () => setState({ kind: "ready", data: await setGigVenue(gig.id, e.target.value || null) }))}
                className={cn(FIELD_CLASS, "w-auto min-w-48 flex-1 [color-scheme:dark]")}
              >
                <option value="">No venue yet</option>
                {data.venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                    {v.residency ? " · residency" : ""}
                  </option>
                ))}
              </select>
              <Link href="/gigs/venues" className={cn(SECONDARY_BUTTON_CLASS, "flex-shrink-0")} style={cohesiveSurfaceStyle()}>
                <Settings2 className="size-4" />
                Manage venues
              </Link>
            </div>
          </div>

          {data.venue && data.profile && (
            <>
              <VenueProfileSummary profile={data.profile} learnedFrom={data.learned_from} />
              <div className="flex flex-wrap items-center gap-2">
                {briefHasIt ? (
                  <p className="inline-flex items-center gap-1.5 text-sm text-emerald-400" role="status">
                    <Check className="size-4" />
                    The brief starts from this venue
                  </p>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      withVenue ? void run(() => onChange({ brief: withVenue })) : setError("The brief is full: shorten it to add this venue.")
                    }
                    className={SECONDARY_BUTTON_CLASS}
                    style={cohesiveSurfaceStyle()}
                  >
                    {busy ? <Loader2 className="size-4 animate-spin" /> : <FilePenLine className="size-4" />}
                    {gig.brief.trim() ? "Add the venue to the brief" : "Start the brief from this venue"}
                  </button>
                )}
                <Link
                  href={`/gigs/venues/${data.venue.id}`}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#c084fc] hover:underline"
                >
                  Edit {data.venue.name}&rsquo;s profile
                  <ArrowRight className="size-3.5" />
                </Link>
              </div>
            </>
          )}
          {error && <p className="text-sm text-red-400">{error}</p>}
        </>
      )}
    </section>
  );
}
