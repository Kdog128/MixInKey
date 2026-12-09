"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2 } from "lucide-react";
import { CycleIndicator } from "@/components/cycle-indicator";
import { GigsUnavailable } from "@/components/gigs/gigs-unavailable";
import { PageHeader } from "@/components/page-header";
import { CrowdReactions, RequestsTaken } from "@/components/review/crowd-and-requests";
import { KeyJourney } from "@/components/review/key-journey";
import { PlanTimelines } from "@/components/review/plan-timelines";
import { RateSet } from "@/components/review/rate-set";
import { SetCurves } from "@/components/review/set-curves";
import { ShareTracklist } from "@/components/review/share-tracklist";
import { TransitionList } from "@/components/review/transition-list";
import { GigsApiError, isGigsUnavailable } from "@/lib/gigs/client";
import { formatGigDate, type Gig } from "@/lib/gigs/model";
import { formatDuration } from "@/lib/perform/timing";
import { flushPerformLog } from "@/lib/perform/use-perform-log";
import { totalTaps } from "@/lib/requests/reactions";
import { fetchGigReview, localSetLog } from "@/lib/review/client";
import { buildSetReview, type SetReview } from "@/lib/review/review";
import type { TrackLinks } from "@/lib/track-links";
import { COHESIVE_INNER_CARD_CLASS, EYEBROW_CLASS, PAGE_CONTENT_CLASS, PAGE_SECTION_CARD_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

type Load =
  | { kind: "loading" }
  | { kind: "ready"; gig: Gig; review: SetReview | null; source: "server" | "browser" | "none"; runs: number; links: Record<string, TrackLinks> }
  | { kind: "unavailable"; error: GigsApiError }
  | { kind: "missing" }
  | { kind: "error"; message: string };

/**
 * `/gigs/[id]/review`: the post-set review, built from the gig's perform
 * log — the set in numbers, planned vs played, every transition, the key
 * journey, BPM and energy planned vs actual, the crowd, the requests taken,
 * and the rating and notes. When the site can't store perform logs yet, the
 * review comes from the log this browser kept. Whatever this browser still
 * has to upload goes up before the review is read.
 */
export function GigReview({ id }: { id: string }) {
  const [load, setLoad] = useState<Load>({ kind: "loading" });

  useEffect(() => {
    let live = true;
    // A set just ended may still be on its way up from this browser's outbox: send it first.
    flushPerformLog()
      .catch(() => undefined)
      .then(() => fetchGigReview(id))
      .then(
      (view) => {
        if (!live) return;
        const local = view.log === "needs_migration" ? localSetLog(id) : null;
        const review = view.review ?? (local && local.played.length > 0 ? buildSetReview(local) : null);
        setLoad({ kind: "ready", gig: view.gig, review, source: view.review ? "server" : review ? "browser" : "none", runs: view.runs, links: view.links ?? {} });
      },
      (err: unknown) => {
        if (!live) return;
        if (isGigsUnavailable(err)) setLoad({ kind: "unavailable", error: err });
        else if (err instanceof GigsApiError && err.status === 404) setLoad({ kind: "missing" });
        else setLoad({ kind: "error", message: err instanceof Error ? err.message : "Couldn't load the review" });
      }
    );
    return () => {
      live = false;
    };
  }, [id]);

  useEffect(() => {
    if (load.kind === "ready") document.title = `${load.gig.name} | Review`;
  }, [load]);

  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "max-w-6xl gap-4")}>
        <nav className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-muted-foreground" aria-label="Back">
          <Link href="/review" className="inline-flex items-center gap-1.5 transition-colors hover:text-[#c084fc]">
            <ArrowLeft className="size-3.5" />
            All reviews
          </Link>
          {load.kind === "ready" && (
            <Link href={`/gigs/${load.gig.id}`} className="transition-colors hover:text-[#c084fc]">
              Open the gig
            </Link>
          )}
        </nav>

        {load.kind === "loading" && (
          <div className="flex justify-center py-16">
            <Loader2 className="size-6 animate-spin text-muted-foreground" aria-label="Loading the review" />
          </div>
        )}
        {load.kind === "unavailable" && <GigsUnavailable error={load.error} />}
        {load.kind === "missing" && <Notice title="Gig not found" body="It may have been deleted, or it belongs to another browser." />}
        {load.kind === "error" && <Notice title="Couldn't load the review" body={load.message} />}
        {load.kind === "ready" && <ReviewBody {...load} onSaved={(gig) => setLoad({ ...load, gig })} />}
      </div>
    </main>
  );
}

function ReviewBody({ gig, review, source, runs, links, onSaved }: Extract<Load, { kind: "ready" }> & { onSaved: (gig: Gig) => void }) {
  return (
    <>
      <PageHeader icon="star" title={gig.name} description={[formatGigDate(gig.gig_date), "Post-set review"].filter(Boolean).join(" · ")} />
      <CycleIndicator status={gig.status} variant="compact" />
      {source === "browser" && (
        <p className={cn(COHESIVE_INNER_CARD_CLASS, "px-4 py-3 text-sm text-muted-foreground")} style={cohesiveSurfaceStyle()} role="status">
          Built from the log kept in this browser: this site’s database can’t store perform logs yet, so other devices won’t see this set.
        </p>
      )}

      {review ? (
        <>
          <ReviewStats review={review} />
          {runs > 1 && <p className="text-xs text-muted-foreground">This gig was opened in Perform mode {runs} times; the review reads the last set you ended.</p>}
          <Section id="timelines" title="Planned vs played">
            <PlanTimelines review={review} />
          </Section>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Section id="keys" title="Key journey">
              <KeyJourney review={review} />
            </Section>
            <Section id="curves" title="BPM and energy, planned vs actual">
              <SetCurves review={review} />
            </Section>
          </div>
          <Section id="transitions" title={`Transitions (${review.transitions.length})`}>
            <TransitionList review={review} links={links} />
          </Section>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Section id="crowd" title="Crowd reactions">
              <CrowdReactions review={review} />
            </Section>
            <Section id="requests" title={`Requests taken (${review.requests.length})`}>
              <RequestsTaken review={review} />
            </Section>
          </div>
        </>
      ) : (
        <Notice
          title="No set logged for this gig"
          body={
            gig.status === "played" || gig.status === "reviewed"
              ? "It was marked as played without a Perform mode log, so there's no timeline to look back on. You can still rate it."
              : "Play it from Perform and end the set there: the review builds itself from the log."
          }
          action={<Link href={`/perform`} className="font-medium text-[#c084fc] hover:underline">Open Perform</Link>}
        />
      )}

      <div className={cn("grid items-start gap-4", source === "server" && "lg:grid-cols-2")}>
        <Section id="rate" title="Rate the set">
          <RateSet gig={gig} onSaved={onSaved} />
        </Section>
        {source === "server" && (
          <Section id="share" title="Share the tracklist">
            <ShareTracklist gig={gig} onSaved={onSaved} />
          </Section>
        )}
      </div>
    </>
  );
}

function ReviewStats({ review }: { review: SetReview }) {
  const { counts, length } = review;
  const taps = totalTaps(review.reactions.total);
  const diff = length.played_ms - length.planned_ms;
  const stats: { label: string; value: string; detail: string }[] = [
    {
      label: "Set length",
      value: formatDuration(length.played_ms),
      detail: length.planned_ms ? `${diff === 0 ? "on" : `${formatDuration(Math.abs(diff))} ${diff > 0 ? "over" : "under"}`} the plan's ${formatDuration(length.planned_ms)}` : "no plan to compare",
    },
    { label: "Tracks played", value: String(counts.played), detail: counts.planned ? `of ${counts.planned} planned${counts.skipped ? ` · ${counts.skipped} skipped` : ""}` : "no plan" },
    { label: "Off-plan", value: String(counts.off_plan), detail: review.transitions.length ? `${counts.as_planned} of ${review.transitions.length} mixes as planned` : "no mixes" },
    { label: "Requests", value: String(review.requests.length), detail: review.requests.length ? `${counts.requests} played` : "none taken" },
    { label: "Crowd taps", value: String(taps), detail: taps ? `🔥 ${review.reactions.total.fire} · ❄️ ${review.reactions.total.ice} · 🙌 ${review.reactions.total.hands}` : "none this set" },
  ];
  return (
    <section aria-label="The set in numbers" className="grid grid-cols-2 gap-2 md:grid-cols-5">
      {stats.map((s, i) => (
        <div key={s.label} className={cn(COHESIVE_INNER_CARD_CLASS, "flex flex-col gap-0.5 px-4 py-3", i === 0 && "col-span-2 md:col-span-1")} style={cohesiveSurfaceStyle()} data-stat={s.label}>
          <span className={EYEBROW_CLASS}>{s.label}</span>
          <span className="font-mono text-2xl font-bold tabular-nums text-foreground">{s.value}</span>
          <span className="truncate text-xs text-muted-foreground" title={s.detail}>
            {s.detail}
          </span>
        </div>
      ))}
    </section>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className={cn(PAGE_SECTION_CARD_CLASS, "flex min-w-0 flex-col gap-4")} style={cohesiveCardStyle()} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-sm font-semibold tracking-wide text-foreground">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Notice({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <section className={PAGE_SECTION_CARD_CLASS} style={cohesiveCardStyle()} role="status">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{body}</p>
      {action && <p className="mt-3 text-sm">{action}</p>}
    </section>
  );
}
