"use client";

import { useEffect, useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Menu } from "@base-ui/react/menu";
import { Activity, Check, ChevronDown, Maximize2, X } from "lucide-react";
import { ArcChart } from "@/components/energy-arc/arc-chart";
import { ArcKey, ArcLegend, LineSwatch } from "@/components/energy-arc/arc-legend";
import { ARC_LINE_MODES, DEFAULT_ARC_LINE_MODE, type ArcLineMode } from "@/lib/arc-colors";
import type { SetlistTrack } from "@/lib/setlist";
import { useStoredChoice } from "@/lib/stored-choice";
import { COHESIVE_CARD_CLASS, COHESIVE_INNER_CARD_CLASS, COHESIVE_SURFACE_CLASS, EYEBROW_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

interface EnergyArcProps {
  tracks: SetlistTrack[];
  onBpmChange: (trackIndex: number, newBpm: number) => void;
}

const SVG_HEIGHT = 420;
/** X-axis row + scrollbar under the maximized plot. */
const MAXIMIZED_CHROME = 40;
const LINE_MODE_KEY = "mixinkey:arc-line";
const LINE_MODE_IDS = ARC_LINE_MODES.map((m) => m.id);

const ICON_BUTTON_CLASS = cn(
  "flex size-7 items-center justify-center rounded-lg border border-border/60 text-muted-foreground transition-colors",
  "hover:border-[#a855f7]/30 hover:text-[#c084fc] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
  "disabled:pointer-events-none disabled:opacity-40",
  COHESIVE_SURFACE_CLASS
);

/** "Line ▾": cool → warm or the build/peak/comedown colour language, remembered per browser. */
function LineModeMenu({ mode, onChange }: { mode: ArcLineMode; onChange: (mode: ArcLineMode) => void }) {
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={`Line colours: ${ARC_LINE_MODES.find((m) => m.id === mode)?.label}`}
        className={cn(ICON_BUTTON_CLASS, "w-auto gap-1.5 px-2 text-xs font-medium data-[popup-open]:border-[#a855f7]/40 data-[popup-open]:text-[#c084fc]")}
        style={cohesiveSurfaceStyle()}
      >
        <LineSwatch mode={mode} />
        Line
        <ChevronDown className="size-3 opacity-70" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={6} align="end" collisionPadding={12} className="z-[250]">
          <Menu.Popup className="min-w-64 rounded-xl border border-border bg-popover p-1.5 shadow-2xl outline-none">
            <Menu.Group>
              <Menu.GroupLabel className={cn(EYEBROW_CLASS, "px-2.5 pt-1.5 pb-1")}>Colour the line by</Menu.GroupLabel>
              <Menu.RadioGroup value={mode} onValueChange={(value: ArcLineMode) => onChange(value)}>
                {ARC_LINE_MODES.map((option) => (
                  <Menu.RadioItem
                    key={option.id}
                    value={option.id}
                    closeOnClick
                    className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm text-foreground outline-none data-[highlighted]:bg-[#a855f7]/15 data-[highlighted]:text-[#d8b4fe]"
                  >
                    <span className="flex size-4 flex-shrink-0 items-center justify-center">
                      <Menu.RadioItemIndicator>
                        <Check className="size-4 text-[#c084fc]" />
                      </Menu.RadioItemIndicator>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        {option.label}
                        <LineSwatch mode={option.id} />
                      </span>
                      <span className="block text-[11px] text-muted-foreground">{option.hint}</span>
                    </span>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Group>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

function ArcTitle({ count }: { count?: number }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <Activity className="size-5 flex-shrink-0 text-[#a855f7]" />
      <h3 className="truncate text-sm font-semibold tracking-wide text-foreground">Energy Arc</h3>
      {count != null && <span className="flex-shrink-0 text-xs text-muted-foreground">{count} tracks</span>}
    </div>
  );
}

function EmptyArc({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex w-full min-w-0 items-center justify-center" style={{ height: SVG_HEIGHT }}>
      <p className="px-4 text-center text-sm text-muted-foreground">{children}</p>
    </div>
  );
}

/** The maximized view's plot height: whatever the dialog body leaves (a callback ref, as the dialog mounts late). */
function useElementHeight() {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (!el) return;
    // Fires once on observe, then on every resize.
    const observer = new ResizeObserver(() => setHeight(el.clientHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [setEl, el ? height : 0] as const;
}

/**
 * The Set Planner's Energy Arc card: the BPM journey of the set as covers on
 * a curve (`ArcChart`), a Line menu (cool → warm or build/peak/comedown,
 * remembered), the colour guide, and a full-screen view.
 */
export function EnergyArc({ tracks, onBpmChange }: EnergyArcProps) {
  const [mode, setMode] = useStoredChoice<ArcLineMode>(LINE_MODE_KEY, LINE_MODE_IDS, DEFAULT_ARC_LINE_MODE);
  const [maximized, setMaximized] = useState(false);
  const [bodyRef, bodyHeight] = useElementHeight();
  const drawable = tracks.some((t) => t.bpm != null);

  return (
    <div
      className={cn(COHESIVE_INNER_CARD_CLASS, "relative w-full min-w-0 max-w-full border-[#a855f7]/20 p-3 sm:p-4")}
      style={{ ...cohesiveSurfaceStyle(), boxShadow: "0 0 48px rgba(168,85,247,0.08), inset 0 1px 0 rgba(255,255,255,0.04)" }}
    >
      <div className="mb-3 flex min-w-0 items-center gap-2">
        <ArcTitle />
        <span className="hidden min-w-0 truncate text-xs text-muted-foreground md:inline">Drag a cover up or down to change its BPM</span>
        <div className="ml-auto flex flex-shrink-0 items-center gap-1.5">
          <LineModeMenu mode={mode} onChange={setMode} />
          <ArcLegend mode={mode} />
          <button
            type="button"
            onClick={() => setMaximized(true)}
            disabled={!drawable}
            aria-label="Maximize the Energy Arc"
            className={ICON_BUTTON_CLASS}
            style={cohesiveSurfaceStyle()}
          >
            <Maximize2 className="size-3.5" />
          </button>
        </div>
      </div>

      {tracks.length === 0 ? (
        <EmptyArc>Add tracks to see your set&apos;s energy flow</EmptyArc>
      ) : !drawable ? (
        <EmptyArc>BPM data needed to draw the energy arc</EmptyArc>
      ) : (
        <>
          <ArcChart tracks={tracks} height={SVG_HEIGHT} lineMode={mode} onBpmChange={onBpmChange} />
          <ArcKey mode={mode} />
        </>
      )}

      <Dialog.Root open={maximized} onOpenChange={setMaximized}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-[150] bg-black/70 backdrop-blur-sm" />
          <Dialog.Popup
            aria-label="Energy Arc, full screen"
            className={cn(COHESIVE_CARD_CLASS, "fixed inset-0 z-[160] flex flex-col p-4 outline-none sm:inset-6 sm:p-6")}
            style={cohesiveCardStyle()}
          >
            <div className="mb-3 flex min-w-0 items-center gap-2">
              <ArcTitle count={tracks.length} />
              <div className="ml-auto flex flex-shrink-0 items-center gap-1.5">
                <LineModeMenu mode={mode} onChange={setMode} />
                <ArcLegend mode={mode} />
                <Dialog.Close aria-label="Close the full-screen arc" className={ICON_BUTTON_CLASS} style={cohesiveSurfaceStyle()}>
                  <X className="size-4" />
                </Dialog.Close>
              </div>
            </div>
            <div ref={bodyRef} className="min-h-0 flex-1">
              {bodyHeight > 0 && drawable && (
                <ArcChart tracks={tracks} height={Math.max(280, bodyHeight - MAXIMIZED_CHROME)} lineMode={mode} onBpmChange={onBpmChange} />
              )}
            </div>
            <ArcKey mode={mode} />
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
