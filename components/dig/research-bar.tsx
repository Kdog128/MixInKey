"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Loader2, RefreshCw, ScrollText, Sparkles } from "lucide-react";
import { ResearchPaused } from "@/components/dig/research-paused";
import type { DigStatus } from "@/lib/dig/client";
import type { DigView, ResearchRunView } from "@/lib/dig/model";
import { checkedCount, countsLine, researchStatus, type ResearchTone } from "@/lib/dig/view";
import { ACCENT_BUTTON_CLASS, PAGE_SECTION_CARD_CLASS, SECONDARY_BUTTON_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const DOT: Record<Exclude<ResearchTone, "busy" | "refilling">, string> = {
  ready: "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]",
  failed: "bg-red-400 shadow-[0_0_8px_rgba(248,113,113,0.7)]",
  idle: "bg-zinc-500",
};

const LEVEL: Record<string, string> = { info: "text-muted-foreground", warn: "text-amber-300", error: "text-red-300" };

const time = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
};

/** The run's log, newest at the bottom, following new lines while you're at the bottom; Krate's "Research notes" under it. */
function ResearchLog({ run, id }: { run: ResearchRunView | null; id: string }) {
  const box = useRef<HTMLOListElement>(null);
  const lines = run?.log ?? [];
  const opened = useRef(false);
  // Measured as the reader scrolls, not after new lines render: a batch of lines would push them out of "near the bottom".
  const following = useRef(true);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    if (!opened.current || following.current) el.scrollTop = el.scrollHeight;
    opened.current = true;
  }, [lines.length]);

  return (
    <div id={id} className="flex flex-col gap-2">
      <ol
        ref={box}
        aria-label="Research log"
        tabIndex={0}
        onScroll={(event) => {
          const el = event.currentTarget;
          following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="scrollbar-hide max-h-56 overflow-y-auto rounded-xl border border-border bg-zinc-950/80 px-3 py-2 font-mono text-[11px] leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/40"
      >
        {lines.length === 0 ? (
          <li className="text-muted-foreground">No log yet.</li>
        ) : (
          lines.map((line, i) => (
            <li key={`${line.at}-${i}`} className={cn("flex gap-2", LEVEL[line.level])}>
              <span className="flex-shrink-0 text-muted-foreground/60">{time(line.at)}</span>
              <span className="min-w-0 break-words">{line.message}</span>
            </li>
          ))
        )}
      </ol>
      {run?.notes && (
        <details className="rounded-xl border border-border px-3 py-2 text-xs text-muted-foreground" style={cohesiveSurfaceStyle()}>
          <summary className="cursor-pointer font-semibold text-foreground">Research notes</summary>
          <p className="mt-1.5 whitespace-pre-line leading-relaxed">{run.notes}</p>
        </details>
      )}
    </div>
  );
}

/**
 * Krate's status bar: spinner + stage while research runs (with progress and
 * "Your gig is safe…"), the run's exact error when it failed, else "Pool
 * ready"; the counters; the research log; and Build / Re-dig. Re-digs always
 * search the web, so they wait while research is paused; a first dig may
 * still hit the brief cache, so "Build the 50" stays available.
 */
export function ResearchBar({
  dig,
  status,
  stale,
  hasBrief,
  busy,
  onResearch,
}: {
  dig: DigView;
  status: DigStatus | null;
  stale: boolean;
  hasBrief: boolean;
  busy: boolean;
  onResearch: () => void;
}) {
  const [logOpen, setLogOpen] = useState(false);
  const logId = useId();
  const { tone, text } = researchStatus(dig);
  const run = dig.run;
  const active = Boolean(run?.active);
  const firstDig = dig.pool.length === 0 && dig.bench.length === 0;
  const paused = Boolean(status?.paused);

  return (
    <section aria-label="Research" className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3 py-4 md:py-4")} style={cohesiveCardStyle()}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* Full row on phones so the status and counts aren't squeezed beside the buttons, which wrap below. */}
        <div className="flex min-w-0 grow basis-full items-center gap-2.5 sm:basis-0">
          {tone === "busy" ? (
            <Loader2 className="size-4 flex-shrink-0 animate-spin text-[#c084fc]" aria-hidden="true" />
          ) : tone === "refilling" ? (
            <RefreshCw className="size-4 flex-shrink-0 animate-spin text-[#60a5fa] motion-reduce:animate-none" aria-hidden="true" />
          ) : (
            <span className={cn("size-2 flex-shrink-0 rounded-full", DOT[tone])} aria-hidden="true" />
          )}
          <div className="min-w-0">
            <p className={cn("text-sm font-semibold", tone === "failed" ? "text-red-300" : "text-foreground", tone === "busy" && "motion-safe:animate-pulse")}>{text}</p>
            <p className="font-mono text-[11px] text-muted-foreground">{countsLine(dig.counts)}</p>
          </div>
          <span className="sr-only" aria-live="polite">
            {tone === "busy" ? "Research running" : text}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLogOpen((open) => !open)}
            aria-expanded={logOpen}
            aria-controls={logId}
            className={cn(SECONDARY_BUTTON_CLASS, "min-h-10 px-3 py-1.5 text-xs")}
            style={cohesiveSurfaceStyle()}
          >
            <ScrollText className="size-3.5" />
            {logOpen ? "Hide log" : "Research log"}
          </button>
          {!active &&
            (firstDig ? (
              <button type="button" onClick={onResearch} disabled={busy || !hasBrief} className={cn(ACCENT_BUTTON_CLASS, "min-h-10 px-3.5 py-1.5")}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                {busy ? "Starting research…" : "Build the 50"}
              </button>
            ) : (
              <button
                type="button"
                onClick={onResearch}
                disabled={busy || paused || !hasBrief}
                className={cn(SECONDARY_BUTTON_CLASS, "min-h-10 px-3 py-1.5 text-xs")}
                style={cohesiveSurfaceStyle()}
              >
                {busy ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
                Re-dig<span className="sr-only min-[400px]:not-sr-only"> (keeps 🔒 + 🔥)</span>
              </button>
            ))}
        </div>
      </div>

      {active && run && (
        <div className="flex flex-col gap-1.5">
          <div className="h-1 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Candidates checked" aria-valuemin={0} aria-valuemax={run.progress.total || undefined} aria-valuenow={checkedCount(run)}>
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#a855f7] to-[#3b82f6] transition-[width] duration-700 motion-reduce:transition-none"
              style={{ width: run.progress.total ? `${(checkedCount(run) / run.progress.total) * 100}%` : "6%" }}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            {run.progress.total > 0 && `${checkedCount(run)} of ${run.progress.total} candidates checked · `}
            Your gig is safe; research keeps running on the server.
          </p>
        </div>
      )}
      {stale && (
        <p role="status" className="text-xs text-amber-300">
          Couldn&apos;t reach the server for a moment. Your gig is safe; research keeps running on the server.
        </p>
      )}
      {!hasBrief && firstDig && <p className="text-xs text-muted-foreground">Add a brief under Details below, then build the 50.</p>}
      {run?.cached && !active && <p className="text-xs text-muted-foreground">Reused research from an identical brief dug in the last two days, so no new web searches were spent.</p>}
      {!active && status && <ResearchPaused status={status} />}
      {logOpen && <ResearchLog run={run} id={logId} />}
    </section>
  );
}
