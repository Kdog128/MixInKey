"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Check, ChevronDown, Undo2, Wand2, X } from "lucide-react";
import { getKeyCompatStyle, parseMusicalKeyString } from "@/lib/camelot";
import { findRmxMoments, studioTaskHref, type MomentKind, type RmxMoment } from "@/lib/rmx/moments";
import { useMomentStatus } from "@/lib/rmx/status";
import type { SetlistTrack } from "@/lib/setlist";
import { COHESIVE_INNER_CARD_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const KIND: Record<MomentKind, { label: string; style: ReturnType<typeof getKeyCompatStyle> }> = {
  clash: { label: "Clash rescue", style: getKeyCompatStyle("incompatible") },
  lift: { label: "Energy lift", style: getKeyCompatStyle("energy_boost") },
  extend: { label: "Extended edit", style: getKeyCompatStyle("energy_drop") },
  trim: { label: "Trim", style: getKeyCompatStyle("energy_drop") },
  mashup: { label: "Mashup drop", style: { color: "#c084fc", bg: "rgba(168,85,247,0.12)", border: "rgba(168,85,247,0.3)" } },
};

const VISIBLE = 5;

const ACTION_CLASS =
  "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50";

/**
 * "RMX this set": the moments in the planned set worth an edit, a mashup or a
 * key shift, best first, with a prep checklist and a way into the Studio.
 */
export function RmxPanel({ tracks }: { tracks: SetlistTrack[] }) {
  const [status, setStatus] = useMomentStatus();
  const [showAll, setShowAll] = useState(false);
  const [showDismissed, setShowDismissed] = useState(false);
  const moments = useMemo(
    () =>
      findRmxMoments(
        tracks.map((t) => ({
          id: t.spotify_id,
          name: t.name,
          artist: t.artist,
          bpm: t.bpm,
          key: parseMusicalKeyString(t.camelot_label ?? t.musical_key ?? ""),
          durationMs: t.duration_ms,
        }))
      ),
    [tracks]
  );
  const active = moments.filter((m) => status[m.id] !== "dismissed");
  const dismissed = moments.filter((m) => status[m.id] === "dismissed");
  const toPrep = active.filter((m) => m.effort === "studio" && status[m.id] !== "done").length;
  const done = active.filter((m) => status[m.id] === "done").length;
  const shown = showAll ? active : active.slice(0, VISIBLE);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start gap-2.5">
        <Wand2 className="mt-0.5 size-5 flex-shrink-0 text-[#a855f7]" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold tracking-wide text-foreground">RMX this set</h3>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground/80">
            Where a key shift, an edit or a mashup makes the set better. Best first.
          </p>
        </div>
        {moments.length > 0 && (
          <span className="flex-shrink-0 rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
            {toPrep} to prep · {done} done
          </span>
        )}
      </div>

      {active.length === 0 ? (
        <p className="py-2 text-xs text-muted-foreground">
          {moments.length === 0
            ? "Nothing to RMX: every transition mixes and every track has room."
            : "Everything here is dismissed."}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((m) => (
            <MomentRow key={m.id} moment={m} done={status[m.id] === "done"} onStatus={(v) => setStatus(m.id, v)} />
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-3 text-[11px] font-medium">
        {active.length > VISIBLE && (
          <button type="button" onClick={() => setShowAll((v) => !v)} className="inline-flex items-center gap-1 text-[#c084fc] hover:underline">
            {showAll ? "Show fewer" : `Show all ${active.length}`}
            <ChevronDown className={cn("size-3 transition-transform", showAll && "rotate-180")} />
          </button>
        )}
        {dismissed.length > 0 && (
          <button type="button" onClick={() => setShowDismissed((v) => !v)} className="text-muted-foreground hover:text-foreground">
            {showDismissed ? "Hide" : "Show"} dismissed ({dismissed.length})
          </button>
        )}
      </div>

      {showDismissed && dismissed.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {dismissed.map((m) => (
            <li key={m.id} className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="min-w-0 flex-1 truncate line-through">{m.title}</span>
              <button type="button" onClick={() => setStatus(m.id, null)} className="inline-flex items-center gap-1 text-[11px] font-medium text-[#c084fc] hover:underline">
                <Undo2 className="size-3" />
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MomentRow({
  moment,
  done,
  onStatus,
}: {
  moment: RmxMoment;
  done: boolean;
  onStatus: (value: "done" | "dismissed" | null) => void;
}) {
  const kind = KIND[moment.kind];
  return (
    <li
      className={cn(COHESIVE_INNER_CARD_CLASS, "flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-start", done && "opacity-60")}
      style={cohesiveSurfaceStyle()}
    >
      <span
        className="inline-flex w-fit flex-shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider sm:mt-0.5 sm:w-[7.5rem] sm:justify-center"
        style={{ color: kind.style.color, backgroundColor: kind.style.bg, borderColor: kind.style.border }}
      >
        {kind.label}
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn("text-sm font-medium text-foreground", done && "line-through")}>{moment.title}</p>
        <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{moment.fix}</p>
      </div>
      <div className="flex flex-shrink-0 flex-wrap items-center gap-1.5">
        {moment.studio && !done && (
          <Link href={studioTaskHref(moment.studio)} className={cn(ACTION_CLASS, "border-[#a855f7]/30 bg-[#a855f7]/10 text-[#c084fc] hover:border-[#a855f7]/50 hover:bg-[#a855f7]/20")}>
            <Wand2 className="size-3" />
            Open in Studio
          </Link>
        )}
        <button
          type="button"
          aria-pressed={done}
          onClick={() => onStatus(done ? null : "done")}
          className={cn(
            ACTION_CLASS,
            done
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
              : "border-border text-muted-foreground hover:border-emerald-500/30 hover:text-emerald-300"
          )}
        >
          <Check className="size-3" />
          {done ? "Done" : moment.effort === "none" ? "Got it" : "Mark prepped"}
        </button>
        <button
          type="button"
          aria-label={`Dismiss: ${moment.title}`}
          onClick={() => onStatus("dismissed")}
          className="rounded-md p-1.5 text-muted-foreground hover:bg-white/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </li>
  );
}
