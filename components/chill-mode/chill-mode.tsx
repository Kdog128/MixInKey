"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { LogOut, Maximize2, Minimize2, Square } from "lucide-react";
import { ChillNowPlaying, StartMusic } from "@/components/chill-mode/chill-now-playing";
import { ChillQueue } from "@/components/chill-mode/chill-queue";
import { useChillCandidates } from "@/components/chill-mode/use-chill-candidates";
import { useChillPlayback } from "@/components/chill-mode/use-chill-playback";
import { RequestQr } from "@/components/requests/request-qr";
import { Chip, LOG, Short } from "@/components/perform-mode/status-chips";
import { usePerformVisuals } from "@/components/visualizer/use-perform-visuals";
import { Visualizer } from "@/components/visualizer/visualizer";
import { chillTrack } from "@/lib/chill/queue";
import type { ChillSession } from "@/lib/chill/use-chill-session";
import { playingIndex, type PerformTrack } from "@/lib/perform/state";
import { useFullscreen, useWakeLock } from "@/lib/perform/use-screen";
import { ACCENT_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const GLASS = "rounded-2xl border border-white/10 bg-black/45 backdrop-blur-md";
const HEADER_BUTTON = cn(SECONDARY_BUTTON_CLASS, "h-9 border-white/15 bg-black/35 px-2.5 backdrop-blur-md md:h-10 md:px-3");

const playable = (track: PerformTrack) => ({ id: track.spotify_id || track.key, title: track.name, artist: track.artist, duration_ms: track.duration_ms || null });

/** Keys typed into a field, or with a modifier, aren't shortcuts. */
function isShortcut(event: globalThis.KeyboardEvent): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  return !(event.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable='true']");
}

/**
 * Chill mode, for house parties and pre-games where nobody is mixing: the
 * live visualizer full screen on the music itself (previews, analysed as
 * they play — `useChillPlayback`), a calm now playing with the preview's
 * progress, Play/Pause and Skip; the queue, the best fits for what's
 * playing and rolling recommendations that keep it harmonically compatible
 * (`useChillCandidates`); the guest requests (`requests` in the side
 * panel, and the request page's QR on screen for guests to scan,
 * `requestUrl`). Keys: Space play/pause, → skip,
 * F full screen. The screen stays awake.
 *
 * A modal over the `/perform` launcher, like Perform mode. Its session
 * (`useChillSession`, `mode: "chill"`) is owned by the launcher's
 * `ChillLauncher`: Exit stops the music and keeps the queue; End finishes
 * the session.
 */
export function ChillMode({
  open,
  onExit,
  title,
  source,
  session,
  gigId,
  requests,
  requestUrl,
}: {
  open: boolean;
  onExit: () => void;
  title: string;
  source: string;
  session: ChillSession;
  gigId: string | null;
  /** The DJ's request queue (link controls, scored requests) for the side panel. */
  requests?: ReactNode;
  /** The guest request page while its link is on. */
  requestUrl?: string | null;
}) {
  const { state, act, log, restart } = session;
  const ended = state.endedAt != null;
  const active = open && !ended;
  const playing = playingIndex(state);
  const nowTrack = playing != null && !ended ? state.order[playing] : null;
  const previous = playing != null && playing > 0 ? state.order[playing - 1] : null;
  const queued = state.order.slice(state.starts.length);
  const visuals = usePerformVisuals(state);
  const wake = useWakeLock(active);
  const fullscreen = useFullscreen();
  const [rolling, setRolling] = useState(true);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const playback = useChillPlayback({
    active,
    track: nowTrack ? { key: nowTrack.key, ...playable(nowTrack) } : null,
    next: queued[0] ? playable(queued[0]) : null,
    onEnded: () => act({ type: "next" }, "auto"),
  });
  const { fits, loading, note } = useChillCandidates({ active, session, gigId, rolling });
  const { choice } = visuals;

  const skip = () => act({ type: "next" });

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.target as Node) || !isShortcut(event.nativeEvent)) return;
    const run = (fn: () => void) => {
      event.preventDefault();
      if (!event.repeat) fn();
    };
    switch (event.key) {
      case " ":
        return run(() => (nowTrack ? playback.toggle() : act({ type: "next" })));
      case "ArrowRight":
        return run(skip);
      case "f":
      case "F":
        return run(fullscreen.toggle);
    }
  };

  const logInfo = playing != null || log.pending > 0 ? LOG[log.status] : null;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next, details) => {
        // Escape leaves full screen in the browser; it must never stop the party.
        if (!next && details.reason === "escape-key") return;
        if (!next) onExit();
      }}
    >
      <Dialog.Portal>
        <Dialog.Popup aria-label={`Chill mode: ${title}`} onKeyDown={onKeyDown} className="fixed inset-0 z-[100] overflow-y-auto bg-[#05040a] outline-none" data-chill-mode>
          {active && (
            <div className="pointer-events-none fixed inset-0" data-testid="chill-visualizer">
              <Visualizer preset={choice.preset} safe={choice.safe} scene={visuals.scene} analyser={playback.analyser} className="size-full" />
            </div>
          )}
          {/* Keeps the text readable over the brightest preset without dimming the middle of the screen. */}
          <div className="pointer-events-none fixed inset-0 bg-gradient-to-b from-black/55 via-transparent to-black/70" aria-hidden="true" />

          <div className="relative mx-auto flex min-h-dvh w-full max-w-[1600px] flex-col gap-4 p-4 md:p-6 lg:flex-row lg:items-stretch">
            <div className="flex min-h-[calc(100dvh-2rem)] min-w-0 flex-1 flex-col gap-4 md:min-h-[calc(100dvh-3rem)]">
              <header className="flex flex-wrap items-start gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11px] font-semibold uppercase tracking-widest text-foreground/65 md:text-xs">Chill mode · {source}</p>
                  <h1 className="gradient-flow-text truncate text-lg font-bold tracking-tight md:text-2xl">{title}</h1>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="Status">
                    <Chip tone={wake === "on" ? "ok" : "warn"} title={wake === "on" ? "The screen won't dim or lock while Chill mode is open." : "This browser didn't keep the screen awake. Turn off auto-lock for the party."}>
                      <span data-testid="wake-lock" data-wake={wake}>
                        <Short short={wake === "on" ? "Awake" : "May sleep"} long={wake === "on" ? "Screen stays on" : "Screen may sleep"} />
                      </span>
                    </Chip>
                    {logInfo && (
                      <Chip tone={logInfo.tone} title={logInfo.title}>
                        <span data-testid="log-status" data-log={log.status}>
                          <Short short={logInfo.short} long={logInfo.label(log.pending)} />
                        </span>
                      </Chip>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 md:gap-2">
                  {fullscreen.supported && (
                    <button type="button" onClick={fullscreen.toggle} aria-label={fullscreen.active ? "Leave full screen" : "Full screen"} title="Full screen (F)" className={cn(HEADER_BUTTON, "w-9 px-0 md:w-10")}>
                      {fullscreen.active ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
                    </button>
                  )}
                  {playing != null && !ended && (
                    <button
                      type="button"
                      onClick={() => (confirmEnd ? act({ type: "end" }) : setConfirmEnd(true))}
                      onBlur={() => setConfirmEnd(false)}
                      className={cn(HEADER_BUTTON, confirmEnd && "border-red-400/60 bg-red-500/15 text-red-200 hover:bg-red-500/25 hover:text-red-100")}
                    >
                      <Square className="size-4" />
                      {confirmEnd ? "Tap again to end" : <span className="sr-only sm:not-sr-only">End</span>}
                    </button>
                  )}
                  <button type="button" onClick={onExit} className={HEADER_BUTTON}>
                    <LogOut className="size-4" />
                    <span className="sr-only sm:not-sr-only">Exit</span>
                  </button>
                </div>
              </header>

              {ended ? (
                <ChillDone played={state.starts.length} requests={state.order.slice(0, state.starts.length).filter((t) => t.request).length} onExit={onExit} onRestart={restart} />
              ) : (
                <>
                  <div className="flex flex-1 items-center justify-center py-6">
                    {!nowTrack ? (
                      <StartMusic label={`Start the music · ${state.order.length} ${state.order.length === 1 ? "track" : "tracks"} queued`} onStart={() => act({ type: "next" })} />
                    ) : (
                      playback.status === "needs-click" && <StartMusic label="Tap to start the music" onStart={playback.toggle} />
                    )}
                  </div>
                  <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                    {nowTrack && (
                      <ChillNowPlaying track={nowTrack} previous={previous} engine={playback.engine} status={playback.status} onToggle={playback.toggle} onSkip={skip} canSkip={queued.length > 0} />
                    )}
                    {requestUrl && <RequestQr url={requestUrl} className="w-full md:w-auto" />}
                  </div>
                  {playback.note && <p className="text-xs text-foreground/60">{playback.note}</p>}
                </>
              )}
            </div>

            {!ended && (
              <aside aria-label="Queue and recommendations" className={cn(GLASS, "w-full flex-shrink-0 p-4 lg:max-h-[calc(100dvh-3rem)] lg:w-[23rem] lg:overflow-y-auto")}>
                <ChillQueue
                  playing={nowTrack}
                  queued={queued}
                  fits={fits}
                  loadingFits={loading}
                  note={note}
                  rolling={rolling}
                  onRolling={setRolling}
                  onPlayNext={(fit) => act({ type: "off_plan", track: chillTrack(fit) })}
                  preset={choice.preset}
                  onPreset={(preset) => visuals.update({ preset })}
                  safe={choice.safe}
                  requests={requests}
                />
              </aside>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ChillDone({ played, requests, onExit, onRestart }: { played: number; requests: number; onExit: () => void; onRestart: () => void }) {
  return (
    <section aria-label="Chill session done" className="flex flex-1 flex-col items-center justify-center gap-4 py-10 text-center">
      <p className="gradient-flow-text text-4xl font-bold tracking-tight md:text-6xl">That’s the party</p>
      <p className="text-lg text-foreground/80 md:text-2xl">
        {played} {played === 1 ? "track" : "tracks"} played{requests > 0 && ` · ${requests} ${requests === 1 ? "request" : "requests"}`}
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <button type="button" onClick={onExit} className={cn(ACCENT_BUTTON_CLASS, "h-12 px-5 text-base")}>
          Back to the launcher
        </button>
        <button type="button" onClick={onRestart} className={cn(SECONDARY_BUTTON_CLASS, "h-12 border-white/15 bg-black/35 px-5 text-base")}>
          Chill again
        </button>
      </div>
    </section>
  );
}
