"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Pause, Play, X } from "lucide-react";
import { Artwork } from "@/components/artwork";
import type { DigTrack } from "@/lib/dig/model";
import { trackLine } from "@/lib/dig/model";
import { previewLine } from "@/lib/dig/view";
import { cn } from "@/lib/utils";

type PlayerStatus = "loading" | "playing" | "paused" | "unavailable";

interface PlayerState {
  track: DigTrack | null;
  status: PlayerStatus;
}

interface PlayerApi extends PlayerState {
  toggle: (track: DigTrack) => void;
  stop: () => void;
}

const PlayerContext = createContext<PlayerApi | null>(null);
/** Playback position 0–1, apart from the player so rows don't re-render on every tick. */
const ProgressContext = createContext(0);

/** Spotify previews play from `preview_url`; Deezer ones through `POST /api/deezer/preview` (signed URLs expire, so rows don't store them). */
export const canPreview = (track: Pick<DigTrack, "preview_url" | "preview_provider">) =>
  Boolean(track.preview_url) || track.preview_provider === "deezer";

async function resolvePreview(track: DigTrack): Promise<string | null> {
  if (track.preview_url) return track.preview_url;
  if (track.preview_provider !== "deezer") return null;
  const res = await fetch("/api/deezer/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: track.title, artist: track.artist, isrc: track.isrc, duration_ms: track.duration_ms, spotify_id: track.spotify_id }),
  });
  if (!res.ok) return null;
  return URL.createObjectURL(await res.blob());
}

/** One shared 30-second preview player for a page: rows call `toggle`, the bar shows what's playing. */
export function PreviewPlayerProvider({ children }: { children: React.ReactNode }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const urls = useRef(new Map<string, string | null>());
  const wanted = useRef<string | null>(null);
  const [state, setState] = useState<PlayerState>({ track: null, status: "paused" });
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const element = new Audio();
    element.preload = "auto";
    audio.current = element;
    const onTime = () => setProgress(element.duration ? element.currentTime / element.duration : 0);
    const onEnd = () => setState((s) => ({ ...s, status: "paused" }));
    element.addEventListener("timeupdate", onTime);
    element.addEventListener("ended", onEnd);
    const cache = urls.current;
    return () => {
      element.pause();
      element.removeEventListener("timeupdate", onTime);
      element.removeEventListener("ended", onEnd);
      for (const url of cache.values()) if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
    };
  }, []);

  const stop = useCallback(() => {
    wanted.current = null;
    audio.current?.pause();
    setState({ track: null, status: "paused" });
    setProgress(0);
  }, []);

  const toggle = useCallback(async (track: DigTrack) => {
    const element = audio.current;
    if (!element) return;
    if (wanted.current === track.id) {
      if (element.paused) {
        await element.play().catch(() => undefined);
        setState((s) => ({ ...s, status: "playing" }));
      } else {
        element.pause();
        setState((s) => ({ ...s, status: "paused" }));
      }
      return;
    }
    wanted.current = track.id;
    element.pause();
    setState({ track, status: "loading" });
    setProgress(0);
    let url = urls.current.get(track.id);
    if (url === undefined) {
      url = await resolvePreview(track).catch(() => null);
      urls.current.set(track.id, url);
    }
    if (wanted.current !== track.id) return;
    if (!url) {
      setState({ track, status: "unavailable" });
      return;
    }
    element.src = url;
    const played = await element.play().then(() => true, () => false);
    if (wanted.current === track.id) setState({ track, status: played ? "playing" : "unavailable" });
  }, []);

  const api = useMemo(() => ({ ...state, toggle: (t: DigTrack) => void toggle(t), stop }), [state, toggle, stop]);

  return (
    <PlayerContext.Provider value={api}>
      {children}
      <ProgressContext.Provider value={progress}>
        <PreviewBar />
      </ProgressContext.Provider>
    </PlayerContext.Provider>
  );
}

export function usePreviewPlayer(): PlayerApi {
  const api = useContext(PlayerContext);
  if (!api) throw new Error("usePreviewPlayer needs a PreviewPlayerProvider");
  return api;
}

/** The track row's play/pause state for `track`. */
export function usePreviewState(track: DigTrack) {
  const player = usePreviewPlayer();
  const current = player.track?.id === track.id;
  return {
    current,
    playing: current && player.status === "playing",
    loading: current && player.status === "loading",
    toggle: () => player.toggle(track),
  };
}

/** Playback position 0–1 of the current preview (re-renders on every tick; use it in small components). */
export const usePreviewProgress = () => useContext(ProgressContext);

/** Fixed above the phone nav (full width from `md`, beside the sidebar); toasts lift above it via `--preview-bar-height`. */
function PreviewBar() {
  const { track, status, toggle, stop } = usePreviewPlayer();
  const progress = useContext(ProgressContext);

  useEffect(() => {
    if (!track) return;
    document.documentElement.style.setProperty("--preview-bar-height", "4.5rem");
    return () => {
      document.documentElement.style.removeProperty("--preview-bar-height");
    };
  }, [track]);

  if (!track) return null;
  const playing = status === "playing";
  return (
    <div
      role="region"
      aria-label="Preview player"
      className="fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-40 border-t border-[#a855f7]/30 bg-zinc-950/95 backdrop-blur-md md:bottom-0 md:left-16"
    >
      <div className="h-0.5 bg-white/5" aria-hidden="true">
        <div className="h-full bg-gradient-to-r from-[#a855f7] to-[#3b82f6]" style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
      <div className="mx-auto flex h-[4.375rem] max-w-6xl items-center gap-3 px-4">
        <button
          type="button"
          onClick={() => toggle(track)}
          disabled={status === "unavailable"}
          aria-label={playing ? "Pause" : "Play"}
          className="flex size-11 flex-shrink-0 items-center justify-center rounded-full border border-[#a855f7]/50 bg-[#a855f7]/20 text-[#d8b4fe] transition-colors hover:bg-[#a855f7]/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50 disabled:opacity-40"
        >
          {status === "loading" ? <Loader2 className="size-5 animate-spin" /> : playing ? <Pause className="size-5" /> : <Play className="size-5 translate-x-px" />}
        </button>
        <Artwork src={track.artwork_url} className="hidden size-10 sm:block" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{trackLine(track)}</p>
          <p className={cn("truncate font-mono text-[11px] uppercase tracking-wide", status === "unavailable" ? "text-amber-300" : "text-muted-foreground")}>
            {status === "unavailable" ? "No preview available for this track" : previewLine(track)}
          </p>
        </div>
        <button
          type="button"
          onClick={stop}
          aria-label="Stop"
          className="flex size-10 flex-shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
        >
          <X className="size-5" />
        </button>
      </div>
    </div>
  );
}
