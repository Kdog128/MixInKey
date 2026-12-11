"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import { CycleIndicator } from "@/components/cycle-indicator";
import { DigSection } from "@/components/dig/dig-section";
import { useGigDig } from "@/components/dig/use-gig-dig";
import { GigPublicationCard } from "@/components/gig-feed/gig-publication-card";
import { GigMashupIdeasCard } from "@/components/mashups/mashup-ideas";
import { GigVenueCard } from "@/components/venues/gig-venue-card";
import { GigDetailsForm } from "@/components/gigs/gig-details-form";
import { GigSetCard } from "@/components/gigs/gig-set-card";
import { GigPlanCard } from "@/components/plan/gig-plan-card";
import { PartySection } from "@/components/party/party-section";
import { PrepSection } from "@/components/prep/prep-section";
import { GigsUnavailable } from "@/components/gigs/gigs-unavailable";
import { PageHeader } from "@/components/page-header";
import { CYCLE_STAGES, type GigStatus } from "@/lib/cycle";
import { deleteGig, updateGig } from "@/lib/gigs/client";
import { formatGigDate, formatGigTimes, type Gig, type UpdateGigInput } from "@/lib/gigs/model";
import {
  COHESIVE_CARD_CLASS,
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

const NEXT_STEP: Record<GigStatus, string> = {
  digging: "Link a saved set below and the gig moves to Plan.",
  planned: "The set is linked. Get it ready for the decks in Prep below, then open it in Perform.",
  prepped: "Ready for the decks. Open the set in Perform.",
  played: "Played. Set the stage to Review once you've looked back on the night.",
  reviewed: "Reviewed. This gig has been through the whole cycle.",
};

/** The gig page: where it is in the cycle, building its set, its Prep checklist, its Dig pool and bench, its set, its details, and delete. */
export function GigDetail({ id }: { id: string }) {
  const { gig, setGig, dig, digError, load, stale, busy, highlight, react, lock, promote, move, sort, research, refresh } = useGigDig(id);

  useDocumentTitle(gig?.name);

  const save = useCallback(
    async (patch: UpdateGigInput) => {
      setGig(await updateGig(id, patch));
    },
    [id, setGig]
  );

  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "max-w-7xl gap-4")}>
        <PageHeader icon="calendar" breadcrumbs={GIGS_CRUMB} {...headerFor(load, gig)} />
        {load.kind === "loading" && <span className={cn(SKELETON_CLASS, "block h-40 rounded-2xl")} aria-label="Loading gig" />}
        {load.kind === "unavailable" && <GigsUnavailable error={load.error} />}

        {load.kind === "ready" && gig && (
          <>
            <StageCard gig={gig} onChange={save} />
            {dig && <GigPlanCard gig={gig} pool={dig.pool} onImported={() => void refresh()} />}
            <PrepSection gig={gig} pool={dig?.pool ?? null} onSave={save} onDigChanged={() => void refresh()} />
            <PartySection gigId={gig.id} onPoolChanged={() => void refresh()} />
            <DigSection
              gig={gig}
              dig={dig}
              digError={digError}
              stale={stale}
              actions={{ busy, highlight, react, lock, promote, move, sort }}
              onResearch={() => void research()}
            />
            <div className="grid items-start gap-4 lg:grid-cols-2">
              <GigSetCard gig={gig} onChange={save} />
              <GigVenueCard gig={gig} onChange={save} />
            </div>
            {/* Keyed on the brief, so a brief started from the venue shows in the form. */}
            <GigDetailsForm key={gig.brief} gig={gig} onSave={save} />
            <GigMashupIdeasCard gigId={gig.id} setIds={gig.sets.map((s) => s.id)} />
            <GigPublicationCard gig={gig} />
            <DeleteGig gig={gig} />
          </>
        )}
      </div>
    </main>
  );
}

const GIGS_CRUMB = [{ href: "/gigs", label: "Gigs" }];

/** The header says what loaded: the gig and when it is, why it didn't, or placeholder bars while it loads. */
function headerFor(load: ReturnType<typeof useGigDig>["load"], gig: Gig | null): { title: string | null; meta?: string | null } {
  if (load.kind === "ready" && gig) return { title: gig.name, meta: [formatGigDate(gig.gig_date), formatGigTimes(gig)].filter(Boolean).join(" · ") || "No date yet" };
  if (load.kind === "missing") return { title: "Gig not found", meta: "It may have been deleted, or it belongs to another browser." };
  if (load.kind === "error") return { title: "Couldn't load the gig", meta: load.message };
  if (load.kind === "unavailable") return { title: "Gig" };
  return { title: null, meta: null };
}

function StageCard({ gig, onChange }: { gig: Gig; onChange: (patch: UpdateGigInput) => Promise<void> }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function changeStage(status: GigStatus) {
    setSaving(true);
    setError(null);
    try {
      await onChange({ status });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't change the stage");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-4")} style={cohesiveCardStyle()} aria-labelledby="gig-stage-title">
      <div className="flex items-center justify-between gap-3">
        <h2 id="gig-stage-title" className="text-sm font-semibold tracking-wide text-foreground">
          Stage
        </h2>
        <label className="flex items-center gap-2">
          <span className="sr-only">Move to stage</span>
          {saving && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
          <select
            value={gig.status}
            onChange={(e) => void changeStage(e.target.value as GigStatus)}
            disabled={saving}
            className={cn(FIELD_CLASS, "w-auto py-1.5 text-xs")}
          >
            {CYCLE_STAGES.map((stage) => (
              <option key={stage.id} value={stage.status}>
                {stage.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <CycleIndicator status={gig.status} />
      <p className="text-xs text-muted-foreground">{NEXT_STEP[gig.status]}</p>
      {error && <p className="text-sm text-red-400">{error}</p>}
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
