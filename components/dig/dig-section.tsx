"use client";

import { useState } from "react";
import { DatabaseZap } from "lucide-react";
import { PoolBoard, type PoolActions } from "@/components/dig/pool-board";
import { SharePoolButton } from "@/components/share/share-link";
import { PreviewPlayerProvider } from "@/components/dig/preview-player";
import { ResearchBar } from "@/components/dig/research-bar";
import { useDigStatus } from "@/components/dig/use-dig-status";
import { canResearch, readBriefSettings } from "@/lib/dig/brief";
import type { DigView } from "@/lib/dig/model";
import { gigMetaLine } from "@/lib/dig/view";
import type { Gig } from "@/lib/gigs/model";
import { EYEBROW_CLASS, PAGE_SECTION_CARD_CLASS, cohesiveCardStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Krate's header: the meta line and the brief, clamped to two lines until expanded. */
function BriefSummary({ gig }: { gig: Gig }) {
  const [expanded, setExpanded] = useState(false);
  const settings = readBriefSettings(gig.brief_settings);
  const wanted = settings.wanted ?? [];
  return (
    <div className="flex flex-col gap-1.5 px-1">
      <p className={cn(EYEBROW_CLASS, "text-[#c084fc]")}>{gigMetaLine(settings, gig.gig_date)}</p>
      {gig.brief && (
        <button
          type="button"
          onClick={() => setExpanded((open) => !open)}
          aria-expanded={expanded}
          className="max-w-3xl rounded text-left text-sm leading-relaxed text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
        >
          <span className={cn(!expanded && "line-clamp-2")}>{gig.brief}</span>
          <span className="sr-only">{expanded ? " (show less)" : " (show the whole brief)"}</span>
        </button>
      )}
      {wanted.length > 0 && (
        <p className="text-xs text-muted-foreground">
          <span className="font-semibold text-foreground/80">Wanted:</span> {wanted.map((t) => `${t.artist} — ${t.title}`).join(" · ")}
        </p>
      )}
    </div>
  );
}

/** When the Dig migration isn't in this database: the gig still works, Dig explains itself. */
function DigUnavailable({ error }: { error: { code: string; error: string } }) {
  return (
    <section className={cn(PAGE_SECTION_CARD_CLASS, "flex items-start gap-3")} style={cohesiveCardStyle()} role="status">
      <DatabaseZap className="mt-0.5 size-5 flex-shrink-0 text-[#a855f7]" />
      <div>
        <h2 className="text-sm font-semibold text-foreground">Dig needs a database update</h2>
        <p className="mt-1 text-sm text-muted-foreground">{error.error}</p>
      </div>
    </section>
  );
}

/** The gig page's Dig stage: the brief, research status and log, the pool of 50 and its bench, and the preview player. */
export function DigSection({
  gig,
  dig,
  digError,
  stale,
  actions,
  onResearch,
}: {
  gig: Gig;
  dig: DigView | null;
  digError: { code: string; error: string } | null;
  stale: boolean;
  actions: PoolActions;
  onResearch: () => void;
}) {
  const status = useDigStatus();
  return (
    <PreviewPlayerProvider>
      <div className="flex flex-col gap-4">
        <BriefSummary gig={gig} />
        {dig ? (
          <>
            <ResearchBar dig={dig} status={status} stale={stale} ready={canResearch(gig.brief, readBriefSettings(gig.brief_settings))} busy={actions.busy === "research"} onResearch={onResearch} />
            <PoolBoard dig={dig} actions={actions} share={dig.pool.length > 0 && <SharePoolButton gigId={gig.id} />} />
          </>
        ) : (
          digError && <DigUnavailable error={digError} />
        )}
      </div>
    </PreviewPlayerProvider>
  );
}
