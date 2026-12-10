"use client";

import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Maximize2, Volume2 } from "lucide-react";
import { RequestQr } from "@/components/requests/request-qr";
import { useAudioSource } from "@/components/visualizer/use-audio-source";
import { Visualizer, type VisualizerScene } from "@/components/visualizer/visualizer";
import { crowdChannelName, crowdLink, HEARTBEAT_MS, INITIAL_CROWD_LINK, parseCrowdMessage, type CrowdLink, type CrowdLinkStatus, type CrowdState } from "@/lib/crowd/protocol";
import { DEFAULT_VISUALIZER } from "@/lib/visualizer/settings";
import { cn } from "@/lib/utils";

const STATUS: Record<CrowdLinkStatus, { text: string; tone: string }> = {
  waiting: { text: "Waiting for the DJ screen…", tone: "border-white/20 bg-black/50 text-foreground/80" },
  connected: { text: "Connected", tone: "border-emerald-400/30 bg-emerald-500/15 text-emerald-200" },
  lost: { text: "Reconnecting…", tone: "border-amber-300/40 bg-amber-500/15 text-amber-100" },
  closed: { text: "DJ screen closed · reconnects when Perform mode is back", tone: "border-white/20 bg-black/60 text-foreground/80" },
};

/** The crowd screen's side of the same-device link: hello until the DJ screen answers, heartbeats after, bye on the way out. */
function useChannelLink(name: string): CrowdLink {
  const [link, dispatch] = useReducer(crowdLink, INITIAL_CROWD_LINK);
  const status = useRef(link.status);
  useEffect(() => {
    status.current = link.status;
  }, [link.status]);
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const id = crypto.randomUUID();
    const bc = new BroadcastChannel(crowdChannelName(name));
    const post = (type: "hello" | "heartbeat" | "bye") => bc.postMessage({ type, from: "crowd", id, at: Date.now() });
    let dj: string | null = null;
    bc.onmessage = (event) => {
      const message = parseCrowdMessage(event.data);
      if (message?.from !== "dj") return;
      dispatch({ type: "message", message, at: Date.now() });
      // A DJ screen we haven't heard (it just opened or reloaded): say we're here now, not at the next heartbeat.
      if (message.id !== dj && message.type !== "bye") post("heartbeat");
      dj = message.type === "bye" ? null : message.id;
    };
    post("hello");
    const beat = window.setInterval(() => {
      // Not paired (yet, or any more): keep announcing, so a DJ screen that opens later answers.
      post(status.current === "connected" ? "heartbeat" : "hello");
      dispatch({ type: "tick", at: Date.now() });
    }, HEARTBEAT_MS);
    const bye = () => post("bye");
    window.addEventListener("pagehide", bye);
    return () => {
      window.removeEventListener("pagehide", bye);
      window.clearInterval(beat);
      bye();
      bc.close();
    };
  }, [name]);
  return link;
}

/** True after `ms` without pointer movement (the cursor and the status step back on a crowd screen). */
function useIdle(ms = 3000): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer = window.setTimeout(() => setIdle(true), ms);
    const wake = () => {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), ms);
    };
    window.addEventListener("pointermove", wake);
    window.addEventListener("keydown", wake);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("keydown", wake);
    };
  }, [ms]);
  return idle;
}

const noop = () => () => {};

/** The page's shell (sidebar, nav) stacks above its content, so the crowd screen goes straight into <body>, once mounted. */
function OverShell({ children }: { children: ReactNode }) {
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  return mounted ? createPortal(children, document.body) : null;
}

const toggleFullscreen = () => {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  else void document.documentElement.requestFullscreen?.().catch(() => undefined);
};

/**
 * The crowd screen (on this device over a BroadcastChannel, or on another
 * through a crowd token — `token-crowd-screen.tsx`): the live visualizer full-bleed, in the set's energy
 * colours, on the DJ's preset and audio source (run here: this screen's own
 * microphone, its own preview playback, or the BPM clock the DJ screen sends
 * — the clock keeps the beat whatever happens to the link); now playing only
 * when the DJ shows it; the set's colour-language arc along the bottom; the
 * request page's QR (`state.requestUrl`, while the DJ has requests open) in
 * its corner; and the pairing status (prominent
 * until connected, then out of the way). F or a double-click: full screen.
 */
export function CrowdView({ link, waitingText, statusText }: { link: CrowdLink; waitingText?: string; statusText?: string }) {
  const state: CrowdState | null = link.state;
  const visuals = state?.visuals ?? DEFAULT_VISUALIZER;
  const audio = useAudioSource({ source: visuals.source, deviceId: null, preview: state?.preview ?? null, audible: true });
  const idle = useIdle();
  const scene: VisualizerScene = useMemo(
    () => ({ clock: state?.clock ?? null, camelot: state?.camelot ?? null, energy: state?.energy ?? 0.25, phase: state?.phase ?? "building", image: state?.track?.image ?? null }),
    [state?.clock, state?.camelot, state?.energy, state?.phase, state?.track?.image]
  );
  const status = STATUS[link.status];
  const quiet = link.status === "connected" && idle && !statusText;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.key === "f" || event.key === "F") && !event.metaKey && !event.ctrlKey) toggleFullscreen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <OverShell>
      <div className={cn("fixed inset-0 z-[100] overflow-hidden bg-black text-foreground", idle && "cursor-none")} onDoubleClick={toggleFullscreen} data-crowd-screen>
        <Visualizer preset={visuals.preset} safe={visuals.safe} scene={scene} analyser={audio.analyser} className="absolute inset-0" />

        <div
          role="status"
          data-testid="crowd-status"
          data-status={link.status}
          data-gone={statusText ? "true" : undefined}
          className={cn(
            "absolute left-4 top-4 max-w-[calc(100%-2rem)] rounded-full border px-3 py-1.5 text-sm font-medium backdrop-blur-md transition-opacity duration-700 md:left-6 md:top-6",
            statusText ? STATUS.closed.tone : status.tone,
            quiet && "opacity-0"
          )}
        >
          {statusText ?? (link.status === "waiting" && waitingText ? waitingText : status.text)}
        </div>

        {!idle && (
          <button
            type="button"
            onClick={toggleFullscreen}
            className="absolute right-4 top-4 inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/50 px-3 py-1.5 text-sm text-foreground/85 backdrop-blur-md hover:bg-black/70 md:right-6 md:top-6"
          >
            <Maximize2 className="size-4" />
            Full screen<span className="hidden md:inline"> · F</span>
          </button>
        )}

        {audio.status === "needs-click" && (
          <button
            type="button"
            onClick={audio.resume}
            className="absolute left-1/2 top-1/2 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full border border-[#a855f7]/50 bg-black/70 px-5 py-3 text-base font-semibold text-[#e9d5ff] backdrop-blur-md hover:bg-black/80"
          >
            <Volume2 className="size-5" />
            {visuals.source === "mic" ? "Start the microphone" : "Start the preview"}
          </button>
        )}

        {state?.track && (
          <div className="absolute bottom-8 left-4 flex max-w-[min(42rem,calc(100%-2rem))] items-center gap-4 rounded-2xl border border-white/10 bg-black/45 p-3 pr-5 backdrop-blur-md md:bottom-10 md:left-8" data-testid="crowd-track">
            {state.track.image && (
              // eslint-disable-next-line @next/next/no-img-element -- remote cover art, as everywhere else
              <img src={state.track.image} alt="" className="size-16 flex-shrink-0 rounded-xl object-cover md:size-24" />
            )}
            <div className="min-w-0">
              <p className="truncate text-xl font-bold tracking-tight md:text-4xl" data-testid="crowd-track-title">
                {state.track.name}
              </p>
              <p className="truncate text-base text-foreground/75 md:text-2xl">{state.track.artist}</p>
              <p className="mt-1 font-mono text-sm text-foreground/60 md:text-base">
                {state.track.bpm != null ? `${Math.round(state.track.bpm)} BPM` : ""}
                {state.track.camelot ? ` · ${state.track.camelot}` : ""}
              </p>
            </div>
          </div>
        )}

        {state?.requestUrl && <RequestQr url={state.requestUrl} className="absolute right-4 top-16 scale-75 origin-top-right md:bottom-10 md:right-8 md:top-auto md:scale-100" />}

        {state && state.arc.length > 0 && (
          <div className="absolute inset-x-0 bottom-0 h-1.5" aria-label="The set so far" data-testid="crowd-arc">
            {state.arc.map((part, i) => (
              <span key={i} className="absolute inset-y-0 opacity-80" style={{ left: `${part.from * 100}%`, width: `${(part.to - part.from) * 100}%`, background: part.color }} />
            ))}
            <span className="absolute -top-1.5 h-3 w-0.5 rounded-full bg-white shadow-[0_0_8px_white]" style={{ left: `${state.here * 100}%` }} />
          </div>
        )}
      </div>
    </OverShell>
  );
}

/** The crowd screen opened from Perform mode on the same device (`/perform/crowd?link=<the set's key>`). */
export function ChannelCrowdScreen({ link }: { link: string }) {
  return <CrowdView link={useChannelLink(link)} />;
}
