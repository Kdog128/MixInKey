"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, Loader2 } from "lucide-react";
import { CycleIndicator } from "@/components/cycle-indicator";
import { useGigDig } from "@/components/dig/use-gig-dig";
import { GigsUnavailable } from "@/components/gigs/gigs-unavailable";
import { PageHeader } from "@/components/page-header";
import { CYCLE_STAGES, type CycleStage, type GigStatus } from "@/lib/cycle";
import { updateGig } from "@/lib/gigs/client";
import { formatGigDate, formatGigTimes, type Gig, type UpdateGigInput } from "@/lib/gigs/model";
import { FIELD_CLASS, PAGE_CONTENT_CLASS, PAGE_SECTION_CARD_CLASS, cohesiveCardStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const NEXT_STEP: Record<GigStatus, string> = {
  digging: "Link a saved set in the Plan tab and the gig moves to Plan.",
  planned: "The set is linked. Get it ready for the decks in Prep, then open it in Perform.",
  prepped: "Ready for the decks. Open the set in Perform.",
  played: "Played. Set the stage to Review once you've looked back on the night.",
  reviewed: "Reviewed. This gig has been through the whole cycle.",
};

type GigPage = ReturnType<typeof useGigDig> & { gig: Gig; save: (patch: UpdateGigInput) => Promise<void> };

const GigPageContext = createContext<GigPage | null>(null);

/** The open gig, its Dig state and `save`, for the stage tabs (`components/gigs/gig-tabs.tsx`). */
export function useGigPage(): GigPage {
  const page = useContext(GigPageContext);
  if (!page) throw new Error("useGigPage needs a loaded GigDetail above it");
  return page;
}

/**
 * The gig page, laid out around its open tab (`app/gigs/[id]/(tabs)/`): the
 * gig's name and date, then its stage, whose cycle indicator doubles as the
 * Dig · Plan · Prep · Perform · Review tabs. The gig loads (and polls) here
 * once, so switching tabs keeps it.
 */
export function GigDetail({ id, children }: { id: string; children: ReactNode }) {
  const page = useGigDig(id);
  const { gig, setGig, load } = page;
  const tab = usePathname().split("/")[3] ?? "";
  const open = CYCLE_STAGES.find((stage) => stage.tab === tab) ?? null;

  useEffect(() => {
    if (gig) document.title = `${gig.name}${open ? ` · ${open.label}` : ""} | Gigs`;
  }, [gig, open]);

  const save = useCallback(
    async (patch: UpdateGigInput) => {
      setGig(await updateGig(id, patch));
    },
    [id, setGig]
  );

  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "max-w-7xl gap-4")}>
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
          <GigPageContext.Provider value={{ ...page, gig, save }}>
            <PageHeader
              icon="shovel"
              title={gig.name}
              description={[formatGigDate(gig.gig_date), formatGigTimes(gig)].filter(Boolean).join(" · ") || "No date yet"}
            />
            <StageCard gig={gig} open={open?.id ?? null} onChange={save} />
            {children}
          </GigPageContext.Provider>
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

function StageCard({ gig, open, onChange }: { gig: Gig; open: CycleStage["id"] | null; onChange: (patch: UpdateGigInput) => Promise<void> }) {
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
      <CycleIndicator status={gig.status} tabs={{ gigId: gig.id, open }} />
      <p className="text-xs text-muted-foreground">{NEXT_STEP[gig.status]}</p>
      {error && <p className="text-sm text-red-400">{error}</p>}
    </section>
  );
}
