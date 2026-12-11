"use client";

/**
 * The visualizer's audio source as React state: opens the microphone /
 * line-in or the playing track's preview (`lib/visualizer/audio.ts`) for the
 * chosen source, and says how it went. Whatever fails — the microphone
 * refused or missing, no preview for the track — the visualizer keeps going
 * on the BPM clock and the status says why.
 *
 * Statuses: `clock` (the BPM clock source; no audio), `starting`, `on`,
 * `needs-click` (the browser holds audio until a click: `resume`),
 * `denied`, `unavailable`, `error`.
 *
 * Key exports: `useAudioSource`, `useAudioInputs`, `AudioStatus`,
 * `AUDIO_STATUS_TEXT`.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { audioContext, audioInputs, audioSuspended, openMic, openPreview, resumeAudio, type AudioInput, type PreviewTrack } from "@/lib/visualizer/audio";
import type { AudioSourceId } from "@/lib/visualizer/settings";

export type AudioStatus = "clock" | "starting" | "on" | "needs-click" | "denied" | "unavailable" | "error";

export const AUDIO_STATUS_TEXT: Record<AudioStatus, string> = {
  clock: "On the BPM clock",
  starting: "Starting audio…",
  on: "Listening",
  "needs-click": "Click to start the audio",
  denied: "Microphone blocked · on the BPM clock",
  unavailable: "No audio · on the BPM clock",
  error: "Audio failed · on the BPM clock",
};

interface SourceState {
  status: AudioStatus;
  analyser: AnalyserNode | null;
  label: string | null;
  detail: string | null;
}

const CLOCK: SourceState = { status: "clock", analyser: null, label: null, detail: null };

function failure(err: unknown): SourceState {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return { ...CLOCK, status: "denied", detail: "The browser refused the microphone. Allow it in the site settings." };
  if (name === "NotFoundError" || name === "OverconstrainedError") return { ...CLOCK, status: "unavailable", detail: "No microphone or line-in found." };
  return { ...CLOCK, status: "error", detail: err instanceof Error ? err.message : "Audio failed." };
}

export function useAudioSource({
  source,
  deviceId,
  preview,
  audible = true,
}: {
  source: AudioSourceId;
  deviceId: string | null;
  /** The playing track, for the preview source. */
  preview: PreviewTrack | null;
  /** Preview only: play it out loud here (or only analyse it). */
  audible?: boolean;
}) {
  const [state, setState] = useState<SourceState>(CLOCK);
  const input = useRef<AudioInput | null>(null);
  const audibleRef = useRef(audible);
  const previewId = preview?.id ?? null;
  // Only a preview source opens again when the track changes; the microphone keeps listening.
  const previewKey = source === "preview" ? previewId : null;
  const previewRef = useRef(preview);
  useEffect(() => {
    previewRef.current = preview;
  });

  useEffect(() => {
    let cancelled = false;
    const opened: { current: AudioInput | null } = { current: null };
    const settle = (next: SourceState) => {
      if (!cancelled) setState(next);
    };
    if (source === "clock") {
      settle(CLOCK);
      return;
    }
    settle({ ...CLOCK, status: "starting" });
    void (async () => {
      try {
        const track = previewRef.current;
        if (source === "preview" && !track) return settle({ ...CLOCK, status: "unavailable", detail: "Nothing is playing yet." });
        const next = source === "mic" ? await openMic(deviceId) : await openPreview(track!, { audible: audibleRef.current });
        if (!next) return settle({ ...CLOCK, status: "unavailable", detail: "No preview for this track." });
        if (cancelled) return next.stop();
        opened.current = next;
        input.current = next;
        // A preview whose element wouldn't play is silent however the context is: it needs the click too.
        settle({ status: audioSuspended() || next.playing === false ? "needs-click" : "on", analyser: next.analyser, label: next.label, detail: null });
      } catch (err) {
        settle(failure(err));
      }
    })();
    const ctx = audioContext();
    const onState = () => setState((s) => (s.analyser ? { ...s, status: ctx.state === "running" ? "on" : "needs-click" } : s));
    ctx.addEventListener("statechange", onState);
    return () => {
      cancelled = true;
      ctx.removeEventListener("statechange", onState);
      opened.current?.stop();
      if (input.current === opened.current) input.current = null;
    };
  }, [source, deviceId, previewKey]);

  useEffect(() => {
    audibleRef.current = audible;
    input.current?.setAudible?.(audible);
  }, [audible, state.analyser]);

  // The click resumes the context and, for a preview, tries its element again; the status says whether that worked.
  const resume = useCallback(
    () =>
      void (async () => {
        await resumeAudio();
        const current = input.current;
        const playing = (await current?.start?.()) ?? true;
        // A source opened meanwhile (the next track's preview) has its own status.
        if (input.current !== current) return;
        setState((s) => (s.analyser ? { ...s, status: playing && !audioSuspended() ? "on" : "needs-click" } : s));
      })(),
    []
  );
  return { ...state, resume };
}

/**
 * Microphones / line-ins for the picker while `enabled`, refreshed when
 * devices change and when `refresh` does (pass the source status: names
 * appear once the microphone is allowed).
 */
export function useAudioInputs(enabled: boolean, refresh: unknown): { id: string; label: string }[] {
  const [inputs, setInputs] = useState<{ id: string; label: string }[]>([]);
  useEffect(() => {
    if (!enabled || typeof navigator === "undefined" || !navigator.mediaDevices) return;
    let cancelled = false;
    const refresh = () => void audioInputs().then((list) => !cancelled && setInputs(list));
    refresh();
    navigator.mediaDevices.addEventListener("devicechange", refresh);
    return () => {
      cancelled = true;
      navigator.mediaDevices.removeEventListener("devicechange", refresh);
    };
  }, [enabled, refresh]);
  return inputs;
}
