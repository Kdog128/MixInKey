"use client";

import { Popover } from "@base-ui/react/popover";
import { ExternalLink } from "lucide-react";
import { providerLabel } from "@/lib/dig/confidence";
import type { DigTrack } from "@/lib/dig/model";
import { confidenceTooltip } from "@/lib/dig/view";
import { linkOut } from "@/lib/track-links";
import { cn } from "@/lib/utils";

const DOT: Record<string, string> = { high: "bg-emerald-400", medium: "bg-amber-400", low: "bg-red-400" };

const reading = (bpm?: number | null, camelot?: string | null) =>
  [bpm != null ? `${Math.round(bpm)} BPM` : null, camelot].filter(Boolean).join(", ");

/**
 * The confidence dot + label (lime/amber/red as in Krate). Tapping or
 * hovering opens the explanation and every source: web pages (links) and
 * MixInKey's provider readings.
 */
export function Confidence({ track, className }: { track: DigTrack; className?: string }) {
  const level = track.confidence ?? "unknown";
  return (
    <Popover.Root>
      <Popover.Trigger
        openOnHover
        delay={250}
        aria-label={`BPM/key confidence: ${level}. Show sources`}
        className={cn(
          "inline-flex min-h-6 items-center gap-1.5 rounded-full px-1.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-muted-foreground transition-colors",
          "hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50 data-[popup-open]:bg-white/10 data-[popup-open]:text-foreground",
          className
        )}
      >
        <span className={cn("size-1.5 rounded-full", DOT[level] ?? "bg-zinc-500")} aria-hidden="true" />
        {level}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} className="z-[250]">
          <Popover.Popup className="w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-popover p-3 text-xs text-popover-foreground shadow-2xl outline-none">
            <Popover.Title className="font-semibold text-foreground">{confidenceTooltip(track.confidence)}</Popover.Title>
            {track.note && <Popover.Description className="mt-1 leading-snug text-muted-foreground">{track.note}</Popover.Description>}
            {track.sources.length > 0 && (
              <ul className="mt-2.5 flex flex-col gap-1 border-t border-border/60 pt-2.5" aria-label="Sources">
                {track.sources.map((source, i) => (
                  <li key={`${source.label}-${i}`} className="flex items-baseline justify-between gap-3">
                    {source.url ? (
                      <a href={source.url} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 font-medium text-[#c084fc] hover:text-[#d8b4fe]">
                        <span className="truncate">{source.label}</span>
                        <ExternalLink className="size-3 flex-shrink-0" aria-hidden="true" />
                      </a>
                    ) : (
                      <span className="truncate font-medium text-foreground">{source.kind === "provider" ? providerLabel(source.label) : source.label}</span>
                    )}
                    <span className="flex-shrink-0 font-mono text-muted-foreground">{reading(source.bpm, source.camelot) || "—"}</span>
                  </li>
                ))}
              </ul>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * Up to two web sources as links on very wide rows, like Krate's (every source is in the confidence popover).
 * SoundCloud and Hypeddit pages have their own icons (`TrackLinkOuts`), so they're left out here.
 */
export function SourceLinks({ track }: { track: DigTrack }) {
  const web = track.sources.filter((s) => s.kind === "web" && s.url && !linkOut(s.url)).slice(0, 2);
  if (web.length === 0) return null;
  return (
    <>
      {web.map((source, i) => (
        <a
          key={`${source.label}-${i}`}
          href={source.url}
          target="_blank"
          rel="noreferrer"
          className="hidden items-center gap-0.5 rounded text-[11px] text-muted-foreground transition-colors hover:text-[#c084fc] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50 @4xl:inline-flex"
        >
          {source.label}
          <ExternalLink className="size-2.5" aria-hidden="true" />
        </a>
      ))}
    </>
  );
}
