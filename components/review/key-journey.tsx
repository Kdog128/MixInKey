"use client";

import { useEffect, useMemo, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { CamelotWheel, camelotWheelPoint } from "@/components/camelot-wheel";
import { parseMusicalKeyString } from "@/lib/camelot";
import { formatDuration } from "@/lib/perform/timing";
import type { KeyMove, SetReview } from "@/lib/review/review";
import { SECONDARY_BUTTON_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

/** Ms per step while the journey plays. */
const STEP_MS = 1100;

const RELATION: Record<KeyMove["relation"], string> = { same: "Same key", compatible: "Compatible", adjacent: "Adjacent", clash: "Clash" };

function moveText(move: KeyMove): string {
  if (move.relation === "same") return "stayed in key";
  const around = move.steps === 0 ? "" : `${move.steps > 0 ? "+" : "−"}${Math.abs(move.steps)} around the wheel`;
  return [around, move.letterChange ? "minor ↔ major" : ""].filter(Boolean).join(", ");
}

/**
 * The set's key journey on the glowing Camelot wheel: the path through every
 * played key, a marker that walks it track by track (the move it's on lit
 * purple → blue, as on the Compatibility wheel), a step scrubber and a
 * summary of the moves. It plays once on its own; with
 * `prefers-reduced-motion` it doesn't, and the marker jumps instead of
 * gliding — the scrubber still steps through it.
 */
export function KeyJourney({ review }: { review: SetReview }) {
  const { journey, moves } = review.keys;
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const last = journey.length - 1;

  // Play once on arrival unless motion is reduced (the first check runs before the media query reads true on the client).
  useEffect(() => {
    if (reduced || last < 1) return;
    const start = window.setTimeout(() => setPlaying(true), 400);
    return () => window.clearTimeout(start);
  }, [reduced, last]);

  useEffect(() => {
    if (!playing) return;
    if (step >= last) {
      const done = window.setTimeout(() => setPlaying(false), 0);
      return () => window.clearTimeout(done);
    }
    const timer = window.setTimeout(() => setStep((s) => Math.min(s + 1, last)), STEP_MS);
    return () => window.clearTimeout(timer);
  }, [playing, step, last]);

  const points = useMemo(() => journey.map((k) => camelotWheelPoint(parseMusicalKeyString(k.camelot)!)), [journey]);
  const summary = useMemo(() => {
    const counts = new Map<KeyMove["relation"], number>();
    for (const move of moves) counts.set(move.relation, (counts.get(move.relation) ?? 0) + 1);
    return (["same", "compatible", "adjacent", "clash"] as const).flatMap((r) => (counts.get(r) ? [{ relation: r, count: counts.get(r)! }] : []));
  }, [moves]);

  if (journey.length === 0) {
    return <p className="text-sm text-muted-foreground">No keys were logged for the tracks played, so there's no journey to draw.</p>;
  }

  const current = journey[step];
  const previous = step > 0 ? journey[step - 1] : null;
  const move = step > 0 ? moves[step - 1] : null;
  const track = review.played[current.position].track;
  const path = (upTo: number) => points.slice(0, upTo + 1).map((p, i) => `${i ? "L" : "M"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const here = points[step];

  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-start md:gap-6" data-testid="key-journey" data-step={step}>
      <div className="mx-auto w-full max-w-[17.5rem] md:mx-0 md:flex-shrink-0">
        <CamelotWheel glow legend={false} keyA={previous ? parseMusicalKeyString(previous.camelot) : null} keyB={parseMusicalKeyString(current.camelot)}>
          <path d={path(last)} fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth={2} strokeDasharray="4 5" strokeLinejoin="round" />
          <path d={path(step)} fill="none" stroke="#e9d5ff" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
          {points.map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r={i <= step ? 4 : 3} fill={i <= step ? "#f5f3ff" : "rgba(255,255,255,0.35)"} />
          ))}
          <g style={{ transform: `translate(${here.x}px, ${here.y}px)`, transition: reduced ? "none" : `transform ${STEP_MS * 0.6}ms cubic-bezier(.4,0,.2,1)` }}>
            <circle r={11} fill="none" stroke="#fff" strokeWidth={2.5} />
            <circle r={5} fill="#fff" />
          </g>
        </CamelotWheel>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div aria-live="polite">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
            Key {step + 1} of {journey.length} · {formatDuration(current.offset)}
          </p>
          <p className="mt-1 text-lg font-semibold text-foreground">
            {previous && move ? (
              <>
                {previous.camelot} → {current.camelot}
                <span className="ml-2 text-sm font-medium text-muted-foreground">{RELATION[move.relation]}{moveText(move) && move.relation !== "same" ? ` · ${moveText(move)}` : ""}</span>
              </>
            ) : (
              <>Opened in {current.camelot}</>
            )}
          </p>
          <p className="truncate text-sm text-muted-foreground">
            {track.name} · {track.artist}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => (step >= last ? (setStep(0), setPlaying(true)) : setPlaying((p) => !p))}
            className={cn(SECONDARY_BUTTON_CLASS, "px-2.5 py-1.5 text-xs")}
            style={cohesiveSurfaceStyle()}
            disabled={last < 1}
          >
            {playing ? <Pause className="size-3.5" /> : step >= last && last > 0 ? <RotateCcw className="size-3.5" /> : <Play className="size-3.5" />}
            {playing ? "Pause" : step >= last && last > 0 ? "Replay" : "Play"}
          </button>
          <input
            type="range"
            min={0}
            max={last}
            value={step}
            onChange={(e) => {
              setPlaying(false);
              setStep(Number(e.target.value));
            }}
            aria-label="Step through the key journey"
            aria-valuetext={`Key ${step + 1} of ${journey.length}: ${current.camelot}`}
            className="h-1.5 min-w-0 flex-1 cursor-pointer accent-[#a855f7]"
            disabled={last < 1}
          />
        </div>

        {summary.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Key moves">
            {summary.map(({ relation, count }) => (
              <li key={relation} className={cn("rounded-full border px-2 py-0.5 text-[11px] font-medium", relation === "clash" ? "border-red-400/40 text-red-300" : "border-border text-muted-foreground")}>
                {RELATION[relation]} × {count}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
