"use client";

import { useRef, useState } from "react";
import { Check, ExternalLink, FolderOpen, Loader2, RefreshCw } from "lucide-react";
import type { LibraryMatchState } from "@/components/prep/use-library-match";
import { BEATPORT_LIMIT, beatportSearchUrl } from "@/lib/export/buy-list";
import { isOwned } from "@/lib/library/match";
import type { PrepSubject } from "@/lib/prep/model";
import { SECONDARY_BUTTON_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

type Filter = "buy" | "owned" | "all";
type Scope = "subject" | "all";

const pill = (on: boolean) => cn("rounded-full px-2.5 py-1 font-medium transition-colors", on ? "bg-[#a855f7]/20 text-[#e9d5ff]" : "text-muted-foreground hover:text-foreground");

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/**
 * "All tracks owned": pick the music folder (File System Access, or a
 * folder input), watch the tags being read, then "You own 32 of 50; 18 to
 * buy." with each track owned (its file) or missing (a Beatport search
 * link). Counts what the checklist checks (the set when the gig has one),
 * with a switch to the set and pool together. Files never leave the browser.
 */
export function LibraryPanel({ library, subject }: { library: LibraryMatchState; subject: PrepSubject }) {
  const input = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState<Filter>("buy");
  const [scope, setScope] = useState<Scope>("subject");
  const { status, matches } = library;
  const scoped = subject.kind === "set" && subject.all.length > subject.tracks.length;
  const tracks = scope === "all" ? subject.all : subject.tracks;
  const where = !scoped ? "" : scope === "all" ? " in the set and pool" : " in the set";

  const choose = () => (library.canPickFolder ? void library.pickFolder() : input.current?.click());
  const folderInput = (
    <input
      ref={input}
      type="file"
      // @ts-expect-error -- `webkitdirectory` is a non-standard attribute every current browser supports.
      webkitdirectory=""
      multiple
      className="sr-only"
      tabIndex={-1}
      aria-hidden="true"
      onChange={(e) => {
        if (e.target.files?.length) void library.scanPicked(e.target.files);
        e.target.value = "";
      }}
    />
  );

  if (status.kind === "loading") return <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Looking for your last scan" />;

  if (status.kind === "scanning") {
    const { progress } = status;
    const fraction = progress && progress.total > 0 ? progress.done / progress.total : 0;
    return (
      <div className="flex flex-col gap-1.5" role="status" aria-label="Scanning your music folder">
        <p className="flex items-center gap-2 text-xs text-foreground">
          <Loader2 className="size-3.5 animate-spin text-[#c084fc]" />
          {progress ? `Reading tags: ${progress.done.toLocaleString()} of ${progress.total.toLocaleString()}` : "Listing your folder…"}
        </p>
        <div className="h-1 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-gradient-to-r from-[#a855f7] to-[#3b82f6] transition-[width]" style={{ width: `${Math.round(fraction * 100)}%` }} />
        </div>
        {progress?.path && <p className="truncate font-mono text-[11px] text-muted-foreground">{progress.path}</p>}
      </div>
    );
  }

  if (status.kind !== "ready" || !library.library) {
    return (
      <div className="flex flex-col items-start gap-2.5">
        <p className="text-xs leading-relaxed text-muted-foreground">
          Pick the folder your tracks live in (your Beatport downloads, or Rekordbox&apos;s music folder). MixInKey reads only their tags, here in your browser: no file is uploaded.
        </p>
        <button type="button" onClick={choose} className={SECONDARY_BUTTON_CLASS} style={cohesiveSurfaceStyle()}>
          <FolderOpen className="size-4" />
          Choose your music folder
        </button>
        {folderInput}
        {status.kind === "error" && <p role="alert" className="text-xs text-red-400">{status.message}</p>}
      </div>
    );
  }

  const scan = library.library;
  const owned = tracks.filter((t) => isOwned(matches.get(t.key)));
  const toBuy = tracks.length - owned.length;
  const shown = filter === "all" ? tracks : tracks.filter((t) => isOwned(matches.get(t.key)) === (filter === "owned"));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-foreground" data-library-summary>
            {toBuy === 0 ? `You own all ${tracks.length}${where}.` : `You own ${owned.length} of ${tracks.length}${where}; ${toBuy} to buy.`}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            “{scan.folder}” · {scan.files.length.toLocaleString()} audio files · scanned {when(scan.scannedAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void library.rescan().then((ok) => ok || choose())}
            className={cn(SECONDARY_BUTTON_CLASS, "px-2.5 py-1.5 text-xs")}
            style={cohesiveSurfaceStyle()}
          >
            <RefreshCw className="size-3.5" />
            Rescan
          </button>
          <button type="button" onClick={choose} className={cn(SECONDARY_BUTTON_CLASS, "px-2.5 py-1.5 text-xs")} style={cohesiveSurfaceStyle()}>
            <FolderOpen className="size-3.5" />
            Another folder
          </button>
          {folderInput}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div role="tablist" aria-label="Show tracks" className="flex gap-1">
          {(
            [
              ["buy", `To buy · ${toBuy}`],
              ["owned", `Owned · ${owned.length}`],
              ["all", `All · ${tracks.length}`],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={filter === id} onClick={() => setFilter(id)} className={pill(filter === id)}>
              {label}
            </button>
          ))}
        </div>
        {scoped && (
          <div role="radiogroup" aria-label="Count" className="flex gap-1 rounded-full border border-border p-0.5">
            {(
              [
                ["subject", "Set"],
                ["all", "Set + pool"],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" role="radio" aria-checked={scope === id} onClick={() => setScope(id)} className={pill(scope === id)}>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      <ul className="flex max-h-80 flex-col divide-y divide-border/40 overflow-y-auto pr-1" aria-label="Tracks and your files">
        {shown.length === 0 && <li className="py-3 text-xs text-muted-foreground">{filter === "buy" ? "Nothing to buy." : "None yet."}</li>}
        {shown.map((track) => {
          const match = matches.get(track.key) ?? null;
          const have = isOwned(match);
          return (
            <li key={track.key} className="flex items-center gap-2.5 py-2" data-owned={have}>
              {have ? (
                <Check className="size-3.5 flex-shrink-0 text-emerald-300" strokeWidth={3} aria-label="Owned" />
              ) : (
                <span className="size-3.5 flex-shrink-0 rounded-full border border-amber-300/60" aria-label="To buy" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs text-foreground">
                  {track.artist} — {track.title}
                  {scope === "all" && track.inSet && <span className="ml-1.5 text-[10px] uppercase tracking-wide text-[#c084fc]">set</span>}
                </p>
                {match && (
                  <p className={cn("truncate font-mono text-[10px]", have ? "text-muted-foreground" : "text-amber-200/80")} title={match.file.path}>
                    {have ? match.file.path : `Another version: ${match.file.path}`}
                  </p>
                )}
              </div>
              {!have && (
                <a href={beatportSearchUrl(track)} target="_blank" rel="noopener noreferrer" className="inline-flex flex-shrink-0 items-center gap-1 text-[11px] font-medium text-[#c084fc] hover:underline">
                  Beatport
                  <ExternalLink className="size-3" />
                </a>
              )}
            </li>
          );
        })}
      </ul>
      {toBuy > 0 && <p className="text-[11px] leading-relaxed text-muted-foreground">{BEATPORT_LIMIT} Download the buy list as a page or a CSV from Export.</p>}
    </div>
  );
}
