"use client";

import type { ReactNode, RefObject } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Tabs } from "@base-ui/react/tabs";
import { X } from "lucide-react";
import { Artwork } from "@/components/artwork";
import { LiveSyncPanel } from "@/components/perform/live-sync-panel";
import type { ControllerSync } from "@/lib/midi/use-controller-sync";
import { FIT_SOURCE_LABELS } from "@/lib/plan/fits";
import type { PerformState } from "@/lib/perform/state";
import { COHESIVE_CARD_CLASS, COHESIVE_INNER_CARD_CLASS, EYEBROW_CLASS, SECONDARY_BUTTON_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export type SetPanelTab = "order" | "requests" | "controller" | "visuals";

const TAB_CLASS = cn(
  "flex-1 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors",
  "hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
  "data-[active]:bg-[#a855f7]/15 data-[active]:text-[#d8b4fe]"
);

/**
 * Perform mode's side panel: the running order (played, playing, up next
 * and the rest, each later track with "Play next"; what was skipped), the
 * controller — the phases 10–18 track's Live sync panel, rendered as is on
 * the session's controller — `requests` (guest requests, scored) and
 * `visuals` (the visualizer and crowd screen controls).
 */
export function SetPanel({
  open,
  tab,
  onOpenChange,
  onTabChange,
  state,
  controller,
  onPlayNext,
  requests,
  visuals,
  returnFocus,
}: {
  open: boolean;
  tab: SetPanelTab;
  onOpenChange: (open: boolean) => void;
  onTabChange: (tab: SetPanelTab) => void;
  state: PerformState;
  controller: ControllerSync;
  onPlayNext: (position: number) => void;
  requests: ReactNode;
  visuals: ReactNode;
  /** Where keyboard focus goes when the panel closes: Perform mode's popup, so Space and the arrows work straight away. */
  returnFocus: RefObject<HTMLElement | null>;
}) {
  return (
    // Base UI hands focus back to the first control under it (a status chip, where Space would press it); put it on the dashboard once the panel has gone.
    <Dialog.Root open={open} onOpenChange={onOpenChange} onOpenChangeComplete={(isOpen) => !isOpen && returnFocus.current?.focus({ preventScroll: true })}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-[150] bg-black/60" />
        <Dialog.Popup
          className={cn(COHESIVE_CARD_CLASS, "fixed inset-y-0 right-0 z-[160] flex w-[min(30rem,100vw)] flex-col gap-4 overflow-y-auto rounded-none rounded-l-2xl bg-popover p-4 shadow-2xl outline-none sm:p-5")}
          style={cohesiveCardStyle()}
        >
          <div className="flex items-center justify-between gap-3">
            <Dialog.Title className="text-base font-semibold text-foreground">The set</Dialog.Title>
            <Dialog.Close aria-label="Close the panel" className="rounded-lg p-1.5 text-muted-foreground hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50">
              <X className="size-5" />
            </Dialog.Close>
          </div>
          <Tabs.Root value={tab} onValueChange={(value) => onTabChange(value as SetPanelTab)} className="flex flex-col gap-4">
            <Tabs.List className="flex gap-1 rounded-lg border border-border p-1" style={cohesiveSurfaceStyle()}>
              <Tabs.Tab value="order" className={TAB_CLASS}>
                Running order
              </Tabs.Tab>
              <Tabs.Tab value="requests" className={TAB_CLASS}>
                Requests
              </Tabs.Tab>
              <Tabs.Tab value="controller" className={TAB_CLASS}>
                Controller
              </Tabs.Tab>
              <Tabs.Tab value="visuals" className={TAB_CLASS}>
                Visuals
              </Tabs.Tab>
            </Tabs.List>
            <Tabs.Panel value="order">
              <RunningOrder state={state} onPlayNext={onPlayNext} />
            </Tabs.Panel>
            <Tabs.Panel value="requests">{requests}</Tabs.Panel>
            {/* Kept mounted so learn mode and the session log survive switching tabs. */}
            <Tabs.Panel value="controller" keepMounted>
              <LiveSyncPanel controller={controller} tracks={state.order} />
            </Tabs.Panel>
            <Tabs.Panel value="visuals">{visuals}</Tabs.Panel>
          </Tabs.Root>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function RunningOrder({ state, onPlayNext }: { state: PerformState; onPlayNext: (position: number) => void }) {
  const playing = state.starts.length - 1;
  const upNext = state.starts.length;
  return (
    <div className="flex flex-col gap-4">
      <ol className="flex flex-col gap-1.5" aria-label="Running order">
        {state.order.map((track, i) => {
          const mark = i < playing ? "Played" : i === playing ? "Playing" : i === upNext ? "Up next" : null;
          return (
            <li
              key={track.key}
              aria-current={i === playing ? "true" : undefined}
              className={cn(
                COHESIVE_INNER_CARD_CLASS,
                "flex min-w-0 items-center gap-3 px-3 py-2",
                i < playing && "opacity-55",
                i === playing && "border-[#a855f7]/60 shadow-[0_0_18px_rgba(168,85,247,0.25)]"
              )}
              style={cohesiveSurfaceStyle()}
            >
              <span className="w-5 flex-shrink-0 text-right font-mono text-xs text-muted-foreground">{i + 1}</span>
              <Artwork src={track.image} className="size-9" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-foreground">{track.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {track.artist}
                  {track.off_plan && ` · Off-plan (${FIT_SOURCE_LABELS[track.off_plan.source]})`}
                  {track.request && ` · Request${track.request.guest ? ` (${track.request.guest})` : ""}`}
                </span>
              </span>
              <span className="w-16 flex-shrink-0 text-right font-mono text-xs text-foreground/85">
                {track.bpm != null ? Math.round(track.bpm) : "—"} · {track.camelot_label ?? "—"}
              </span>
              {mark ? (
                <span className={cn("w-[4.5rem] flex-shrink-0 text-center text-[10px] font-semibold uppercase tracking-wider", i === playing ? "text-[#c084fc]" : "text-muted-foreground")}>{mark}</span>
              ) : (
                <button
                  type="button"
                  onClick={() => onPlayNext(i)}
                  className={cn(SECONDARY_BUTTON_CLASS, "w-[4.5rem] flex-shrink-0 px-2 py-1 text-[11px]")}
                  style={cohesiveSurfaceStyle()}
                  aria-label={`Play ${track.name} next`}
                >
                  Play next
                </button>
              )}
            </li>
          );
        })}
      </ol>
      {state.skipped.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className={EYEBROW_CLASS}>Skipped</p>
          <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
            {state.skipped.map((track) => (
              <li key={track.key} className="truncate line-through decoration-white/30">
                {track.name} · {track.artist}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
