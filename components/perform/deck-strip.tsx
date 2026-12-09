"use client";

import { Pause, Play } from "lucide-react";
import { getStatBadgeStyle } from "@/lib/camelot";
import type { DeckId } from "@/lib/midi/mapping";
import { DECKS, confidenceLabel } from "@/lib/midi/mixer";
import type { SyncState } from "@/lib/midi/sync";
import { cn } from "@/lib/utils";

/** Deck colors match Track 1 / Track 2 on the Compatibility page. */
export const DECK_COLOR: Record<DeckId, string> = { 1: "#a855f7", 2: "#3b82f6" };

const CONFIDENCE_SCORE = { High: 85, Medium: 60, Low: 30 } as const;

/**
 * Small live view of the two decks: which one the room hears, each deck's
 * level, the crossfader and how sure the inference is. For Perform mode and
 * the Set Planner's Live sync panel.
 */
export function DeckStrip({
  sync,
  trackTitle,
}: {
  sync: SyncState;
  /** "#4 Bongo Fever" for a set position. */
  trackTitle: (position: number) => string;
}) {
  const { reading, mixer } = sync;
  const label = confidenceLabel(reading.confidence);
  const style = getStatBadgeStyle(CONFIDENCE_SCORE[label]);
  const crossfader = mixer.crossfader;

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_minmax(0,1fr)] sm:items-center sm:gap-3">
        {DECKS.map((deck) => {
          const d = mixer.decks[deck];
          const live = reading.deck === deck;
          const position = sync.deckTrack[deck];
          const color = DECK_COLOR[deck];
          return (
            <div
              key={deck}
              className={cn(
                "min-w-0 rounded-xl border px-3 py-2.5 transition-colors",
                deck === 2 && "sm:order-3",
                !live && "border-border"
              )}
              style={
                live
                  ? { borderColor: `${color}80`, backgroundColor: `${color}1a`, boxShadow: `0 0 18px ${color}40` }
                  : undefined
              }
            >
              <div className="flex h-5 items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-widest" style={{ color }}>
                  Deck {deck}
                </span>
                {live && (
                  <span
                    className="ml-auto inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white"
                    style={{ backgroundColor: color }}
                  >
                    <span className="size-1.5 rounded-full bg-white motion-safe:animate-pulse" />
                    LIVE
                  </span>
                )}
              </div>
              <p className="mt-1 truncate text-sm font-medium text-foreground" title={position != null ? trackTitle(position) : undefined}>
                {position != null ? trackTitle(position) : "No set track yet"}
              </p>
              <div className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
                {d.playing ? <Play className="size-3" /> : <Pause className="size-3" />}
                <span className="w-14 flex-shrink-0">{d.playing ? "Playing" : d.cueHeld ? "Cue" : "Paused"}</span>
                <span
                  role="meter"
                  aria-label={`Deck ${deck} level`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(reading.levels[deck] * 100)}
                  className="relative h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white/10"
                >
                  <span
                    className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-150"
                    style={{ width: `${reading.levels[deck] * 100}%`, backgroundColor: color }}
                  />
                </span>
                {d.fader == null && (
                  <span title="Move this channel fader once so MixInKey can read it">fader ?</span>
                )}
              </div>
            </div>
          );
        })}

        <div className="col-span-2 flex flex-col gap-1 px-1 sm:order-2 sm:col-span-1 sm:px-0">
          <span className="text-center text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
            Crossfader
          </span>
          <span
            role="meter"
            aria-label="Crossfader position"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={crossfader == null ? undefined : Math.round(crossfader * 100)}
            className="relative h-1.5 rounded-full"
            style={{ background: `linear-gradient(90deg, ${DECK_COLOR[1]}66, ${DECK_COLOR[2]}66)` }}
          >
            <span
              className={cn(
                "absolute top-1/2 h-3.5 w-2 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-white shadow transition-[left] duration-150",
                crossfader == null && "opacity-40"
              )}
              style={{ left: `${(crossfader ?? 0.5) * 100}%` }}
            />
          </span>
          <span className="flex justify-between text-[10px] text-muted-foreground">
            <span>1</span>
            {crossfader == null && <span title="Move the crossfader once so MixInKey can read it">?</span>}
            <span>2</span>
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        {reading.deck == null ? (
          <span className="rounded-full border border-border px-2 py-0.5 font-semibold text-muted-foreground">
            No deck live
          </span>
        ) : (
          <span
            className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-semibold"
            style={{ color: style.color, backgroundColor: style.bg, borderColor: style.border }}
            title="How sure MixInKey is about the live deck. It drops mid-blend, when a fader position is unknown, and when a deck plays past its track's length."
          >
            <span className="size-1.5 rounded-full" style={{ backgroundColor: style.color }} />
            {label} confidence · {Math.round(reading.confidence * 100)}%
          </span>
        )}
        {reading.mixing && (
          <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">Blending</span>
        )}
      </div>
    </div>
  );
}
