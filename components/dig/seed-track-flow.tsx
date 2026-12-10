"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Loader2, Sparkles } from "lucide-react";
import { ResearchPaused } from "@/components/dig/research-paused";
import { useDigStatus } from "@/components/dig/use-dig-status";
import { useStartDig } from "@/components/dig/use-start-dig";
import { TrackSearch, type TrackResult } from "@/components/track-search";
import type { CamelotKey } from "@/lib/camelot";
import { advancer } from "@/lib/dig/advance";
import { VIBE_QUESTIONS, vibeBrief, type VibeAnswers, type VibeSeed } from "@/lib/dig/vibe";
import { ACCENT_BUTTON_CLASS, EYEBROW_CLASS, PAGE_SECTION_CARD_CLASS, SECONDARY_BUTTON_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** How long a picked answer stays highlighted before the next question (Krate's quiz used 140 ms). */
const ADVANCE_MS = 160;

async function seedFrom(track: TrackResult): Promise<VibeSeed> {
  const seed: VibeSeed = { spotify_id: track.spotify_id === null ? null : track.id, title: track.name, artist: track.artist, bpm: null, camelot: null, genres: [] };
  try {
    const res = await fetch("/api/spotify/features", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tracks: [track] }),
    });
    const data = (await res.json()) as { features?: { bpm: number | null; camelot: CamelotKey | null; genres: string[] }[] };
    const features = data.features?.[0];
    if (features) return { ...seed, bpm: features.bpm, camelot: features.camelot?.label ?? null, genres: features.genres ?? [] };
  } catch {
    // The brief still works without BPM/key; it just can't say "stay near 124 BPM".
  }
  return seed;
}

/**
 * The second way into Dig: pick one track, answer six vibe questions with
 * big emoji buttons (no chat box), check the brief they wrote, and start the
 * same research as a written brief (`lib/dig/vibe.ts`).
 */
export function SeedTrackFlow() {
  const status = useDigStatus();
  const { start, pending, error } = useStartDig();
  const [track, setTrack] = useState<TrackResult | null>(null);
  const [seed, setSeed] = useState<VibeSeed | null>(null);
  const [answers, setAnswers] = useState<VibeAnswers>({});
  const [step, setStep] = useState(0);
  // One advance at a time: a double-click mustn't skip a question.
  const [advance] = useState(() => advancer(ADVANCE_MS));
  useEffect(() => () => advance.cancel(), [advance]);

  useEffect(() => {
    if (!track) return;
    let live = true;
    void seedFrom(track).then((next) => live && setSeed(next));
    return () => {
      live = false;
    };
  }, [track]);

  const question = VIBE_QUESTIONS[step];
  const done = step >= VIBE_QUESTIONS.length;
  const draft = seed && done ? vibeBrief(seed, answers) : null;

  function answer(id: string) {
    if (!question || advance.pending) return;
    setAnswers((current) => ({ ...current, [question.id]: id }));
    advance.schedule(() => setStep((s) => s + 1));
  }

  return (
    <section aria-label="Seed one track" className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-6")} style={cohesiveCardStyle()}>
      <TrackSearch
        label="1 · Pick one track"
        accentColor="purple"
        selectedTrack={track}
        onSelect={(next) => {
          setTrack(next);
          setSeed(null);
        }}
        onClear={() => {
          advance.cancel();
          setTrack(null);
          setSeed(null);
          setAnswers({});
          setStep(0);
        }}
        bpm={seed?.bpm}
        audioAnalyzing={Boolean(track && !seed)}
        placeholder="The track the night should feel like…"
      />

      {track && (
        <div className="flex flex-col gap-4 border-t border-border/60 pt-5">
          <div className="flex items-center justify-between gap-3">
            <p className={EYEBROW_CLASS}>
              2 · The vibe · {Math.min(step + 1, VIBE_QUESTIONS.length)} / {VIBE_QUESTIONS.length}
            </p>
            <button
              type="button"
              onClick={() => {
                advance.cancel();
                setStep((s) => Math.max(0, s - 1));
              }}
              disabled={step === 0 || pending}
              className={cn(SECONDARY_BUTTON_CLASS, "px-2.5 py-1.5 text-xs")}
              style={cohesiveSurfaceStyle()}
            >
              <ArrowLeft className="size-3.5" />
              Back
            </button>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#a855f7] to-[#3b82f6] transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${(Object.keys(answers).length / VIBE_QUESTIONS.length) * 100}%` }}
            />
          </div>

          {question ? (
            <fieldset key={question.id} className="flex flex-col gap-3">
              <legend className="mb-3 text-xl font-semibold tracking-tight text-foreground">{question.prompt}</legend>
              <div className={cn("grid grid-cols-2 gap-2.5", question.options.length === 4 ? "md:grid-cols-4" : "md:grid-cols-3")}>
                {question.options.map((option) => {
                  const picked = answers[question.id] === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={picked}
                      onClick={() => answer(option.id)}
                      className={cn(
                        "flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border px-3 py-4 text-center transition-[colors,box-shadow]",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
                        picked
                          ? "border-[#a855f7]/70 bg-[#a855f7]/20 shadow-[0_0_20px_rgba(168,85,247,0.35)]"
                          : "border-border bg-zinc-950/60 hover:border-[#a855f7]/40 hover:bg-[#a855f7]/10"
                      )}
                    >
                      <span className="text-3xl leading-none" aria-hidden="true">
                        {option.emoji}
                      </span>
                      <span className="text-sm font-semibold text-foreground">{option.label}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="rounded-xl border border-border px-4 py-3" style={cohesiveSurfaceStyle()}>
                <p className={EYEBROW_CLASS}>The brief this builds</p>
                {draft ? (
                  <>
                    <p className="mt-1.5 text-sm font-semibold text-foreground">{draft.name}</p>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{draft.brief}</p>
                  </>
                ) : (
                  <p className="mt-1.5 flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" />
                    Reading the track&apos;s BPM and key…
                  </p>
                )}
              </div>
              {status && <ResearchPaused status={status} />}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <button
                  type="button"
                  disabled={!draft || pending}
                  onClick={() => draft && void start(draft)}
                  className={cn(ACCENT_BUTTON_CLASS, "flex-shrink-0 whitespace-nowrap px-5 py-3 text-base")}
                >
                  {pending ? <Loader2 className="size-5 animate-spin" /> : <Sparkles className="size-5" />}
                  {pending ? "Starting research…" : status?.paused ? "Save the gig" : "Build the 50"}
                </button>
                <p className="text-xs text-muted-foreground">The seed track goes into the pool; research finds 49 more around it.</p>
              </div>
              {error && <p className="text-sm text-red-400">{error}</p>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
