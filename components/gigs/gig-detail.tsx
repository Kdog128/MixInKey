"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, Trash2 } from "lucide-react";
import { CycleIndicator } from "@/components/cycle-indicator";
import { GigPublicationCard } from "@/components/gig-feed/gig-publication-card";
import { GigMashupIdeasCard } from "@/components/mashups/mashup-ideas";
import { GigVenueCard } from "@/components/venues/gig-venue-card";
import { GigDetailsForm } from "@/components/gigs/gig-details-form";
import { GigSetCard } from "@/components/gigs/gig-set-card";
import { GigsUnavailable } from "@/components/gigs/gigs-unavailable";
import { PageHeader } from "@/components/page-header";
import { CYCLE_STAGES, type GigStatus } from "@/lib/cycle";
import { deleteGig, fetchGig, GigsApiError, isGigsUnavailable, updateGig } from "@/lib/gigs/client";
import { formatGigDate, formatGigTimes, type Gig, type UpdateGigInput } from "@/lib/gigs/model";
import {
  COHESIVE_CARD_CLASS,
  FIELD_CLASS,
  PAGE_CONTENT_CLASS,
  PAGE_SECTION_CARD_CLASS,
  SECONDARY_BUTTON_CLASS,
  cohesiveCardStyle,
  cohesiveSurfaceStyle,
} from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const NEXT_STEP: Record<GigStatus, string> = {
  digging: "Link a saved set below and the gig moves to Plan.",
  planned: "The set is linked. At the decks, open it in Perform.",
  prepped: "Ready for the decks. Open the set in Perform.",
  played: "Played. Set the stage to Review once you've looked back on the night.",
  reviewed: "Reviewed. This gig has been through the whole cycle.",
};

type LoadState = { kind: "loading" } | { kind: "ready" } | { kind: "missing" } | { kind: "unavailable"; error: GigsApiError } | { kind: "error"; message: string };

/** The gig page: where it is in the cycle, its set, its details, and delete. */
export function GigDetail({ id }: { id: string }) {
  const [gig, setGig] = useState<Gig | null>(null);
  const [load, setLoad] = useState<LoadState>({ kind: "loading" });

  useEffect(() => {
    fetchGig(id)
      .then((next) => {
        setGig(next);
        setLoad({ kind: "ready" });
      })
      .catch((err: unknown) => {
        if (isGigsUnavailable(err)) setLoad({ kind: "unavailable", error: err });
        else if (err instanceof GigsApiError && err.status === 404) setLoad({ kind: "missing" });
        else setLoad({ kind: "error", message: err instanceof Error ? err.message : "Couldn't load the gig" });
      });
  }, [id]);

  useEffect(() => {
    if (gig) document.title = `${gig.name} | Gigs`;
  }, [gig]);

  const save = useCallback(
    async (patch: UpdateGigInput) => {
      setGig(await updateGig(id, patch));
    },
    [id]
  );

  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "gap-4")}>
        <Link
          href="/gigs"
          className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-[#c084fc]"
        >
          <ArrowLeft className="size-3.5" />
          All gigs
        </Link>

        {load.kind === "loading" && (
          <div className="flex justify-center py-16">
            <Loader2 className="size-6 animate-spin text-muted-foreground" aria-label="Loading gig" />
          </div>
        )}
        {load.kind === "unavailable" && <GigsUnavailable error={load.error} />}
        {load.kind === "missing" && <Notice title="Gig not found" body="It may have been deleted, or it belongs to another browser." />}
        {load.kind === "error" && <Notice title="Couldn't load the gig" body={load.message} />}

        {load.kind === "ready" && gig && (
          <>
            <PageHeader
              icon="shovel"
              title={gig.name}
              description={[formatGigDate(gig.gig_date), formatGigTimes(gig)].filter(Boolean).join(" · ") || "No date yet"}
            />
            <StageCard gig={gig} onChange={save} />
            <GigSetCard gig={gig} onChange={save} />
            <GigVenueCard gig={gig} onChange={save} />
            {/* Keyed on the brief, so a brief started from the venue shows in the form. */}
            <GigDetailsForm key={gig.brief} gig={gig} onSave={save} />
            <GigMashupIdeasCard gigId={gig.id} />
            <GigPublicationCard gig={gig} />
            <DeleteGig gig={gig} />
          </>
        )}
      </div>
    </main>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <section className={PAGE_SECTION_CARD_CLASS} style={cohesiveCardStyle()} role="status">
      <h1 className="text-sm font-semibold text-foreground">{title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{body}</p>
    </section>
  );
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
