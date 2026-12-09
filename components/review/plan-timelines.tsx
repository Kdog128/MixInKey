"use client";

import { useState } from "react";
import { PHASE_COLORS } from "@/lib/arc-colors";
import { formatDuration } from "@/lib/perform/timing";
import type { PlayedTrack } from "@/lib/review/log";
import type { PlannedSlot, SetReview } from "@/lib/review/review";
import { cn } from "@/lib/utils";

const FATE_LABEL: Record<PlannedSlot["fate"], string> = { played: "Played", skipped: "Skipped", unplayed: "Not reached" };
const SOURCE_LABEL: Record<PlayedTrack["source"], string> = { plan: "From the plan", off_plan: "Off-plan", request: "Guest request" };
const LANE = 40;
const GAP = 34;

/** Round tick spacing for a set this long: every 10, 15 or 30 minutes. */
function tickEvery(totalMs: number): number {
  const minutes = totalMs / 60_000;
  return (minutes <= 60 ? 10 : minutes <= 150 ? 15 : 30) * 60_000;
}

/**
 * Planned vs played as two timelines on one clock: the plan's slots at their
 * planned times above, the set as it was played below, each block coloured by
 * where it sat in the night (blue building, red peak, purple comedown — the
 * Energy Arc's colour language). A line joins each planned track to where it
 * was played, so a swap shows as crossing lines; skipped and never-reached
 * slots are hatched, off-plan picks and requests carry a marker.
 */
export function PlanTimelines({ review }: { review: SetReview }) {
  const [focus, setFocus] = useState<{ lane: "planned" | "played"; index: number } | null>(null);
  const total = Math.max(review.length.planned_ms, review.length.played_ms, 1);
  const x = (ms: number) => (ms / total) * 100;
  const every = tickEvery(total);
  const ticks = Array.from({ length: Math.floor(total / every) + 1 }, (_, i) => i * every);
  const plannedPhase = review.curve.planned.map((p) => p.phase);
  const playedPhase = review.curve.played.map((p) => p.phase);
  const linked = (slot: PlannedSlot) => focus && ((focus.lane === "planned" && focus.index === slot.index) || (focus.lane === "played" && focus.index === slot.played_position));
  const described = focus ? (focus.lane === "planned" ? describePlanned(review.planned[focus.index]) : describePlayed(review.played[focus.index])) : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto pb-1">
        <div className="grid min-w-[36rem] grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3" onMouseLeave={() => setFocus(null)}>
          <LaneLabel title="Planned" detail={formatDuration(review.length.planned_ms)} />
          <div className="relative" style={{ height: LANE }} role="group" aria-label="Planned running order">
            {review.planned.map((slot) => (
              <Block
                key={slot.index}
                left={x(slot.offset)}
                width={x(slot.ms)}
                color={PHASE_COLORS[plannedPhase[slot.index]]}
                hatched={slot.fate !== "played"}
                active={!!linked(slot)}
                label={String(slot.index + 1)}
                description={describePlanned(slot)}
                onFocus={() => setFocus({ lane: "planned", index: slot.index })}
                testId={`planned-${slot.fate}`}
              />
            ))}
          </div>

          <span aria-hidden="true" />
          <svg className="w-full overflow-visible" style={{ height: GAP }} viewBox={`0 0 100 ${GAP}`} preserveAspectRatio="none" aria-hidden="true">
            {review.planned.flatMap((slot) => {
              const played = slot.played_position != null ? review.played[slot.played_position] : null;
              if (!played) return [];
              const [x1, x2] = [x(slot.offset + slot.ms / 2), x(played.offset + played.ms / 2)];
              const on = linked(slot);
              return [
                <path
                  key={slot.index}
                  d={`M ${x1} 0 C ${x1} ${GAP / 2}, ${x2} ${GAP / 2}, ${x2} ${GAP}`}
                  fill="none"
                  stroke={on ? "#fff" : "rgba(255,255,255,0.28)"}
                  strokeWidth={on ? 2 : 1.25}
                  vectorEffect="non-scaling-stroke"
                />,
              ];
            })}
          </svg>

          <LaneLabel title="Played" detail={formatDuration(review.length.played_ms)} />
          <div className="relative" style={{ height: LANE }} role="group" aria-label="Played running order">
            {review.played.map((track) => (
              <Block
                key={track.position}
                left={x(track.offset)}
                width={x(track.ms)}
                color={PHASE_COLORS[playedPhase[track.position]]}
                marker={track.source === "plan" ? null : track.source}
                active={focus?.lane === "played" ? focus.index === track.position : focus?.lane === "planned" && review.planned[focus.index]?.played_position === track.position}
                label={String(track.position + 1)}
                description={describePlayed(track)}
                onFocus={() => setFocus({ lane: "played", index: track.position })}
                testId={`played-${track.source}`}
              />
            ))}
          </div>

          <span aria-hidden="true" />
          <div className="relative mt-1 h-4 text-[10px] tabular-nums text-muted-foreground" aria-hidden="true">
            {ticks.map((ms) => (
              <span key={ms} className={cn("absolute", ms === 0 ? "left-0" : "-translate-x-1/2")} style={ms === 0 ? undefined : { left: `${x(ms)}%` }}>
                {Math.round(ms / 60_000)}m
              </span>
            ))}
          </div>
        </div>
      </div>
      <p className="min-h-[2.5rem] text-xs text-muted-foreground" aria-live="polite">
        {described ?? "Hover or tab through a block to see the track. Lines join each planned track to where it was played; crossing lines are swaps."}
      </p>
      <TimelineLegend />
    </div>
  );
}

function describePlanned(slot: PlannedSlot): string {
  const where = slot.played_position != null ? ` — played ${ordinal(slot.played_position + 1)}` : "";
  return `Planned ${ordinal(slot.index + 1)} at ${formatDuration(slot.offset)}: ${slot.track.name} · ${slot.track.artist} (${facts(slot.track)}). ${FATE_LABEL[slot.fate]}${where}.`;
}

function describePlayed(track: PlayedTrack): string {
  const from = track.request?.guest ? `${SOURCE_LABEL.request} from ${track.request.guest}` : SOURCE_LABEL[track.source];
  return `Played ${ordinal(track.position + 1)} at ${formatDuration(track.offset)} for ${formatDuration(track.ms)}: ${track.track.name} · ${track.track.artist} (${facts(track.track)}). ${from}.`;
}

const facts = (track: { bpm: number | null; camelot_label: string | null }) => [track.bpm ? `${Math.round(track.bpm)} BPM` : "BPM unknown", track.camelot_label ?? "key unknown"].join(", ");

function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";
  return `${n}${suffix}`;
}

function LaneLabel({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flex flex-col justify-center">
      <span className="text-xs font-semibold text-foreground">{title}</span>
      <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{detail}</span>
    </div>
  );
}

function Block({
  left,
  width,
  color,
  hatched = false,
  marker = null,
  active,
  label,
  description,
  onFocus,
  testId,
}: {
  left: number;
  width: number;
  color: string;
  hatched?: boolean;
  marker?: "off_plan" | "request" | null;
  active: boolean;
  label: string;
  description: string;
  onFocus: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      aria-label={description}
      title={description}
      onMouseEnter={onFocus}
      onFocus={onFocus}
      data-testid={testId}
      className={cn(
        "absolute inset-y-0 flex items-center justify-center overflow-hidden rounded-[4px] border text-[10px] font-semibold tabular-nums text-white/90 outline-none transition-[filter,box-shadow]",
        "focus-visible:ring-2 focus-visible:ring-white/80",
        active ? "z-10 brightness-125 ring-2 ring-white/80" : "hover:brightness-125"
      )}
      style={{
        left: `calc(${left}% + 1px)`,
        width: `calc(${width}% - 2px)`,
        borderColor: hatched ? `${color}aa` : "transparent",
        background: hatched ? `repeating-linear-gradient(135deg, ${color}33 0 4px, transparent 4px 8px)` : `${color}cc`,
      }}
    >
      {marker && <span className={cn("absolute inset-x-0 top-0 h-1", marker === "request" ? "bg-emerald-300" : "bg-amber-300")} aria-hidden="true" />}
      <span className={cn(hatched && "text-muted-foreground")}>{label}</span>
    </button>
  );
}

function TimelineLegend() {
  const swatch = "inline-block h-2.5 w-4 rounded-[3px]";
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-muted-foreground" aria-label="Legend">
      <li className="inline-flex items-center gap-1.5">
        <span className={swatch} style={{ background: PHASE_COLORS.building }} aria-hidden="true" />
        Building
      </li>
      <li className="inline-flex items-center gap-1.5">
        <span className={swatch} style={{ background: PHASE_COLORS.peak }} aria-hidden="true" />
        Peak
      </li>
      <li className="inline-flex items-center gap-1.5">
        <span className={swatch} style={{ background: PHASE_COLORS.comedown }} aria-hidden="true" />
        Comedown
      </li>
      <li className="inline-flex items-center gap-1.5">
        <span className={swatch} style={{ background: "repeating-linear-gradient(135deg, rgba(255,255,255,0.35) 0 3px, transparent 3px 6px)" }} aria-hidden="true" />
        Skipped or not reached
      </li>
      <li className="inline-flex items-center gap-1.5">
        <span className="inline-block h-1 w-4 rounded-full bg-amber-300" aria-hidden="true" />
        Off-plan
      </li>
      <li className="inline-flex items-center gap-1.5">
        <span className="inline-block h-1 w-4 rounded-full bg-emerald-300" aria-hidden="true" />
        Guest request
      </li>
    </ul>
  );
}
