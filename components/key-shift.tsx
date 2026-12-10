"use client";

/**
 * Key-shift advice (`lib/key-shift.ts`) in the UI: `KeyShiftChip` and
 * `KeyShiftNote` for Set Planner transitions, `KeyShiftSection` for the
 * Compatibility results.
 */
import { useId, useState } from "react";
import { ChevronDown, SlidersVertical } from "lucide-react";
import { CollapsibleSection } from "@/components/collapsible-section";
import { getKeyCompatibility, getKeyCompatStyle, type CamelotKey } from "@/lib/camelot";
import {
  MAX_KEY_SHIFT,
  describeBeatmatchDrift,
  describeFaderMove,
  describeKeyShift,
  formatSemitones,
  getEnergyMoves,
  keysClash,
  suggestKeyShift,
  type KeyShift,
} from "@/lib/key-shift";
import { cn } from "@/lib/utils";

/**
 * "Shift +1 → 5A" pill with the full advice on hover or focus. Sits under the
 * mix badge in Set Planner rows (desktop); `KeyShiftNote` is the touch version.
 */
export function KeyShiftChip({
  from,
  shift,
  bpm,
  track = "the next track",
}: {
  from: CamelotKey;
  shift: KeyShift;
  /** Incoming track BPM, for the key-lock-off tempo. */
  bpm: number | null;
  track?: string;
}) {
  const tooltipId = useId();
  const style = getKeyCompatStyle(shift.compat.type);

  return (
    <span className="relative group inline-flex">
      <span
        tabIndex={0}
        aria-describedby={tooltipId}
        className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-[3px] text-[10px] leading-none font-semibold cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
        style={{ color: style.color, backgroundColor: style.bg, borderColor: style.border }}
      >
        <SlidersVertical className="size-3" aria-hidden />
        Shift {formatSemitones(shift.semitones)} → {shift.key.label}
      </span>
      <span
        id={tooltipId}
        role="tooltip"
        className="pointer-events-none absolute top-[calc(100%+6px)] left-1/2 -translate-x-1/2 z-50 w-max max-w-[15rem] px-2.5 py-1.5 rounded-md border border-border bg-popover text-popover-foreground text-[11px] leading-snug text-center shadow-lg opacity-0 invisible group-hover:opacity-100 group-hover:visible group-focus-within:opacity-100 group-focus-within:visible transition-opacity duration-150"
      >
        {describeKeyShift(from, shift, track)} Key lock off: {describeFaderMove(shift, bpm)}
      </span>
    </span>
  );
}

/** The advice as one sentence with the result's color, for narrow rows and Perform mode. */
export function KeyShiftNote({
  from,
  shift,
  track = "the next track",
  className,
}: {
  from: CamelotKey;
  shift: KeyShift;
  track?: string;
  className?: string;
}) {
  return (
    <p
      className={cn("flex items-start gap-1.5 text-[11px] leading-snug", className)}
      style={{ color: getKeyCompatStyle(shift.compat.type).color }}
    >
      <SlidersVertical className="mt-px size-3 flex-shrink-0" aria-hidden />
      {describeKeyShift(from, shift, track)}
    </p>
  );
}

/**
 * Compatibility results section: the smallest key shift, its tempo cost, and
 * optional energy moves. Collapsible (`id="keyShift"`); the caller's layout
 * opens it by default only when the keys clash.
 */
export function KeyShiftSection({
  from,
  to,
  fromBpm,
  toBpm,
}: {
  from: CamelotKey;
  to: CamelotKey;
  fromBpm: number | null;
  toBpm: number | null;
}) {
  const [movesOpen, setMovesOpen] = useState(false);
  const movesId = useId();
  const shift = suggestKeyShift(from, to, toBpm);
  const moves = getEnergyMoves(from, to, toBpm).filter((move) => move.shift);
  const clash = keysClash(from, to);
  const drift =
    fromBpm != null && toBpm != null ? describeBeatmatchDrift(fromBpm, toBpm, shift) : null;
  const keyLockOff = [shift && describeFaderMove(shift, toBpm), drift].filter(Boolean).join(" ");

  return (
    <CollapsibleSection
      id="keyShift"
      title="Key Shift"
      icon={SlidersVertical}
      summary={
        shift
          ? `Shift Track 2 ${formatSemitones(shift.semitones)} → ${shift.key.label}`
          : clash
            ? "Use a bridge track"
            : "No shift needed"
      }
      warning={clash ? getKeyCompatStyle(getKeyCompatibility(from, to).type).color : null}
      actions={
        moves.length > 0 && (
          <button
            type="button"
            onClick={() => setMovesOpen((open) => !open)}
            aria-expanded={movesOpen}
            aria-controls={movesId}
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
              movesOpen
                ? "border-[#a855f7]/40 bg-[#a855f7]/10 text-[#c084fc]"
                : "border-border text-muted-foreground hover:border-[#a855f7]/40 hover:bg-[#a855f7]/10 hover:text-[#c084fc]"
            )}
          >
            Energy moves
            <ChevronDown
              className={cn("size-3 opacity-60 transition-transform motion-reduce:transition-none", movesOpen && "rotate-180")}
            />
          </button>
        )
      }
      bodyClassName="flex flex-col gap-2"
    >
      {shift ? (
        <p className="text-sm" style={{ color: getKeyCompatStyle(shift.compat.type).color }}>
          {describeKeyShift(from, shift)}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          {clash
            ? `No shift within ±${MAX_KEY_SHIFT} semitones fixes ${from.label} → ${to.label}. Use a bridge track.`
            : `No shift needed: ${from.label} → ${to.label} already mixes.`}
        </p>
      )}

      {(shift || keyLockOff) && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs leading-snug">
          {shift && (
            <>
              <dt className="font-medium text-muted-foreground">Key lock on</dt>
              <dd className="text-foreground/85">
                Tempo stays {toBpm != null ? `at ${toBpm} BPM` : "put"}.
              </dd>
            </>
          )}
          {keyLockOff && (
            <>
              <dt className="font-medium text-muted-foreground">Key lock off</dt>
              <dd className="text-foreground/85">{keyLockOff}</dd>
            </>
          )}
        </dl>
      )}

      {movesOpen && (
        <ul id={movesId} className="mt-1 flex flex-col gap-2.5 border-t border-border/50 pt-3">
          {moves.map((move) => {
            const style = getKeyCompatStyle(move.steps > 0 ? "energy_boost" : "energy_drop");
            const s = move.shift!.semitones;
            return (
              <li key={move.steps} className="flex items-start gap-3">
                <span
                  className="mt-px inline-flex w-[4.75rem] flex-shrink-0 justify-center rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                  style={{ color: style.color, backgroundColor: style.bg, borderColor: style.border }}
                >
                  {move.label}
                </span>
                <div className="min-w-0">
                  <p className="text-xs text-foreground">
                    {s === 0
                      ? `Track 2 already lands on ${move.target.label}`
                      : `Shift Track 2 ${formatSemitones(s)} → ${move.target.label}`}
                  </p>
                  <p className="text-[11px] leading-snug text-muted-foreground">{move.description}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </CollapsibleSection>
  );
}
