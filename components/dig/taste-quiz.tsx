"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { advancer } from "@/lib/dig/advance";
import type { QuizAnswers, QuizQuestion } from "@/lib/dig/taste";
import { EYEBROW_CLASS, PAGE_SECTION_CARD_CLASS, SECONDARY_BUTTON_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** How long the picked card stays lit before the next question (Krate: 140 ms). */
const ADVANCE_MS = 160;

/**
 * Krate's ten gut-check questions, one per step: two big cards ("This" / "Or
 * that", the option and its first three tags), a progress bar and Back.
 * The last answer saves all ten (`onSave`); a retake starts pre-filled.
 */
export function TasteQuiz({
  quiz,
  initial,
  onSave,
  onCancel,
}: {
  quiz: readonly QuizQuestion[];
  initial: QuizAnswers;
  onSave: (answers: QuizAnswers) => Promise<void>;
  onCancel?: () => void;
}) {
  const [answers, setAnswers] = useState<QuizAnswers>(initial);
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  // One advance at a time, dropped if the quiz goes away (Cancel retake): a late save would replace the profile.
  const [advance] = useState(() => advancer(ADVANCE_MS));
  useEffect(() => () => advance.cancel(), [advance]);
  const question = quiz[step];
  const picked = question ? answers[question.id] : undefined;

  async function save(all: QuizAnswers) {
    setSaving(true);
    setFailed(false);
    try {
      await onSave(all);
    } catch {
      setFailed(true);
      setSaving(false);
    }
  }

  function choose(option: "a" | "b") {
    if (!question || saving || advance.pending) return;
    const next = { ...answers, [question.id]: option };
    setAnswers(next);
    advance.schedule(() => {
      if (step < quiz.length - 1) setStep(step + 1);
      else void save(next);
    });
  }

  if (!question) return null;
  return (
    <section aria-labelledby="quiz-title" className={cn(PAGE_SECTION_CARD_CLASS, "flex w-full max-w-3xl flex-col gap-5")} style={cohesiveCardStyle()}>
      <div className="flex flex-col gap-1">
        <p className={EYEBROW_CLASS}>
          Taste profile · {step + 1} / {quiz.length}
        </p>
        <h2 id="quiz-title" className="text-xl font-semibold tracking-tight text-foreground">
          Ten quick calls. <span className="text-muted-foreground">Then every pool is tuned to you.</span>
        </h2>
        <p className="text-sm text-muted-foreground">Answer with your gut. You can retake this any time, and your reactions keep refining it.</p>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
        <div
          className="h-full rounded-full bg-gradient-to-r from-[#a855f7] to-[#3b82f6] transition-[width] duration-300 motion-reduce:transition-none"
          style={{ width: `${((step + (picked ? 1 : 0)) / quiz.length) * 100}%` }}
        />
      </div>

      <fieldset key={question.id} className="flex flex-col gap-3">
        <legend className="mb-3 text-lg font-semibold text-foreground">{question.prompt}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {(["a", "b"] as const).map((key) => {
            const option = question[key];
            const on = picked === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                disabled={saving}
                onClick={() => choose(key)}
                className={cn(
                  "flex min-h-28 flex-col items-start gap-2 rounded-xl border px-4 py-4 text-left transition-[colors,box-shadow]",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50 disabled:cursor-wait",
                  on
                    ? "border-[#a855f7]/70 bg-[#a855f7]/20 shadow-[0_0_20px_rgba(168,85,247,0.35)]"
                    : "border-border bg-zinc-950/60 hover:border-[#a855f7]/40 hover:bg-[#a855f7]/10"
                )}
              >
                <span className={EYEBROW_CLASS}>{key === "a" ? "This" : "Or that"}</span>
                <span className="text-base font-semibold text-foreground">{option.label}</span>
                <span className="text-xs text-muted-foreground">{option.tags.slice(0, 3).join(" · ")}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="flex items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              advance.cancel();
              setStep((s) => Math.max(0, s - 1));
            }}
            disabled={step === 0 || saving}
            className={cn(SECONDARY_BUTTON_CLASS, "px-3 py-1.5 text-xs")}
            style={cohesiveSurfaceStyle()}
          >
            <ArrowLeft className="size-3.5" />
            Back
          </button>
          {onCancel && (
            <button type="button" onClick={onCancel} disabled={saving} className={cn(SECONDARY_BUTTON_CLASS, "px-3 py-1.5 text-xs")} style={cohesiveSurfaceStyle()}>
              Cancel retake
            </button>
          )}
        </div>
        <p className="text-right text-xs" role="status">
          {saving && (
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              Saving your profile…
            </span>
          )}
          {failed && (
            <button type="button" onClick={() => void save(answers)} className="font-medium text-red-400 hover:text-red-300">
              Could not save. Try again.
            </button>
          )}
        </p>
      </div>
    </section>
  );
}
