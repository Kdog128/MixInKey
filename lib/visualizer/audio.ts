/**
 * The visualizer's audio inputs (browser only): an `AnalyserNode` on the
 * microphone / line-in, or on a track's 30-second preview, from one shared
 * `AudioContext` per window. The third source, the BPM clock, needs no audio.
 *
 * - `openMic(deviceId)`: `getUserMedia` with the browser's voice processing
 *   off (echo cancellation, noise suppression and auto gain would flatten a
 *   mixer's line out), into an analyser — never to the speakers.
 * - `openPreview(track, { audible })`: the preview's bytes (`previewBytes`
 *   from `lib/waveform.ts`: the track's preview URL or the Deezer route; mock
 *   mode's synthesized clips) looped in an `<audio>` element routed through
 *   the analyser, and to the speakers only when `audible` (`setAudible`
 *   changes it later), so one window plays it while others only analyse it.
 * - `audioInputs()`: the microphones / line-ins for the device picker (their
 *   names show once the browser has been allowed the microphone).
 * - `resumeAudio()`: browsers start an `AudioContext` suspended until a
 *   click, and iPhones leave it `interrupted` after a call or backgrounding;
 *   it resumes either. The crowd screen asks for one when it needs to. It
 *   doesn't wait for a click that hasn't happened (`RESUME_WAIT_MS`), so
 *   Chill mode can show its tap-to-start control.
 *
 * Used by `components/visualizer/use-audio-source.ts` and Chill mode's
 * playback (`lib/chill/playback.ts`). Key exports: `AudioInput`, `openMic`,
 * `openPreview`, `audioInputs`, `audioContext`, `createAnalyser`,
 * `resumeAudio`, `RESUME_WAIT_MS`, `audioSuspended`, `PreviewTrack`.
 */
import { ANALYSER_SMOOTHING } from "@/lib/visualizer/dsp";
import { previewBytes } from "@/lib/waveform";

export interface AudioInput {
  analyser: AnalyserNode;
  /** The device's or the track's name. */
  label: string;
  /** Preview only: route it to the speakers or not. */
  setAudible?: (audible: boolean) => void;
  /** Preview only: false when its element wouldn't play (autoplay held it, or the audio failed). */
  playing?: boolean;
  /** Preview only: tries the element again (call from a click); resolves whether it plays. */
  start?: () => Promise<boolean>;
  stop: () => void;
}

export interface PreviewTrack {
  id: string;
  title: string;
  artist: string;
  duration_ms?: number | null;
}

let context: AudioContext | null = null;

export function audioContext(): AudioContext {
  context ??= new AudioContext({ latencyHint: "interactive" });
  return context;
}

/** Not playing but can be resumed: `suspended`, or WebKit's `interrupted` after a call or the tab going to the background. */
const resumable = (state: string) => state !== "running" && state !== "closed";

export const audioSuspended = () => context != null && resumable(context.state);

/** How long `resumeAudio` waits: without a click, Chrome keeps the resume pending until the next one. */
export const RESUME_WAIT_MS = 300;

/** Resumes the shared context (call from a click); resolves whether it's running, after `RESUME_WAIT_MS` at most. */
export async function resumeAudio(): Promise<boolean> {
  const ctx = audioContext();
  if (resumable(ctx.state)) {
    let wait: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([ctx.resume().catch(() => undefined), new Promise((resolve) => (wait = setTimeout(resolve, RESUME_WAIT_MS)))]);
    clearTimeout(wait);
  }
  return ctx.state === "running";
}

/** An analyser set up the way the engine reads it (FFT size, smoothing, dB range); Chill mode's playback uses it too. */
export function createAnalyser(ctx: AudioContext): AnalyserNode {
  const node = ctx.createAnalyser();
  node.fftSize = 2048;
  node.smoothingTimeConstant = ANALYSER_SMOOTHING;
  node.minDecibels = -100;
  node.maxDecibels = -30;
  return node;
}

export async function openMic(deviceId: string | null): Promise<AudioInput> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });
  const ctx = audioContext();
  const node = createAnalyser(ctx);
  const source = ctx.createMediaStreamSource(stream);
  source.connect(node);
  void ctx.resume().catch(() => undefined);
  const track = stream.getAudioTracks()[0];
  return {
    analyser: node,
    label: track?.label || "Microphone",
    stop: () => {
      source.disconnect();
      for (const t of stream.getTracks()) t.stop();
    },
  };
}

export async function openPreview(track: PreviewTrack, { audible }: { audible: boolean }): Promise<AudioInput | null> {
  const bytes = await previewBytes({ id: track.id, title: track.title, artist: track.artist, preview_url: null, duration_ms: track.duration_ms ?? null });
  if (!bytes) return null;
  const url = URL.createObjectURL(new Blob([bytes]));
  const element = new Audio(url);
  element.loop = true;
  const ctx = audioContext();
  const node = createAnalyser(ctx);
  const source = ctx.createMediaElementSource(element);
  source.connect(node);
  let out = false;
  const setAudible = (on: boolean) => {
    if (on === out) return;
    out = on;
    if (on) node.connect(ctx.destination);
    else node.disconnect();
  };
  setAudible(audible);
  void ctx.resume().catch(() => undefined);
  const start = () => element.play().then(() => true, () => false);
  // Autoplay may wait for a click: it's tried again once the context runs, and `start` lets the click try at once.
  const playing = await start();
  if (!playing) ctx.addEventListener("statechange", () => void start(), { once: true });
  return {
    analyser: node,
    label: `${track.title} · preview`,
    setAudible,
    playing,
    start,
    stop: () => {
      element.pause();
      source.disconnect();
      node.disconnect();
      URL.revokeObjectURL(url);
    },
  };
}

export async function audioInputs(): Promise<{ id: string; label: string }[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === "audioinput")
    .map((d, i) => ({ id: d.deviceId, label: d.label || (d.deviceId === "default" ? "Default input" : `Input ${i + 1}`) }));
}
