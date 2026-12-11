"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Dialog } from "@base-ui/react/dialog";
import { ArrowRight, CheckCircle2, FileUp, Folder, ListMusic, Loader2, X } from "lucide-react";
import { toast } from "@/components/ui/toast";
import { DigApiError, importToPool } from "@/lib/dig/client";
import { POOL_IMPORT_MAX } from "@/lib/dig/model";
import { fetchWaitingOutLimits, jsonOrEmpty, waitSeconds } from "@/lib/http/client-retry";
import { fetchGigs } from "@/lib/gigs/client";
import type { Gig } from "@/lib/gigs/model";
import { enrichTrack, pickMatch, searchQuery, REKORDBOX_ID_PREFIX, type PipelineFeatures } from "@/lib/rekordbox/enrich";
import { parseRekordboxXml, RekordboxError, type RekordboxLibrary, type RekordboxPlaylist, type RekordboxTrack } from "@/lib/rekordbox/parse";
import { addTrackToSetlist, buildSetlistTrack, setSetlistGig, setSetlistTracks } from "@/lib/setlist";
import type { Track, TrackResult } from "@/lib/track";
import { ACCENT_BUTTON_CLASS, COHESIVE_CARD_CLASS, EYEBROW_CLASS, FIELD_CLASS, SECONDARY_BUTTON_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export type ImportTarget = { kind: "set"; mode: "append" | "replace" } | { kind: "pool"; gigId: string; gigName: string };

export interface ImportSummary {
  target: ImportTarget;
  playlist: string;
  /** Matched through search → features. */
  matched: number;
  /** Not found by search: kept with Rekordbox's own data (set) or skipped (pool). */
  unmatched: number;
  /** Set: tracks added; pool: tracks added to the pool and to the bench. */
  added: number;
  benched: number;
  skipped: number;
  /** Pool: tracks past `POOL_IMPORT_MAX`, left out before any lookup. */
  leftOut: number;
}

/** How many tracks are looked up at once. */
const CONCURRENCY = 3;

/** Rate limited (429): the import waits out `Retry-After` and carries on, saying so (`onWait`). */
async function lookUp(track: RekordboxTrack, signal: AbortSignal, onWait: (ms: number) => void): Promise<{ track: Track; matched: boolean }> {
  try {
    const res = await fetchWaitingOutLimits(`/api/spotify/search?q=${encodeURIComponent(searchQuery(track))}`, { signal }, { onWait });
    const results = (await jsonOrEmpty<{ tracks: TrackResult[] }>(res)).tracks ?? [];
    const match = pickMatch(track, results);
    if (!match) return { track: enrichTrack(track, null, null), matched: false };
    const featuresRes = await fetchWaitingOutLimits(
      "/api/spotify/features",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tracks: [match] }), signal },
      { onWait }
    );
    const features = (await jsonOrEmpty<{ features: PipelineFeatures[] }>(featuresRes)).features?.[0] ?? null;
    return { track: enrichTrack(track, match, features), matched: true };
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    return { track: enrichTrack(track, null, null), matched: false };
  }
}

/** Search → features → Camelot for every track, `CONCURRENCY` at a time, in playlist order. */
async function enrichAll(
  tracks: readonly RekordboxTrack[],
  onProgress: (done: number, current: RekordboxTrack) => void,
  signal: AbortSignal,
  onWait: (ms: number) => void
) {
  const out: { track: Track; matched: boolean }[] = new Array(tracks.length);
  let next = 0;
  let done = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, tracks.length) }, async () => {
      while (next < tracks.length) {
        const i = next++;
        onProgress(done, tracks[i]);
        out[i] = await lookUp(tracks[i], signal, onWait);
        done += 1;
        onProgress(done, tracks[i]);
      }
    })
  );
  return out;
}

const playlistLabel = (p: RekordboxPlaylist) => [...p.path, p.name].join(" / ");

type Step =
  | { kind: "file"; error: string | null }
  | { kind: "choose"; library: RekordboxLibrary; fileName: string }
  | { kind: "importing"; playlist: RekordboxPlaylist; done: number; current: string; waiting?: string }
  | { kind: "done"; summary: ImportSummary };

/**
 * "Import from Rekordbox": pick a `rekordbox.xml` (parsed in the browser,
 * `lib/rekordbox/parse.ts`; nothing is uploaded), choose a playlist and where
 * it goes — the working set (added or replacing it) or a gig's pool — and
 * every track is enriched through search → features → Camelot with progress
 * shown (`lib/rekordbox/enrich.ts`). Used on the Set Planner and the gig page.
 */
export function RekordboxImportButton({ defaultTarget, onDone, className }: { defaultTarget: ImportTarget; onDone?: (summary: ImportSummary) => void; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className={cn(SECONDARY_BUTTON_CLASS, className)} style={cohesiveSurfaceStyle()}>
        <FileUp className="size-4" />
        Import from Rekordbox
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-[150] bg-black/70 backdrop-blur-sm" />
        <Dialog.Popup
          className={cn(COHESIVE_CARD_CLASS, "fixed left-1/2 top-1/2 z-[160] flex max-h-[min(40rem,calc(100dvh-2rem))] w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col bg-popover p-5 shadow-2xl outline-none sm:p-6")}
          style={cohesiveCardStyle()}
        >
          {open && <ImportFlow defaultTarget={defaultTarget} onDone={onDone} onClose={() => setOpen(false)} />}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ImportFlow({ defaultTarget, onDone, onClose }: { defaultTarget: ImportTarget; onDone?: (summary: ImportSummary) => void; onClose: () => void }) {
  const [step, setStep] = useState<Step>({ kind: "file", error: null });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  async function readFile(file: File) {
    try {
      const library = parseRekordboxXml(await file.text());
      if (library.playlists.length === 0) {
        setStep({ kind: "file", error: "This export has no playlists. In Rekordbox, put the tracks in a playlist and export again." });
        return;
      }
      setStep({ kind: "choose", library, fileName: file.name });
    } catch (err) {
      setStep({ kind: "file", error: err instanceof RekordboxError ? err.message : "Couldn't read that file." });
    }
  }

  async function run(playlist: RekordboxPlaylist, target: ImportTarget) {
    const controller = new AbortController();
    abort.current = controller;
    // A pool import takes at most POOL_IMPORT_MAX tracks: look up only those, not the whole playlist.
    const picked = target.kind === "pool" ? playlist.tracks.slice(0, POOL_IMPORT_MAX) : playlist.tracks;
    setStep({ kind: "importing", playlist: { ...playlist, tracks: picked }, done: 0, current: "" });
    try {
      const enriched = await enrichAll(
        picked,
        (done, current) => setStep({ kind: "importing", playlist: { ...playlist, tracks: picked }, done, current: `${current.artist} — ${current.name}` }),
        controller.signal,
        (ms) => setStep((prev) => (prev.kind === "importing" ? { ...prev, waiting: `Lookups are busy — carrying on in ${waitSeconds(ms)}` } : prev))
      );
      // Closed while looking up: nothing is written.
      if (controller.signal.aborted) return;
      const matched = enriched.filter((e) => e.matched).length;
      const base = { target, playlist: playlist.name, matched, unmatched: enriched.length - matched, leftOut: playlist.tracks.length - picked.length };
      let summary: ImportSummary;
      if (target.kind === "set") {
        const rows = enriched.map((e, i) => buildSetlistTrack(e.track, null, i + 1));
        let added = rows.length;
        if (target.mode === "replace") {
          setSetlistTracks(rows);
          setSetlistGig(null);
        } else {
          added = rows.filter((row) => addTrackToSetlist(row).added).length;
        }
        summary = { ...base, added, benched: 0, skipped: rows.length - added };
      } else {
        const tracks = enriched.map((e) => e.track).filter((t) => !t.spotify_id?.startsWith(REKORDBOX_ID_PREFIX));
        const res = tracks.length > 0 ? await importToPool(target.gigId, tracks, playlist.name) : { added: 0, benched: 0, skipped: 0 };
        summary = { ...base, added: res.added, benched: res.benched, skipped: res.skipped + (enriched.length - tracks.length) };
      }
      if (controller.signal.aborted) return;
      setStep({ kind: "done", summary });
      onDone?.(summary);
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      toast({ title: "Import failed", description: err instanceof DigApiError || err instanceof Error ? err.message : undefined, variant: "destructive" });
      setStep({ kind: "file", error: null });
    }
  }

  return (
    <>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <Dialog.Title className="text-lg font-semibold text-foreground">Import from Rekordbox</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Bring a Rekordbox playlist into a set or a gig&apos;s pool. The file is read in your browser and never uploaded.
          </Dialog.Description>
        </div>
        <Dialog.Close aria-label="Close" className="flex size-8 flex-shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground">
          <X className="size-4" />
        </Dialog.Close>
      </div>
      {step.kind === "file" && <FileStep error={step.error} onFile={(f) => void readFile(f)} />}
      {step.kind === "choose" && <ChooseStep library={step.library} fileName={step.fileName} defaultTarget={defaultTarget} onBack={() => setStep({ kind: "file", error: null })} onImport={(p, t) => void run(p, t)} />}
      {step.kind === "importing" && <ProgressStep playlist={step.playlist} done={step.done} current={step.current} waiting={step.waiting} />}
      {step.kind === "done" && <DoneStep summary={step.summary} onClose={onClose} />}
    </>
  );
}

function FileStep({ error, onFile }: { error: string | null; onFile: (file: File) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-[#a855f7]/40 px-4 py-8 text-center transition-colors hover:border-[#a855f7]/70 hover:bg-[#a855f7]/10 focus-within:ring-2 focus-within:ring-[#a855f7]/50">
        <FileUp className="size-6 text-[#c084fc]" />
        <span className="text-sm font-semibold text-foreground">Choose your rekordbox.xml</span>
        <span className="text-xs text-muted-foreground">In Rekordbox: File → Export Collection in xml format</span>
        <input
          type="file"
          accept=".xml,text/xml,application/xml"
          className="sr-only"
          aria-label="Rekordbox XML file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onFile(file);
            e.target.value = "";
          }}
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}

type TargetChoice = "append" | "replace" | "pool";

function ChooseStep({
  library,
  fileName,
  defaultTarget,
  onBack,
  onImport,
}: {
  library: RekordboxLibrary;
  fileName: string;
  defaultTarget: ImportTarget;
  onBack: () => void;
  onImport: (playlist: RekordboxPlaylist, target: ImportTarget) => void;
}) {
  const playlists = library.playlists.filter((p) => p.tracks.length > 0);
  const [index, setIndex] = useState(0);
  const [choice, setChoice] = useState<TargetChoice>(defaultTarget.kind === "pool" ? "pool" : defaultTarget.mode);
  const [gigs, setGigs] = useState<Gig[] | null>(null);
  const [gigId, setGigId] = useState(defaultTarget.kind === "pool" ? defaultTarget.gigId : "");

  useEffect(() => {
    if (choice !== "pool" || gigs) return;
    let live = true;
    fetchGigs()
      .then((list) => {
        if (!live) return;
        setGigs(list);
        setGigId((id) => id || list[0]?.id || "");
      })
      .catch(() => live && setGigs([]));
    return () => {
      live = false;
    };
  }, [choice, gigs]);

  const playlist = playlists[index];
  const gigName = gigs?.find((g) => g.id === gigId)?.name ?? (defaultTarget.kind === "pool" && defaultTarget.gigId === gigId ? defaultTarget.gigName : "");
  const target: ImportTarget | null = choice === "pool" ? (gigId ? { kind: "pool", gigId, gigName } : null) : { kind: "set", mode: choice };

  if (playlists.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">Every playlist in {fileName} is empty.</p>
        <button type="button" onClick={onBack} className={cn(SECONDARY_BUTTON_CLASS, "w-fit")} style={cohesiveSurfaceStyle()}>
          Choose another file
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-col gap-4">
      <div className="flex min-h-0 flex-col gap-2">
        <p className={EYEBROW_CLASS}>
          Playlist · {fileName} · {library.tracks.length} tracks in the collection
        </p>
        <div role="radiogroup" aria-label="Playlist" className="scrollbar-hide -mx-1 flex max-h-56 min-h-0 flex-col gap-1 overflow-y-auto px-1">
          {playlists.map((p, i) => (
            <button
              key={`${playlistLabel(p)}-${i}`}
              type="button"
              role="radio"
              aria-checked={i === index}
              onClick={() => setIndex(i)}
              className={cn(
                "flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
                i === index ? "border-[#a855f7]/60 bg-[#a855f7]/15" : "border-transparent hover:bg-white/5"
              )}
            >
              <ListMusic className={cn("size-4 flex-shrink-0", i === index ? "text-[#c084fc]" : "text-muted-foreground")} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-foreground">{p.name}</span>
                {p.path.length > 0 && (
                  <span className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
                    <Folder className="size-3" />
                    {p.path.join(" / ")}
                  </span>
                )}
              </span>
              <span className="flex-shrink-0 text-xs tabular-nums text-muted-foreground">
                {p.tracks.length} {p.tracks.length === 1 ? "track" : "tracks"}
                {p.missing > 0 && ` · ${p.missing} missing`}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <p className={EYEBROW_CLASS}>Into</p>
        <div role="radiogroup" aria-label="Import into" className="grid gap-1.5 sm:grid-cols-3">
          {(
            [
              ["append", "Add to the set", "After the working set's tracks"],
              ["replace", "Replace the set", "A new working set"],
              ["pool", "A gig's pool", "Up to 50, the rest on the bench"],
            ] as const
          ).map(([id, label, hint]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={choice === id}
              onClick={() => setChoice(id)}
              className={cn(
                "flex flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
                choice === id ? "border-[#a855f7]/60 bg-[#a855f7]/15" : "border-border hover:border-[#a855f7]/40 hover:bg-[#a855f7]/10"
              )}
            >
              <span className="text-xs font-semibold text-foreground">{label}</span>
              <span className="text-[11px] leading-snug text-muted-foreground">{hint}</span>
            </button>
          ))}
        </div>
        {choice === "pool" && (
          <label className="flex flex-col gap-1">
            <span className="sr-only">Gig</span>
            {gigs == null && defaultTarget.kind !== "pool" ? (
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" /> Loading your gigs…
              </span>
            ) : (
              <select value={gigId} onChange={(e) => setGigId(e.target.value)} className={FIELD_CLASS} aria-label="Gig">
                {defaultTarget.kind === "pool" && !gigs?.some((g) => g.id === defaultTarget.gigId) && <option value={defaultTarget.gigId}>{defaultTarget.gigName}</option>}
                {(gigs ?? []).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            )}
            {gigs?.length === 0 && defaultTarget.kind !== "pool" && <span className="text-xs text-muted-foreground">No gigs yet. Create one under Dig first.</span>}
          </label>
        )}
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <button type="button" onClick={onBack} className={SECONDARY_BUTTON_CLASS} style={cohesiveSurfaceStyle()}>
          Another file
        </button>
        <button type="button" disabled={!playlist || !target} onClick={() => playlist && target && onImport(playlist, target)} className={cn(ACCENT_BUTTON_CLASS, "px-4 py-2.5")}>
          {!playlist
            ? "Import"
            : target?.kind === "pool" && playlist.tracks.length > POOL_IMPORT_MAX
              ? `Import the first ${POOL_IMPORT_MAX} tracks`
              : `Import ${playlist.tracks.length} ${playlist.tracks.length === 1 ? "track" : "tracks"}`}
        </button>
      </div>
    </div>
  );
}

function ProgressStep({ playlist, done, current, waiting }: { playlist: RekordboxPlaylist; done: number; current: string; waiting?: string }) {
  const total = playlist.tracks.length;
  return (
    <div className="flex flex-col gap-3" role="status" aria-live="polite">
      <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Loader2 className="size-4 animate-spin text-[#c084fc]" />
        Matching {Math.min(done + 1, total)} of {total} from “{playlist.name}”
      </p>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
        <div className="h-full rounded-full bg-gradient-to-r from-[#a855f7] to-[#3b82f6] transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${(done / total) * 100}%` }} />
      </div>
      <p className="truncate text-xs text-muted-foreground">
        Search → BPM and key → Camelot · {current || "starting…"}
      </p>
      {waiting && <p className="text-xs text-amber-300/90">{waiting}</p>}
    </div>
  );
}

function DoneStep({ summary, onClose }: { summary: ImportSummary; onClose: () => void }) {
  const { target, matched, unmatched, added, benched, skipped, leftOut } = summary;
  const lines =
    target.kind === "set"
      ? [
          `${added} ${added === 1 ? "track" : "tracks"} ${target.mode === "replace" ? "in the new working set" : "added to the working set"}`,
          `${matched} matched with BPM, key and artwork${unmatched > 0 ? `; ${unmatched} kept with Rekordbox's own BPM and key` : ""}`,
          ...(skipped > 0 ? [`${skipped} already in the set`] : []),
        ]
      : [
          `${added} added to ${target.gigName || "the gig"}'s pool${benched > 0 ? `, ${benched} on the bench` : ""}`,
          `${matched} matched with BPM, key and artwork`,
          ...(skipped > 0 ? [`${skipped} skipped (already in the pool, or not found by search)`] : []),
          ...(leftOut > 0 ? [`Only the first ${POOL_IMPORT_MAX} were looked up; ${leftOut} more left out (import them in a second playlist)`] : []),
        ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-2.5">
        <CheckCircle2 className="mt-0.5 size-5 flex-shrink-0 text-emerald-400" />
        <div>
          <p className="text-sm font-semibold text-foreground">Imported “{summary.playlist}”</p>
          <ul className="mt-1 flex flex-col gap-0.5 text-sm text-muted-foreground">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onClose} className={SECONDARY_BUTTON_CLASS} style={cohesiveSurfaceStyle()}>
          Close
        </button>
        {target.kind === "set" ? (
          <Link href="/setlist" onClick={onClose} className={ACCENT_BUTTON_CLASS}>
            Open the Set Planner
            <ArrowRight className="size-4" />
          </Link>
        ) : (
          <Link href={`/gigs/${target.gigId}`} onClick={onClose} className={ACCENT_BUTTON_CLASS}>
            Open the gig
            <ArrowRight className="size-4" />
          </Link>
        )}
      </div>
    </div>
  );
}
