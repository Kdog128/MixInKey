"use client";

/**
 * The gig page's stage tabs (`app/gigs/[id]/(tabs)/`), each reading the open
 * gig from `useGigPage()`: Dig (its pool, bench and party playlist, plus the
 * gig's details, venue, public listing and delete), Plan (build a set from
 * the pool, the linked set), Prep (the checklist, exports and the gig's
 * mashup ideas) and Perform (into the `/perform` launcher with the gig's set).
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, AudioLines, Loader2, Trash2 } from "lucide-react";
import { DigSection } from "@/components/dig/dig-section";
import { GigPublicationCard } from "@/components/gig-feed/gig-publication-card";
import { useGigPage } from "@/components/gigs/gig-detail";
import { GigDetailsForm } from "@/components/gigs/gig-details-form";
import { GigSetCard } from "@/components/gigs/gig-set-card";
import { GigMashupIdeasCard } from "@/components/mashups/mashup-ideas";
import { PartySection } from "@/components/party/party-section";
import { GigPlanCard } from "@/components/plan/gig-plan-card";
import { PrepSection } from "@/components/prep/prep-section";
import { GigVenueCard } from "@/components/venues/gig-venue-card";
import { deleteGig } from "@/lib/gigs/client";
import type { Gig } from "@/lib/gigs/model";
import { performHref } from "@/lib/perform-pick";
import {
  ACCENT_BUTTON_CLASS,
  COHESIVE_CARD_CLASS,
  PAGE_SECTION_CARD_CLASS,
  SECONDARY_BUTTON_CLASS,
  cohesiveCardStyle,
  cohesiveSurfaceStyle,
} from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export function GigDigTab() {
  const { gig, dig, digError, stale, busy, highlight, react, lock, promote, move, sort, research, refresh, save } = useGigPage();
  return (
    <>
      <DigSection
        gig={gig}
        dig={dig}
        digError={digError}
        stale={stale}
        actions={{ busy, highlight, react, lock, promote, move, sort }}
        onResearch={() => void research()}
      />
      <PartySection gigId={gig.id} onPoolChanged={() => void refresh()} />
      {/* Keyed on the brief, so a brief started from the venue shows in the form. */}
      <GigDetailsForm key={gig.brief} gig={gig} onSave={save} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <GigVenueCard gig={gig} onChange={save} />
        <GigPublicationCard gig={gig} />
      </div>
      <DeleteGig gig={gig} />
    </>
  );
}

export function GigPlanTab() {
  const { gig, dig, refresh, save } = useGigPage();
  return (
    <>
      {dig && <GigPlanCard gig={gig} pool={dig.pool} onImported={() => void refresh()} />}
      <GigSetCard gig={gig} onChange={save} />
    </>
  );
}

export function GigPrepTab() {
  const { gig, dig, refresh, save } = useGigPage();
  return (
    <>
      <PrepSection gig={gig} pool={dig?.pool ?? null} onSave={save} onDigChanged={() => void refresh()} />
      <GigMashupIdeasCard gigId={gig.id} />
    </>
  );
}

export function GigPerformTab() {
  const { gig } = useGigPage();
  const set = gig.sets[0];
  return (
    <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-4")} style={cohesiveCardStyle()} aria-labelledby="gig-perform-title">
      <div className="flex items-start gap-2.5">
        <AudioLines className="mt-0.5 size-5 flex-shrink-0 text-[#a855f7]" />
        <div className="min-w-0 flex-1">
          <h2 id="gig-perform-title" className="text-sm font-semibold tracking-wide text-foreground">
            Perform
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {set
              ? `Play “${set.name}” (${set.track_count} ${set.track_count === 1 ? "track" : "tracks"}): connect your controller and now playing follows your decks, full screen in the booth or in Chill mode.`
              : "Link a set in the Plan tab, then play it from here."}
          </p>
        </div>
      </div>
      {set && (
        <Link href={performHref({ kind: "gig", id: gig.id })} className={cn(ACCENT_BUTTON_CLASS, "w-fit")}>
          Perform this set
          <ArrowRight className="size-4" />
        </Link>
      )}
    </section>
  );
}

function DeleteGig({ gig }: { gig: Gig }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!confirming) return;
    const onKeyDown = (e: KeyboardEvent) => e.key === "Escape" && !deleting && setConfirming(false);
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [confirming, deleting]);

  async function handleDelete() {
    setDeleting(true);
    setError(null);
    try {
      await deleteGig(gig.id);
      router.push("/gigs");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't delete the gig");
      setDeleting(false);
    }
  }

  return (
    <div className="flex justify-end">
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className={cn(SECONDARY_BUTTON_CLASS, "text-muted-foreground hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-400")}
        style={cohesiveSurfaceStyle()}
      >
        <Trash2 className="size-4" />
        Delete gig
      </button>

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="delete-gig-title">
          <button
            type="button"
            aria-label="Close dialog"
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => !deleting && setConfirming(false)}
          />
          <div className={cn("relative w-full max-w-sm p-6 shadow-2xl", COHESIVE_CARD_CLASS)} style={cohesiveCardStyle()}>
            <h2 id="delete-gig-title" className="text-lg font-semibold text-foreground">
              Delete this gig?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              &ldquo;{gig.name}&rdquo; and its notes will be deleted. Its saved set stays in your saved sets.
            </p>
            {error && <p className="mt-2 text-sm text-red-400">{error}</p>}
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                autoFocus
                onClick={() => setConfirming(false)}
                disabled={deleting}
                className={cn(SECONDARY_BUTTON_CLASS, "rounded-xl px-4 py-2.5")}
                style={cohesiveSurfaceStyle()}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                disabled={deleting}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-500/40 bg-red-500/15 px-4 py-2.5 text-sm font-semibold text-red-400 transition-colors hover:bg-red-500/25 disabled:opacity-60"
              >
                {deleting && <Loader2 className="size-4 animate-spin" />}
                Delete gig
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
