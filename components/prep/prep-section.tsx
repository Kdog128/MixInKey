"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Check, ChevronDown, Circle, Loader2, PackageCheck, Undo2 } from "lucide-react";
import { ExportButton, toExportTracks, type ExportSource } from "@/components/prep/export-dialog";
import { FileAnalysisControl } from "@/components/prep/file-analysis";
import { LibraryPanel } from "@/components/prep/library-panel";
import { useGigPrep } from "@/components/prep/use-gig-prep";
import { useLibraryMatch } from "@/components/prep/use-library-match";
import { CamelotBadge, TransitionBadge } from "@/components/mix-badges";
import { TapTempo } from "@/components/tap-tempo";
import { toast } from "@/components/ui/toast";
import { saveTrackReading } from "@/lib/dig/client";
import type { PoolTrack } from "@/lib/dig/model";
import type { FileAnalysis } from "@/lib/essentia-client";
import type { Gig, UpdateGigInput } from "@/lib/gigs/model";
import { performHref } from "@/lib/perform-pick";
import { plannerHref } from "@/lib/planner-link";
import type { HardTransition, PrepItem, PrepItemId } from "@/lib/prep/checklist";
import type { PrepTrack } from "@/lib/prep/model";
import { saveConfirmedReading } from "@/lib/prep/reading";
import type { RmxMoment } from "@/lib/rmx/moments";
import { ACCENT_BUTTON_CLASS, COHESIVE_INNER_CARD_CLASS, PAGE_SECTION_CARD_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const PROMOTE_FROM = new Set<Gig["status"]>(["digging", "planned"]);

/** Saves a reading the DJ confirmed: the track cache (so the set and every later lookup get it) and the pool row; fails when neither exists. */
const saveReading = (gigId: string, track: PrepTrack, result: FileAnalysis) =>
  saveConfirmedReading(
    track,
    { bpm: result.bpm, musical_key: result.key },
    {
      cache: async (t, reading) => {
        const res = await fetch("/api/tracks/essentia", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ spotify_id: t.spotify_id, artist: t.artist, title: t.title, artwork_url: t.artwork_url, ...reading }),
        });
        if (!res.ok) throw new Error("Couldn't save the reading.");
      },
      poolRow: async (rowId, reading) => void (await saveTrackReading(gigId, rowId, reading)),
    }
  );

/**
 * The gig page's Prep stage: the four-item checklist (every track owned, no
 * missing BPM/key, no red transitions left or each acknowledged, an export
 * downloaded), each with its fix underneath — the library scan and buy list,
 * file analysis and tap tempo, acknowledgements and a way into the planner,
 * the export dialog. When all four are done the gig moves to prepped.
 */
export function PrepSection({ gig, pool, onSave, onDigChanged }: { gig: Gig; pool: readonly PoolTrack[] | null; onSave: (patch: UpdateGigInput) => Promise<void>; onDigChanged: () => void }) {
  const prep = useGigPrep(gig, pool);
  const library = useLibraryMatch(gig, prep.subject.all, onSave);
  const { checklist, subject } = prep;
  /**
   * The first item still to do opens once the checklist has loaded; after
   * that only the DJ opens and closes items, so a panel they're working in
   * doesn't fold away the moment its item is done.
   */
  const [open, setOpen] = useState<PrepItemId | "none" | null>(null);
  if (open === null && !prep.loading) setOpen(checklist.items.find((item) => !item.done)?.id ?? "none");
  const set = gig.sets[0] ?? null;

  const sources: ExportSource[] = [
    ...(subject.kind === "set" ? [{ id: "set", label: "Set", tracks: toExportTracks(subject.tracks, library.lookup) }] : []),
    ...(pool && pool.length > 0 ? [{ id: "pool", label: "Pool", tracks: toExportTracks(pool, library.lookup) }] : []),
  ];

  // `/prep` links here as `/gigs/<id>#prep`; the section renders after the gig loads, so scroll once it's checked.
  const scrolled = useRef(false);
  useEffect(() => {
    if (prep.loading || scrolled.current || window.location.hash !== "#prep") return;
    scrolled.current = true;
    document.getElementById("prep")?.scrollIntoView({ block: "start" });
  }, [prep.loading]);

  const promoted = useRef(false);
  useEffect(() => {
    if (!checklist.complete || prep.loading || promoted.current || !PROMOTE_FROM.has(gig.status)) return;
    promoted.current = true;
    onSave({ status: "prepped" }).then(
      () => toast({ title: "Prepped", description: "Every box is ticked. The gig is ready for the decks." }),
      () => (promoted.current = false)
    );
  }, [checklist.complete, prep.loading, gig.status, onSave]);

  async function acknowledge(key: string, on: boolean) {
    // A delta, not the whole list: a second click before the first save returns would otherwise drop the first.
    await onSave({ prep: on ? { acknowledge: [key] } : { unacknowledge: [key] } }).catch((err: unknown) =>
      toast({ title: "Couldn't save that", description: err instanceof Error ? err.message : undefined, variant: "destructive" })
    );
  }

  const fixes: Record<PrepItemId, ReactNode> = {
    owned: <LibraryPanel library={library} subject={subject} />,
    analysed: (
      <ReadingFixes
        tracks={subject.tracks}
        needed={new Set([...checklist.missingBpmKey, ...checklist.lowConfidence].map((t) => t.key))}
        onConfirm={async (track, result) => {
          await saveReading(gig.id, track, result);
          onDigChanged();
          prep.reloadSet();
        }}
      />
    ),
    transitions: (
      <TransitionFixes
        hard={checklist.hard}
        acknowledged={new Set(gig.prep.acknowledged)}
        rmx={prep.rmxFixes}
        planner={(at) => plannerHref({ set: set?.id, gig: gig.id, at })}
        onAcknowledge={acknowledge}
      />
    ),
    exported: (
      <p className="text-xs leading-relaxed text-muted-foreground">
        {gig.prep.exported ? `Last export: ${new Date(gig.prep.exported.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}. ` : ""}
        Rekordbox XML imports into Rekordbox, which then exports the set to USB for the XDJ-XZ. The dialog explains each format.
      </p>
    ),
  };

  return (
    <section id="prep" className={cn(PAGE_SECTION_CARD_CLASS, "flex scroll-mt-20 flex-col gap-4")} style={cohesiveCardStyle()} aria-labelledby="gig-prep-title">
      <div className="flex flex-wrap items-start gap-3">
        <PackageCheck className="mt-0.5 size-5 flex-shrink-0 text-[#a855f7]" />
        <div className="min-w-0 flex-1">
          <h2 id="gig-prep-title" className="text-sm font-semibold tracking-wide text-foreground">
            Prep
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {prep.setError && set
              ? `The set “${set.name}” didn't load, so there's nothing to check yet.`
              : subject.kind === "set" && set
              ? `Checking the set “${set.name}”, ${subject.tracks.length} tracks.`
              : subject.tracks.length > 0
                ? `Checking the pool, ${subject.tracks.length} tracks. Link a set and Prep checks that instead.`
                : "Dig a pool or link a set, then get it ready for the decks here."}
          </p>
        </div>
        <ExportButton
          name={gig.name}
          sources={sources}
          onExported={(format) => void onSave({ prep: { exported: { format, at: new Date().toISOString() } } }).catch(() => undefined)}
        />
      </div>

      {gig.status === "prepped" && checklist.complete && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3" role="status">
          <Check className="size-4 flex-shrink-0 text-emerald-300" />
          <p className="min-w-0 flex-1 text-sm text-emerald-200">Prepped. Every track owned, analysed and exported.</p>
          {/* Perform mode plays a linked set; a pool-only gig has none to open yet. */}
          {set && (
            <Link href={performHref({ kind: "gig", id: gig.id })} className={ACCENT_BUTTON_CLASS}>
              Perform this set
              <ArrowRight className="size-4" />
            </Link>
          )}
        </div>
      )}

      {prep.setError && <p className="text-sm text-red-400">{prep.setError}</p>}

      <ul className="flex flex-col gap-2" aria-label="Prep checklist" aria-busy={prep.loading}>
        {checklist.items.map((item) => (
          <ChecklistRow key={item.id} item={item} loading={prep.loading} open={open === item.id} onToggle={() => setOpen(open === item.id ? "none" : item.id)}>
            {fixes[item.id]}
          </ChecklistRow>
        ))}
      </ul>
    </section>
  );
}

function ChecklistRow({ item, loading, open, onToggle, children }: { item: PrepItem; loading: boolean; open: boolean; onToggle: () => void; children: ReactNode }) {
  const panel = `prep-${item.id}`;
  return (
    <li className={cn(COHESIVE_INNER_CARD_CLASS, "overflow-hidden")} style={cohesiveSurfaceStyle()} data-prep-item={item.id} data-done={item.done}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panel}
        className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#a855f7]/50"
      >
        {loading ? (
          <Loader2 className="size-5 flex-shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
        ) : item.done ? (
          <span className="flex size-5 flex-shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300" aria-hidden="true">
            <Check className="size-3.5" strokeWidth={3} />
          </span>
        ) : (
          <Circle className="size-5 flex-shrink-0 text-muted-foreground/60" aria-hidden="true" />
        )}
        <span className="min-w-0 flex-1">
          <span className={cn("block text-sm font-semibold", item.done ? "text-foreground/80" : "text-foreground")}>
            {item.label}
            <span className="sr-only">{item.done ? ", done" : ", to do"}</span>
          </span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{loading ? "Checking…" : item.detail}</span>
        </span>
        <ChevronDown className={cn("size-4 flex-shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open && (
        <div id={panel} className="border-t border-border/50 px-3.5 py-3">
          {children}
        </div>
      )}
    </li>
  );
}

const trackName = (t: PrepTrack) => `${t.artist} — ${t.title}`;

/** Tracks missing a BPM/key or with a low-confidence reading, in set order; one fixed here stays listed with its "Saved" line. */
function ReadingFixes({ tracks, needed, onConfirm }: { tracks: PrepTrack[]; needed: ReadonlySet<string>; onConfirm: (track: PrepTrack, result: FileAnalysis) => Promise<void> }) {
  const [fixed, setFixed] = useState<ReadonlySet<string>>(new Set());
  const shown = tracks.filter((t) => needed.has(t.key) || fixed.has(t.key));
  if (shown.length === 0) return <p className="text-xs text-muted-foreground">Every track has a BPM and key from agreeing sources.</p>;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">Drop in your own copy of a track: Essentia reads its BPM and key in your browser, and you choose whether to use them. Or tap along to check the tempo.</p>
      <ul className="flex flex-col divide-y divide-border/40">
        {shown.map((track) => {
          const missing = track.bpm == null || !(track.camelot || track.musical_key);
          const state = !needed.has(track.key) ? { text: "fixed", tone: "text-emerald-300" } : missing ? { text: "missing", tone: "text-red-300" } : { text: "low confidence", tone: "text-amber-300" };
          return (
            <li key={track.key} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:gap-4" data-reading-track={track.key}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-foreground" title={trackName(track)}>
                  {trackName(track)}
                </p>
                <p className="mt-0.5 flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
                  <TapTempo bpm={track.bpm} title={track.title}>
                    {track.bpm != null ? Math.round(track.bpm) : "—"}
                  </TapTempo>
                  BPM
                  {track.camelot ? <CamelotBadge label={track.camelot} /> : <span>· no key</span>}
                  <span className={state.tone}>{state.text}</span>
                </p>
              </div>
              <div className="sm:w-80 sm:flex-shrink-0">
                <FileAnalysisControl
                  title={track.title}
                  listed={{ bpm: track.bpm, camelot: track.camelot }}
                  onConfirm={async (result) => {
                    await onConfirm(track, result);
                    setFixed((prev) => new Set([...prev, track.key]));
                  }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function TransitionFixes({
  hard,
  acknowledged,
  rmx,
  planner,
  onAcknowledge,
}: {
  hard: HardTransition[];
  /** Acknowledged here (the rest of `t.acknowledged` was marked done or dismissed in RMX this set). */
  acknowledged: ReadonlySet<string>;
  rmx: Map<string, RmxMoment>;
  planner: (at: number) => string;
  onAcknowledge: (key: string, on: boolean) => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  if (hard.length === 0) return <p className="text-xs text-muted-foreground">Every transition mixes. Nothing to fix.</p>;
  const toggle = async (key: string, on: boolean) => {
    setBusy(key);
    await onAcknowledge(key, on);
    setBusy(null);
  };
  return (
    <ul className="flex flex-col divide-y divide-border/40">
      {hard.map((t) => {
        const fix = rmx.get(t.key);
        return (
          <li key={t.key} className="flex flex-col gap-2 py-2.5" data-transition={t.key}>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-mono text-xs text-muted-foreground">
                #{t.index + 1} → #{t.index + 2}
              </span>
              <span className="min-w-0 truncate text-foreground">
                {t.from.title} <span className="text-muted-foreground">into</span> {t.to.title}
              </span>
              <TransitionBadge from={t.from} to={t.to} variant="compact" />
            </div>
            <p className="text-xs leading-snug text-muted-foreground">
              {t.badge.tooltip}
              {fix && <span className="mt-0.5 block text-foreground/80">RMX: {fix.fix}</span>}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              {t.acknowledged ? (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-300">
                  <Check className="size-3.5" />
                  {acknowledged.has(t.key) ? "Acknowledged" : "Handled in RMX this set"}
                  {acknowledged.has(t.key) && (
                    <button
                      type="button"
                      onClick={() => void toggle(t.key, false)}
                      disabled={busy === t.key}
                      className="ml-1 inline-flex items-center gap-1 text-muted-foreground hover:text-foreground disabled:opacity-50"
                    >
                      <Undo2 className="size-3" />
                      Undo
                    </button>
                  )}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void toggle(t.key, true)}
                  disabled={busy === t.key}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors hover:border-emerald-500/40 hover:text-emerald-300 disabled:opacity-50"
                >
                  {busy === t.key ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                  I&apos;ll handle it live
                </button>
              )}
              <Link href={planner(t.index)} className="inline-flex items-center gap-1 text-[11px] font-medium text-[#c084fc] hover:underline">
                Fix in the planner
                <ArrowRight className="size-3" />
              </Link>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
