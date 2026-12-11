"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Dices, Wand2 } from "lucide-react";
import { ArcShapePicker, CurveEditor } from "@/components/plan/arc-shape-picker";
import { RekordboxImportButton } from "@/components/plan/rekordbox-import";
import { SetArcPreview } from "@/components/plan/set-arc-preview";
import { Chip } from "@/components/dig/chip";
import type { PoolTrack } from "@/lib/dig/model";
import { readBriefSettings } from "@/lib/dig/brief";
import type { Gig } from "@/lib/gigs/model";
import { ARC_SHAPES, DEFAULT_CUSTOM_CURVE, autoBuild, shapeForVibe, type ArcShape } from "@/lib/plan/auto-build";
import { planTrackFromPool } from "@/lib/plan/client";
import { committedLength, LENGTH_LIMITS, type LengthUnit } from "@/lib/plan/length";
import { isRoughTransition } from "@/lib/plan/transition";
import { buildSetlistTrack, formatSetDuration, getSetlistTracks, setSetlistGig, setSetlistTracks } from "@/lib/setlist";
import { ACCENT_BUTTON_CLASS, EYEBROW_CLASS, FIELD_CLASS, PAGE_SECTION_CARD_CLASS, PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";


const PRESETS: Record<LengthUnit, number[]> = { minutes: [60, 90, 120], tracks: [10, 15, 20] };

const minutesLabel = (ms: number) => {
  const total = Math.round(ms / 60_000);
  return total < 60 ? `${total} min` : `${Math.floor(total / 60)}h${total % 60 ? ` ${total % 60}m` : ""}`;
};

/**
 * The gig page's Plan step: "Build a set from this pool" (or, for a gig
 * started from one seed track, "Build a starting set"): pick a length in
 * minutes or tracks and an arc shape (or draw one), auto-build
 * (`lib/plan/auto-build.ts`), check the result's arc, then open it in the Set
 * Planner linked to this gig, where it stays draggable. Also the way to
 * import a Rekordbox playlist into this gig's pool.
 */
export function GigPlanCard({ gig, pool, onImported }: { gig: Gig; pool: readonly PoolTrack[]; onImported?: () => void }) {
  const router = useRouter();
  const vibe = readBriefSettings(gig.brief_settings).vibe;
  const seeded = Boolean(vibe && Object.keys(vibe).length > 0);
  const [unit, setUnit] = useState<LengthUnit>("minutes");
  const [amount, setAmount] = useState<Record<LengthUnit, number>>({ minutes: 90, tracks: 15 });
  // What's typed in the length field, kept as text until the DJ is done (then clamped).
  const [draft, setDraft] = useState<string | null>(null);
  const [shape, setShape] = useState<ArcShape>(() => shapeForVibe(vibe));
  const [curve, setCurve] = useState<number[]>([...DEFAULT_CUSTOM_CURVE]);
  const [seed, setSeed] = useState(1);
  const [built, setBuilt] = useState(false);

  // Dragging a curve point re-runs the search: deferred, so the drag stays smooth and the set catches up.
  const settledCurve = useDeferredValue(curve);
  const result = useMemo(() => {
    if (!built) return null;
    const length = unit === "minutes" ? { minutes: amount.minutes } : { tracks: amount.tracks };
    return autoBuild(pool.map(planTrackFromPool), { shape, curve: settledCurve, length, seed });
  }, [built, pool, shape, settledCurve, unit, amount, seed]);
  const smooth = result ? result.tracks.slice(1).filter((t, i) => !isRoughTransition(result.tracks[i], t)).length : 0;
  const working = built ? getSetlistTracks().length : 0;
  const shapeInfo = ARC_SHAPES.find((s) => s.id === shape)!;
  const title = seeded ? "Build a starting set" : "Build a set from this pool";

  function commitDraft() {
    if (draft == null) return;
    const n = committedLength(draft, unit);
    if (n != null) setAmount((a) => ({ ...a, [unit]: n }));
    setDraft(null);
  }

  function open() {
    if (!result) return;
    setSetlistTracks(result.tracks.map((t, i) => buildSetlistTrack(t.track, null, i + 1)));
    setSetlistGig({ id: gig.id, name: gig.name });
    router.push(`/setlist?gig=${encodeURIComponent(gig.id)}`);
  }

  return (
    <section aria-labelledby="gig-plan-title" className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-5")} style={cohesiveCardStyle()}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="gig-plan-title" className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Wand2 className="size-4 text-muted-foreground" />
            {title}
          </h2>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted-foreground">
            {pool.length < 2
              ? "Dig a pool first, or bring in a Rekordbox playlist."
              : seeded
                ? "From your seed track's pool: pick a length and an arc, and MixInKey orders the tracks for smooth mixes. Fine-tune it in the Set Planner."
                : "Pick a length and an arc shape, and MixInKey orders the pool to fit it with smooth mixes. Fine-tune it in the Set Planner."}
          </p>
        </div>
        <RekordboxImportButton defaultTarget={{ kind: "pool", gigId: gig.id, gigName: gig.name }} onDone={onImported} />
      </div>

      {pool.length >= 2 && (
        <>
          <div className="flex flex-col gap-2">
            <p className={EYEBROW_CLASS}>Length</p>
            <div className="flex flex-wrap items-center gap-2">
              <div role="radiogroup" aria-label="Length in" className="inline-flex rounded-lg border border-border p-0.5" style={cohesiveSurfaceStyle()}>
                {(["minutes", "tracks"] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    role="radio"
                    aria-checked={unit === u}
                    onClick={() => {
                      setUnit(u);
                      setDraft(null);
                    }}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-xs font-semibold capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
                      unit === u ? "bg-[#a855f7]/25 text-[#e9d5ff]" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {u}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2">
                <span className="sr-only">{unit === "minutes" ? "Set length in minutes" : "Number of tracks"}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={LENGTH_LIMITS[unit].min}
                  max={LENGTH_LIMITS[unit].max}
                  value={draft ?? amount[unit]}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={commitDraft}
                  onKeyDown={(e) => e.key === "Enter" && commitDraft()}
                  className={cn(FIELD_CLASS, "w-20 py-1.5 text-center tabular-nums")}
                />
              </label>
              {PRESETS[unit].map((n) => (
                <Chip
                  key={n}
                  pressed={draft == null && amount[unit] === n}
                  onClick={() => {
                    setAmount((a) => ({ ...a, [unit]: n }));
                    setDraft(null);
                  }}
                >
                  {unit === "minutes" ? minutesLabel(n * 60_000) : `${n} tracks`}
                </Chip>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <p className={EYEBROW_CLASS}>Arc shape</p>
            <ArcShapePicker value={shape} curve={curve} onChange={setShape} />
            <p className="text-xs text-muted-foreground">{shapeInfo.hint}.</p>
            {shape === "custom" && <CurveEditor points={curve} onChange={setCurve} />}
          </div>

          {!result ? (
            <div>
              <button type="button" onClick={() => setBuilt(true)} className={cn(PRIMARY_BUTTON_CLASS, "px-4 py-2.5")}>
                <Wand2 className="size-4" />
                {seeded ? "Build the starting set" : "Build the set"}
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-3 rounded-xl border border-border p-3 sm:p-4" style={cohesiveSurfaceStyle()} aria-live="polite">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="text-sm font-semibold text-foreground">
                  {result.tracks.length} tracks · {minutesLabel(result.durationMs)} · {smooth} of {Math.max(0, result.tracks.length - 1)} mixes smooth
                </p>
                <p className="text-[11px] text-muted-foreground" title="The search's cost (lower is better): arc fit, transitions, 🔥 kept, variety and length. See lib/plan/README.md.">
                  Fit score {result.cost.total.toFixed(1)} · greedy start {result.greedy.total.toFixed(1)}
                </p>
              </div>
              <SetArcPreview tracks={result.tracks.map((t) => t.track)} levels={result.levels} targets={result.targets} />
              <ol className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground" aria-label="Built set">
                {result.tracks.map((t, i) => (
                  <li key={t.id} className="max-w-[12rem] truncate">
                    <span className="tabular-nums text-muted-foreground/70">{i + 1}.</span> {t.track.title}
                  </li>
                ))}
              </ol>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={open} className={cn(ACCENT_BUTTON_CLASS, "px-4 py-2.5")}>
                  Open in the Set Planner
                  <ArrowRight className="size-4" />
                </button>
                <button type="button" onClick={() => setSeed((s) => s + 1)} className={SECONDARY_BUTTON_CLASS} style={cohesiveSurfaceStyle()}>
                  <Dices className="size-4" />
                  Another take
                </button>
                {working > 0 && (
                  <p className="text-xs text-muted-foreground">Replaces your working set ({working} {working === 1 ? "track" : "tracks"}, {formatSetDuration(working)}); save it first if you want to keep it.</p>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
