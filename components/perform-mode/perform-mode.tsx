"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { ArrowLeftRight, AudioWaveform, Cable, ChevronLeft, ChevronRight, Inbox, ListMusic, LogOut, Maximize2, Minimize2, Play, Sparkles, Square } from "lucide-react";
import { DeckStrip } from "@/components/perform/deck-strip";
import { IntelChips, CONTRAST_LABEL } from "@/components/perform-mode/intel-chips";
import { OffPlanDialog, type OffPlanContrast } from "@/components/perform-mode/off-plan-dialog";
import { SetArc } from "@/components/perform-mode/set-arc";
import { SetPanel, type SetPanelTab } from "@/components/perform-mode/set-panel";
import { StatusChips } from "@/components/perform-mode/status-chips";
import { NowPlaying, UpNext } from "@/components/perform-mode/track-panels";
import { ReactionMeter } from "@/components/requests/reaction-meter";
import { RequestQueue } from "@/components/requests/request-queue";
import type { GuestRequests } from "@/components/requests/use-guest-requests";
import { toast } from "@/components/ui/toast";
import { useAudioSource } from "@/components/visualizer/use-audio-source";
import type { PerformVisuals } from "@/components/visualizer/use-perform-visuals";
import { Visualizer } from "@/components/visualizer/visualizer";
import { VisualsPanel } from "@/components/visualizer/visuals-panel";
import { AUDIO_SOURCE_LABELS, PRESETS } from "@/lib/visualizer/settings";
import { setTimeline } from "@/lib/perform/intel";
import type { GigClockInput } from "@/lib/perform/peak";
import { playingIndex, requestStep, upNextIndex, type PerformAction } from "@/lib/perform/state";
import { formatDuration, mixCue, setClock } from "@/lib/perform/timing";
import type { PerformSessionApi } from "@/lib/perform/use-perform-session";
import { useFullscreen, useWakeLock } from "@/lib/perform/use-screen";
import type { PacingAlert } from "@/lib/plan/pacing";
import { ACCENT_BUTTON_CLASS, SECONDARY_BUTTON_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Re-renders every `ms` while `active`; returns the time and a way to read it again now (after a step). */
function useNow(active: boolean, ms = 1000): [number, () => void] {
  const [now, setNow] = useState(() => Date.now());
  const refresh = useCallback(() => setNow(Date.now()), []);
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    const first = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, ms);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [active, ms]);
  return [now, refresh];
}

/** Big transport buttons; on phones the side ones stack their icon over a small label so four fit across. */
const TRANSPORT = "h-16 rounded-xl px-1 md:gap-2 md:px-3 md:text-lg";
const SIDE = "flex-col gap-0.5 text-xs md:flex-row";

const SHORTCUTS: [string, string][] = [
  ["Space / →", "Next"],
  ["←", "Back"],
  ["S", "Swap"],
  ["O", "Off-plan"],
  ["R", "Requests"],
  ["V", "Visuals"],
  ["F", "Full screen"],
];

/** Keys typed into a field, or with a modifier, aren't shortcuts. */
function isShortcut(event: globalThis.KeyboardEvent): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  const target = event.target as HTMLElement | null;
  return !target?.closest("input, textarea, select, [contenteditable='true']");
}

/**
 * Full-screen Perform mode: the DJ's dashboard for a dark booth, read from a
 * metre away. Now playing (cover, title, artist, BPM with tap tempo,
 * Camelot) with the track's progress and the mix cue; up next with its mix
 * badge and key-shift advice; the set's elapsed/remaining time across the
 * colour-language arc with "you are here"; live chips (peak-hour countdown,
 * the set's own peak, fatigue); big Back / Swap / Next and Off-plan, with
 * keyboard shortcuts; the controller's deck strip when one is connected; the
 * live visualizer as a panel or behind everything (`visuals`, the DJ's
 * choice in the side panel's Visuals tab, which also holds the crowd screen
 * controls, `crowd`); guest requests (`requests`: the side panel's Requests
 * tab scores each one against now playing and the rest of the set, and
 * Accept slots it in at its best position) with the crowd's live 🔥/❄️/🙌
 * meter while requests are open. The screen is kept awake while it's open.
 *
 * A modal dialog over the `/perform` launcher, which owns the session
 * (`usePerformSession`): exiting leaves the set running, and the launcher
 * (or a reload) comes back to it.
 */
export function PerformMode({
  open,
  onExit,
  title,
  source,
  session,
  gigId,
  gig,
  visuals,
  crowd,
  crowdScreens,
  requests,
  requestsReady,
}: {
  open: boolean;
  onExit: () => void;
  title: string;
  source: string;
  session: PerformSessionApi;
  gigId: string | null;
  gig: GigClockInput | null;
  visuals: PerformVisuals;
  /** The crowd screen's controls, at the top of the Visuals tab. */
  crowd: ReactNode;
  /** Crowd screens connected on this device (a preview plays there, not here) and through the link to other devices. */
  crowdScreens: { local: number; remote: number };
  /** Guest requests and crowd reactions for this session. */
  requests: GuestRequests;
  /** The session is on the server, so requests can open. */
  requestsReady: boolean;
}) {
  const { state, act, controller, log, restart } = session;
  const ended = state.endedAt != null;
  const [at, refreshNow] = useNow(open && !ended);
  const wake = useWakeLock(open && !ended);
  const fullscreen = useFullscreen();
  const [offPlan, setOffPlan] = useState<{ open: boolean; contrast: OffPlanContrast | null }>({ open: false, contrast: null });
  const [panel, setPanel] = useState<{ open: boolean; tab: SetPanelTab }>({ open: false, tab: "order" });
  const [confirmEnd, setConfirmEnd] = useState(false);
  const popupRef = useRef<HTMLDivElement>(null);

  const playing = playingIndex(state);
  const next = upNextIndex(state);
  const nowTrack = playing != null ? state.order[playing] : null;
  const nextTrack = next != null ? state.order[next] : null;
  const thenTrack = next != null ? (state.order[next + 1] ?? null) : null;
  const clock = setClock(state, at);
  const timeline = setTimeline(state, at);
  const cue = nowTrack ? mixCue(nowTrack, nextTrack, clock.trackElapsedMs) : null;
  const connected = controller.status === "ready" && controller.input != null;
  const { choice } = visuals;
  const showVisuals = open && !ended && choice.placement !== "off";
  const audio = useAudioSource({
    source: showVisuals ? choice.source : "clock",
    deviceId: choice.deviceId,
    preview: nowTrack ? { id: nowTrack.spotify_id || nowTrack.key, title: nowTrack.name, artist: nowTrack.artist, duration_ms: nowTrack.duration_ms } : null,
    audible: crowdScreens.local === 0,
  });
  const visualizer = showVisuals ? <Visualizer preset={choice.preset} safe={choice.safe} scene={visuals.scene} analyser={audio.analyser} className="size-full" /> : null;

  const step = (action: PerformAction) => {
    setConfirmEnd(false);
    if (act(action)) refreshNow();
  };
  const openOffPlan = (contrast: OffPlanContrast | null = null) => playing != null && setOffPlan({ open: true, contrast });

  // Shortcuts: only for keys pressed in Perform mode itself (its DOM), so the off-plan dialog, the side panel and tap tempo keep their own keys.
  // React bubbles events out of portals, so the check is on the DOM, not the React tree.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.target as Node) || !isShortcut(event.nativeEvent)) return;
    const run = (fn: () => void) => {
      event.preventDefault();
      // Holding a key down must not race through the set.
      if (!event.repeat) fn();
    };
    switch (event.key) {
      case " ":
      case "ArrowRight":
        return run(() => step({ type: "next" }));
      case "ArrowLeft":
        return run(() => step({ type: "back" }));
      case "s":
      case "S":
        return run(() => step({ type: "swap" }));
      case "o":
      case "O":
        return run(() => openOffPlan());
      case "r":
      case "R":
        return run(() => setPanel({ open: true, tab: "requests" }));
      case "v":
      case "V":
        return run(() => setPanel({ open: true, tab: "visuals" }));
      case "f":
      case "F":
        return run(fullscreen.toggle);
    }
  };

  const findContrast = (alert: PacingAlert) =>
    alert.contrast && openOffPlan({ label: CONTRAST_LABEL[alert.kind] ?? "a contrast", reason: alert.title, filter: alert.contrast });

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next, details) => {
        // Escape leaves full screen in the browser; it must never drop the DJ out of the set.
        if (!next && details.reason === "escape-key") return;
        if (!next) onExit();
      }}
    >
      <Dialog.Portal>
        <Dialog.Popup
          ref={popupRef}
          // Focus the dashboard itself, not its first button: the keys work at once and no focus ring sits on a chip.
          initialFocus={popupRef}
          aria-label={`Perform mode: ${title}`}
          onKeyDown={onKeyDown}
          className="app-texture fixed inset-0 z-[100] flex flex-col overflow-y-auto outline-none"
          data-perform-mode
        >
          {choice.placement === "background" && visualizer && (
            <div className="pointer-events-none fixed inset-0 opacity-90" data-testid="visualizer-background">
              {visualizer}
            </div>
          )}
          <div className="app-grain pointer-events-none fixed inset-0" aria-hidden="true" />
          <div className="relative mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-4 px-4 pt-3 md:px-8 md:pt-4">
            <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[11px] font-semibold uppercase tracking-widest text-foreground/60 md:text-xs">Perform · {source}</p>
                <h1 className="gradient-flow-text truncate text-lg font-bold tracking-tight md:text-2xl">{title}</h1>
              </div>
              <div className="order-last w-full md:order-none md:w-auto">
                <StatusChips
                  wake={wake}
                  log={log}
                  started={playing != null}
                  controller={controller}
                  onController={() => setPanel({ open: true, tab: "controller" })}
                  crowdScreens={crowdScreens.local + crowdScreens.remote}
                  onCrowd={() => setPanel({ open: true, tab: "visuals" })}
                />
              </div>
              <div className="flex items-center gap-1.5 md:gap-2">
                <HeaderButton label="Running order" onClick={() => setPanel({ open: true, tab: "order" })}>
                  <ListMusic className="size-4" />
                </HeaderButton>
                <HeaderButton label={requests.pending.length > 0 ? `Requests (${requests.pending.length} waiting)` : "Requests"} onClick={() => setPanel({ open: true, tab: "requests" })} count={requests.pending.length}>
                  <Inbox className="size-4" />
                </HeaderButton>
                {/* On a phone the controller and crowd chips below open these tabs, leaving the set's name room. */}
                <HeaderButton label="Controller" onClick={() => setPanel({ open: true, tab: "controller" })} className="max-sm:hidden">
                  <Cable className="size-4" />
                </HeaderButton>
                <HeaderButton label="Visuals and crowd screen" onClick={() => setPanel({ open: true, tab: "visuals" })} className="max-sm:hidden">
                  <AudioWaveform className="size-4" />
                </HeaderButton>
                {fullscreen.supported && (
                  <HeaderButton label={fullscreen.active ? "Leave full screen" : "Full screen"} onClick={fullscreen.toggle}>
                    {fullscreen.active ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
                  </HeaderButton>
                )}
                {playing != null && !ended && (
                  <button
                    type="button"
                    onClick={() => (confirmEnd ? step({ type: "end" }) : setConfirmEnd(true))}
                    onBlur={() => setConfirmEnd(false)}
                    className={cn(SECONDARY_BUTTON_CLASS, "h-9 px-2.5 md:h-10 md:px-3", confirmEnd && "border-red-400/60 bg-red-500/15 text-red-200 hover:bg-red-500/25 hover:text-red-100")}
                    style={confirmEnd ? undefined : cohesiveSurfaceStyle()}
                  >
                    <Square className="size-4" />
                    {confirmEnd ? "Tap again to end" : <span className="sr-only sm:not-sr-only">End set</span>}
                  </button>
                )}
                <button type="button" onClick={onExit} className={cn(SECONDARY_BUTTON_CLASS, "h-9 px-2.5 md:h-10 md:px-3")} style={cohesiveSurfaceStyle()}>
                  <LogOut className="size-4" />
                  <span className="sr-only sm:not-sr-only">Exit</span>
                </button>
              </div>
            </header>

            <SetArc timeline={timeline} clock={clock} playing={playing} count={state.order.length} />

            {ended ? (
              <SetDone elapsedMs={clock.elapsedMs} played={state.starts.length} offPlan={state.order.slice(0, state.starts.length).filter((t) => t.off_plan).length} requests={state.order.slice(0, state.starts.length).filter((t) => t.request).length} skipped={state.skipped.length} reviewHref={gigId ? `/gigs/${gigId}/review` : null} onExit={onExit} onRestart={restart} />
            ) : (
              <>
                <div className="grid flex-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                  <NowPlaying track={nowTrack} elapsedMs={clock.trackElapsedMs} cue={cue} onTaps={visuals.onTaps} />
                  <div className="flex min-w-0 flex-col gap-4">
                    <UpNext playing={nowTrack} track={nextTrack} then={thenTrack} onSkip={() => step({ type: "skip" })} />
                    {requests.url && playing != null && <ReactionMeter counts={requests.reactions} />}
                    {/* The phases 10–18 track's deck strip, as is, under up next: the transport stays on screen. */}
                    {connected && (
                      <section aria-label="Decks" className="rounded-xl border border-border p-2.5" style={cohesiveSurfaceStyle()}>
                        <DeckStrip sync={controller.sync} trackTitle={(p) => `#${p + 1} ${state.order[p]?.name ?? "Unknown track"}`} />
                      </section>
                    )}
                    {/* Fills what up next leaves of the row (no height of its own), so the dashboard never grows for it. */}
                    {choice.placement === "panel" && visualizer && (
                      <section aria-label="Visualizer" className="flex min-h-[8rem] flex-1 flex-col gap-2 rounded-xl border border-border p-2.5" style={cohesiveSurfaceStyle()}>
                        <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg" data-testid="visualizer-panel">
                          <div className="absolute inset-0">{visualizer}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPanel({ open: true, tab: "visuals" })}
                          className="flex items-center justify-between gap-2 rounded-md px-1 text-left text-xs text-foreground/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
                        >
                          <span className="truncate">
                            {PRESETS[choice.preset].label} · {audio.analyser ? AUDIO_SOURCE_LABELS[choice.source].label : "BPM clock"}
                            {!choice.safe && " · safe mode off"}
                          </span>
                          <span className="flex-shrink-0 font-medium text-[#c084fc]">Visuals</span>
                        </button>
                      </section>
                    )}
                  </div>
                </div>

                <IntelChips state={state} at={at} gig={gig} onFindContrast={findContrast} />

                {/* Pinned to the bottom on every screen: on a short laptop or a phone the rest scrolls behind it. */}
                <nav aria-label="Set controls" className="sticky bottom-0 -mx-4 mt-auto border-t border-white/5 bg-[#08070f]/90 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md md:-mx-8 md:px-8 md:pb-4">
                  <div className="grid grid-cols-[1fr_1fr_1fr_1.6fr] gap-2 md:flex md:items-stretch md:gap-3">
                    <button type="button" onClick={() => step({ type: "back" })} disabled={playing == null || playing === 0} className={cn(SECONDARY_BUTTON_CLASS, TRANSPORT, SIDE, "md:w-36")} style={cohesiveSurfaceStyle()}>
                      <ChevronLeft className="size-5" />
                      Back
                    </button>
                    <button type="button" onClick={() => step({ type: "swap" })} disabled={next == null || next + 1 >= state.order.length} className={cn(SECONDARY_BUTTON_CLASS, TRANSPORT, SIDE, "md:w-36")} style={cohesiveSurfaceStyle()} title="Up next swaps with the track after it">
                      <ArrowLeftRight className="size-5" />
                      Swap
                    </button>
                    <p className="hidden min-w-0 flex-1 flex-wrap content-center items-center justify-center gap-x-4 gap-y-1.5 px-2 text-xs text-foreground/60 md:order-4 md:flex" aria-label="Keyboard shortcuts">
                      {SHORTCUTS.map(([key, action]) => (
                        <span key={action} className="inline-flex items-center gap-1.5">
                          <kbd className="rounded border border-white/20 bg-white/5 px-1.5 py-0.5 font-mono text-[11px] text-foreground/85">{key}</kbd>
                          {action}
                        </span>
                      ))}
                    </p>
                    <button type="button" onClick={() => openOffPlan()} disabled={playing == null} className={cn(SECONDARY_BUTTON_CLASS, TRANSPORT, SIDE, "md:order-last md:w-44")} style={cohesiveSurfaceStyle()}>
                      <Sparkles className="size-5 text-[#c084fc]" />
                      Off-plan
                    </button>
                    <button type="button" onClick={() => step({ type: "next" })} disabled={next == null} className={cn(ACCENT_BUTTON_CLASS, TRANSPORT, "gap-1 text-lg md:order-3 md:w-72")}>
                      {playing == null ? <Play className="size-5" /> : null}
                      {playing == null ? "Start set" : "Next"}
                      {playing != null && <ChevronRight className="size-5" />}
                    </button>
                  </div>
                </nav>
              </>
            )}
          </div>

          <OffPlanDialog
            open={offPlan.open}
            onOpenChange={(value) => setOffPlan((current) => ({ ...current, open: value }))}
            playing={nowTrack}
            plannedNext={nextTrack}
            order={state.order}
            gigId={gigId}
            contrast={offPlan.contrast}
            onPick={(track) => {
              if (act({ type: "off_plan", track })) toast({ title: `${track.name} is up next`, description: "Off-plan. The plan picks up after it." });
            }}
          />
          <SetPanel
            open={panel.open}
            tab={panel.tab}
            onOpenChange={(value) => setPanel((current) => ({ ...current, open: value }))}
            onTabChange={(tab) => setPanel((current) => ({ ...current, tab }))}
            state={state}
            controller={controller}
            onPlayNext={(position) => step({ type: "play_next", position })}
            returnFocus={popupRef}
            requests={
              <RequestQueue
                requests={requests}
                ready={requestsReady}
                order={state.order}
                from={state.starts.length}
                onAccept={(request, fit) => {
                  if (!act(requestStep(request, fit))) return;
                  refreshNow();
                  const { wait } = fit.slot;
                  toast({ title: `${request.track.name} is in`, description: wait === 0 ? "Up next." : `In ${wait} ${wait === 1 ? "track" : "tracks"}, where it mixes best.` });
                }}
              />
            }
            visuals={
              <VisualsPanel
                choice={choice}
                onChange={visuals.update}
                audio={{ status: showVisuals ? audio.status : "clock", label: audio.label, detail: audio.detail, resume: audio.resume }}
                bpm={nowTrack?.bpm ?? null}
                onTaps={visuals.onTaps}
                crowd={crowd}
              />
            }
          />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function HeaderButton({ label, onClick, count = 0, className, children }: { label: string; onClick: () => void; count?: number; className?: string; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className={cn(SECONDARY_BUTTON_CLASS, "relative size-9 p-0 md:size-10", className)} style={cohesiveSurfaceStyle()}>
      {children}
      {count > 0 && (
        <span className="absolute -right-1.5 -top-1.5 min-w-5 rounded-full bg-[#a855f7] px-1 text-center font-mono text-[11px] font-bold leading-5 text-white shadow-[0_0_12px_rgba(168,85,247,0.6)]" aria-hidden="true">
          {count}
        </span>
      )}
    </button>
  );
}

function SetDone({
  elapsedMs,
  played,
  offPlan,
  requests,
  skipped,
  reviewHref,
  onExit,
  onRestart,
}: {
  elapsedMs: number;
  played: number;
  offPlan: number;
  requests: number;
  skipped: number;
  /** The gig's review page, when the set belongs to a gig (Phase 6). */
  reviewHref: string | null;
  onExit: () => void;
  onRestart: () => void;
}) {
  return (
    <section aria-label="Set done" className="flex flex-1 flex-col items-center justify-center gap-4 py-10 text-center">
      <p className="gradient-flow-text text-4xl font-bold tracking-tight md:text-6xl">Set done</p>
      <p className="text-lg text-foreground/80 md:text-2xl">
        {formatDuration(elapsedMs)} · {played} {played === 1 ? "track" : "tracks"} played
        {offPlan > 0 && ` · ${offPlan} off-plan`}
        {requests > 0 && ` · ${requests} ${requests === 1 ? "request" : "requests"}`}
        {skipped > 0 && ` · ${skipped} skipped`}
      </p>
      <p className="max-w-md text-sm text-foreground/60">
        {reviewHref ? "Every step is logged with its time. Look back on it in the gig's review." : "The perform log has every step with its time, ready for the review."}
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        {reviewHref && (
          <Link href={reviewHref} className={cn(ACCENT_BUTTON_CLASS, "h-12 px-5 text-base")}>
            Review the set
          </Link>
        )}
        <button type="button" onClick={onExit} className={cn(reviewHref ? SECONDARY_BUTTON_CLASS : ACCENT_BUTTON_CLASS, "h-12 px-5 text-base")} style={reviewHref ? cohesiveSurfaceStyle() : undefined}>
          Back to the launcher
        </button>
        <button type="button" onClick={onRestart} className={cn(SECONDARY_BUTTON_CLASS, "h-12 px-5 text-base")} style={cohesiveSurfaceStyle()}>
          Perform it again
        </button>
      </div>
    </section>
  );
}
