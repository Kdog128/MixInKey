"use client";

import { X } from "lucide-react";
import { Slider } from "@/components/ui/slider";
import { DEFAULT_POPULARITY, popularityLabel } from "@/lib/dig/brief";
import { cn } from "@/lib/utils";

interface PopularitySliderProps {
  /** 0 underground … 100 mainstream; null = not set (a filter that's off, or a brief left balanced). */
  value: number | null;
  onChange: (value: number | null) => void;
  /** Shows "Any" while unset and a button to clear it (filters); briefs always have a value. */
  clearable?: boolean;
  label?: string;
  className?: string;
}

/**
 * The popularity slider, underground ←→ mainstream: on the brief (shapes Dig
 * research), on track search results and on Recommendations (filters with
 * `lib/popularity.ts`).
 */
export function PopularitySlider({ value, onChange, clearable = false, label = "Popularity", className }: PopularitySliderProps) {
  const current = value ?? DEFAULT_POPULARITY;
  const reading = value == null && clearable ? "Any" : popularityLabel(current);
  const slider = (
    <Slider
      value={current}
      onValueChange={onChange}
      min={0}
      max={100}
      step={5}
      muted={value == null && clearable}
      thumbLabels={[`${label}: underground to mainstream`]}
      valueText={(v) => `${popularityLabel(v)} (${v} of 100)`}
    />
  );
  const clear = clearable && value != null && (
    <button
      type="button"
      onClick={() => onChange(null)}
      aria-label={`Clear the ${label.toLowerCase()} filter`}
      className="flex size-6 flex-shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
    >
      <X className="size-3.5" />
    </button>
  );

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">{label}</span>
        <span className="flex items-center gap-1 text-xs font-medium text-[#c084fc]">
          {reading}
          {clear}
        </span>
      </div>
      {slider}
      <div className="flex justify-between text-[10px] font-semibold uppercase tracking-widest text-muted-foreground" aria-hidden="true">
        <span>← Underground</span>
        <span>Mainstream →</span>
      </div>
    </div>
  );
}
