"use client";

import { Slider as SliderPrimitive } from "@base-ui/react/slider";
import { cn } from "@/lib/utils";

interface SliderProps<V extends number | readonly number[]> {
  value: V;
  onValueChange: (value: V) => void;
  min: number;
  max: number;
  step?: number;
  /** One accessible name per thumb (e.g. ["Youngest", "Oldest"]). */
  thumbLabels: readonly string[];
  /** Screen-reader text for a thumb's value (e.g. "1990s"). */
  valueText?: (value: number, index: number) => string;
  /** Dim the fill: the control has no value yet (e.g. a filter that's off). */
  muted?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * The app's slider: a thin zinc track with the purple→blue fill and round
 * thumbs that grow a focus ring. Pass a number for one thumb or a pair for a
 * range. Thumbs have 28 px hit areas; on touch screens a 20 px thumb with 44 px.
 */
export function Slider<V extends number | readonly number[]>({
  value,
  onValueChange,
  min,
  max,
  step = 1,
  thumbLabels,
  valueText,
  muted = false,
  disabled = false,
  className,
}: SliderProps<V>) {
  const thumbs = Array.isArray(value) ? value.length : 1;
  return (
    <SliderPrimitive.Root
      value={value as number | number[]}
      onValueChange={(next) => onValueChange(next as unknown as V)}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      thumbAlignment="edge"
      className={cn("w-full touch-none select-none data-[disabled]:opacity-50", className)}
    >
      <SliderPrimitive.Control className="flex h-7 w-full cursor-pointer items-center">
        <SliderPrimitive.Track className="relative h-1.5 w-full rounded-full bg-white/10">
          <SliderPrimitive.Indicator
            className={cn("rounded-full bg-gradient-to-r from-[#a855f7] to-[#3b82f6]", muted && "opacity-30")}
          />
          {Array.from({ length: thumbs }, (_, index) => (
            <SliderPrimitive.Thumb
              key={index}
              index={thumbs > 1 ? index : undefined}
              getAriaLabel={() => thumbLabels[index] ?? thumbLabels[0]}
              getAriaValueText={valueText ? (_text, v, i) => valueText(v, i) : undefined}
              className={cn(
                "relative size-4 rounded-full border-2 border-white bg-[#a855f7] shadow-[0_0_10px_rgba(168,85,247,0.6)] transition-[box-shadow,background-color]",
                "after:absolute after:-inset-1.5 after:content-['']",
                "pointer-coarse:size-5 pointer-coarse:after:-inset-3 has-[:focus-visible]:focus-ring data-[dragging]:ring-4 data-[dragging]:ring-[#a855f7]/30",
                muted && "border-white/60 bg-zinc-500 shadow-none"
              )}
            />
          ))}
        </SliderPrimitive.Track>
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  );
}
