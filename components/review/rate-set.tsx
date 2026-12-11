"use client";

import { useState, type KeyboardEvent } from "react";
import { Loader2, Star } from "lucide-react";
import { toast } from "@/components/ui/toast";
import type { Gig } from "@/lib/gigs/model";
import { saveGigReview } from "@/lib/review/client";
import { ACCENT_BUTTON_CLASS, FIELD_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const WORDS = ["", "Rough night", "Not my best", "Solid", "Great set", "One to remember"];

/** Rate the set 1–5 and add notes; saving moves the gig to reviewed and feeds the taste profile. */
export function RateSet({ gig, onSaved }: { gig: Gig; onSaved: (gig: Gig) => void }) {
  const [rating, setRating] = useState<number | null>(gig.review.rating);
  const [hover, setHover] = useState<number | null>(null);
  const [notes, setNotes] = useState(gig.review.notes);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = rating !== gig.review.rating || notes.trim() !== gig.review.notes;
  const shown = hover ?? rating;

  async function save() {
    if (!rating) return;
    setSaving(true);
    setError(null);
    try {
      const { gig: saved, learned } = await saveGigReview(gig.id, { rating, notes });
      onSaved(saved);
      toast({
        title: "Review saved",
        description: learned ? "The gig is reviewed, and your taste profile picked up what your sets show." : "The gig is reviewed. Review a couple more sets and MixInKey starts learning from them.",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the review");
    } finally {
      setSaving(false);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const delta = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const next = Math.min(5, Math.max(1, (rating ?? 0) + delta));
    setRating(next);
    (e.currentTarget.querySelector(`[data-star="${next}"]`) as HTMLElement | null)?.focus();
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div role="radiogroup" aria-label="Rate the set" className="flex items-center gap-1" onKeyDown={onKeyDown} onMouseLeave={() => setHover(null)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${n} ${n === 1 ? "star" : "stars"}`}
              tabIndex={rating === n || (rating == null && n === 1) ? 0 : -1}
              data-star={n}
              onClick={() => setRating(n)}
              onMouseEnter={() => setHover(n)}
              className="rounded-md p-1 outline-none transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-[#a855f7]/60"
            >
              <Star
                className={cn("size-7 transition-colors", shown != null && n <= shown ? "fill-amber-300 text-amber-300" : "text-muted-foreground/50")}
                strokeWidth={1.5}
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
        <span className="text-sm text-muted-foreground" aria-live="polite">
          {shown ? WORDS[shown] : "How did it go?"}
        </span>
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-foreground">Notes</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          maxLength={4000}
          placeholder="What worked, what didn't, what to change next time…"
          className={cn(FIELD_CLASS, "resize-y")}
        />
      </label>

      {error && <p className="text-sm text-red-400">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={ACCENT_BUTTON_CLASS} disabled={!rating || saving || (!dirty && gig.status === "reviewed")}>
          {saving && <Loader2 className="size-4 animate-spin" />}
          {gig.status === "reviewed" ? "Update review" : "Save review"}
        </button>
        <p className="text-xs text-muted-foreground">
          {gig.review.reviewed_at
            ? `Reviewed ${new Date(gig.review.reviewed_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}. `
            : !rating
              ? "Pick a rating to save. "
              : ""}
          Saving moves the gig to Review and feeds what your sets show into your taste profile.
        </p>
      </div>
    </form>
  );
}
