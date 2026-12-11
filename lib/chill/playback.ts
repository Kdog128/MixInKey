/**
 * Chill mode's music (browser only): one small `PlaybackEngine` interface
 * and the engine behind it today — the tracks' 30-second previews.
 *
 * `PreviewPlayback` plays each track's preview once (no loop) through one
 * `<audio>` element routed gain → analyser → speakers on the window's shared
 * `AudioContext` (`lib/visualizer/audio.ts`), so the visualizer reacts to
 * what's playing. It fades in and out, reports `ended` (Chill mode moves
 * the queue on), and keeps a few previews' bytes in memory so the next one
 * starts at once (`prefetch`). Bytes come from `previewBytes`
 * (`lib/waveform.ts`: the track's preview URL, else the Deezer route; mock
 * mode's synthesized clips). The element sits hidden in the page
 * (`data-chill-playback`) so tests can seek it.
 *
 * The Spotify Web Playback SDK engine is `lib/chill/spotify.ts`, behind
 * `NEXT_PUBLIC_SPOTIFY_PLAYBACK=1` (see `lib/chill/README.md` for limits);
 * `choosePlayback` decides which one runs.
 *
 * Key exports: `PlaybackEngine`, `PlaybackTrack`, `PlaybackStatus`,
 * `PreviewPlayback`, `choosePlayback`, `PlaybackChoice`, `FADE_S`.
 */
import { audioContext, createAnalyser, resumeAudio } from "@/lib/visualizer/audio";
import { previewBytes } from "@/lib/waveform";

export interface PlaybackTrack {
  /** Spotify id when it has one (the SDK plays `spotify:track:<id>`), else any stable id. */
  id: string;
  title: string;
  artist: string;
  duration_ms: number | null;
}

/**
 * - `loading` — fetching the track.
 * - `playing` / `paused`.
 * - `needs-click` — the browser holds audio until a click (`resume`).
 * - `unavailable` — nothing to play for this track (no preview).
 * - `idle` — nothing loaded.
 */
export type PlaybackStatus = "idle" | "loading" | "playing" | "paused" | "needs-click" | "unavailable";

export interface PlaybackEngine {
  readonly kind: "preview" | "spotify";
  /** For the visualizer; null when the audio can't be analysed (the SDK's protected stream): it runs on the BPM clock. */
  readonly analyser: AnalyserNode | null;
  /** Loads `track` and plays it from the start; resolves to the status it reached. */
  play(track: PlaybackTrack): Promise<PlaybackStatus>;
  /** Fetch ahead (best effort). */
  prefetch(track: PlaybackTrack): void;
  pause(): void;
  resume(): Promise<PlaybackStatus>;
  /** Where the playing track is, in ms. */
  position(): { atMs: number; durationMs: number };
  /** The playing track finished; returns an unsubscribe. */
  onEnded(listener: () => void): () => void;
  destroy(): void;
}

/** Fade in at the start and out over the last this-many seconds of a preview. */
export const FADE_S = 1.2;

const CACHE_SIZE = 4;

export class PreviewPlayback implements PlaybackEngine {
  readonly kind = "preview" as const;
  readonly analyser: AnalyserNode;
  private readonly element: HTMLAudioElement;
  private readonly gain: GainNode;
  private readonly source: MediaElementAudioSourceNode;
  private readonly bytes = new Map<string, Promise<ArrayBuffer | null>>();
  private readonly listeners = new Set<() => void>();
  private url: string | null = null;
  private loadId = 0;
  /** The fade out under way (AudioContext times), and the gain the next one starts from. */
  private fading: { from: number; at: number; until: number } | null = null;
  private level = 1;

  constructor() {
    const ctx = audioContext();
    this.element = document.createElement("audio");
    this.element.preload = "auto";
    this.element.hidden = true;
    this.element.dataset.chillPlayback = "";
    document.body.append(this.element);
    this.source = ctx.createMediaElementSource(this.element);
    this.gain = ctx.createGain();
    this.analyser = createAnalyser(ctx);
    this.source.connect(this.gain).connect(this.analyser).connect(ctx.destination);
    this.element.addEventListener("ended", this.ended);
    this.element.addEventListener("timeupdate", this.fadeOut);
  }

  private readonly ended = () => this.listeners.forEach((listener) => listener());

  /** Starts the fade out once the last `FADE_S` seconds begin (timeupdate fires ~4 times a second). */
  private readonly fadeOut = () => {
    const { currentTime, duration } = this.element;
    if (this.fading || this.element.paused || !Number.isFinite(duration) || duration - currentTime > FADE_S) return;
    const at = audioContext().currentTime;
    this.fading = { from: this.level, at, until: at + Math.max(0.05, duration - currentTime) };
    this.gain.gain.cancelScheduledValues(at);
    this.gain.gain.setValueAtTime(this.level, at);
    this.gain.gain.linearRampToValueAtTime(0, this.fading.until);
  };

  /** Stops a fade out where it got to: its clock (the AudioContext's) would run on while the element is paused. */
  private holdFadeOut() {
    if (!this.fading) return;
    const { from, at, until } = this.fading;
    const now = audioContext().currentTime;
    this.level = from * Math.min(1, Math.max(0, (until - now) / (until - at)));
    this.gain.gain.cancelScheduledValues(now);
    this.gain.gain.setValueAtTime(this.level, now);
    this.fading = null;
  }

  private load(track: PlaybackTrack): Promise<ArrayBuffer | null> {
    let pending = this.bytes.get(track.id);
    if (!pending) {
      pending = previewBytes({ id: track.id, title: track.title, artist: track.artist, preview_url: null, duration_ms: track.duration_ms }).catch(() => null);
      this.bytes.set(track.id, pending);
      while (this.bytes.size > CACHE_SIZE) this.bytes.delete(this.bytes.keys().next().value!);
    }
    return pending;
  }

  prefetch(track: PlaybackTrack) {
    void this.load(track);
  }

  async play(track: PlaybackTrack): Promise<PlaybackStatus> {
    const id = ++this.loadId;
    this.element.pause();
    const bytes = await this.load(track);
    if (id !== this.loadId) return "loading";
    if (!bytes || bytes.byteLength === 0) return "unavailable";
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(new Blob([bytes]));
    this.element.src = this.url;
    this.fading = null;
    this.level = 1;
    const now = audioContext().currentTime;
    this.gain.gain.cancelScheduledValues(now);
    this.gain.gain.setValueAtTime(0, now);
    this.gain.gain.linearRampToValueAtTime(1, now + FADE_S);
    return this.start();
  }

  private async start(): Promise<PlaybackStatus> {
    const running = await resumeAudio();
    try {
      await this.element.play();
      return running ? "playing" : "needs-click";
    } catch {
      return "needs-click";
    }
  }

  pause() {
    this.element.pause();
    this.holdFadeOut();
  }

  async resume(): Promise<PlaybackStatus> {
    if (!this.element.src) return "idle";
    const status = await this.start();
    // Paused in the last seconds: the rest of the fade out starts again now.
    this.fadeOut();
    return status;
  }

  position() {
    const { currentTime, duration } = this.element;
    return { atMs: currentTime * 1000, durationMs: Number.isFinite(duration) ? duration * 1000 : 0 };
  }

  onEnded(listener: () => void) {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  destroy() {
    this.loadId++;
    this.listeners.clear();
    this.element.pause();
    this.element.removeEventListener("ended", this.ended);
    this.element.removeEventListener("timeupdate", this.fadeOut);
    this.source.disconnect();
    this.gain.disconnect();
    this.analyser.disconnect();
    this.element.remove();
    if (this.url) URL.revokeObjectURL(this.url);
  }
}

export type PlaybackChoice = { kind: "spotify"; token: string } | { kind: "preview"; note: string | null };

/**
 * Which engine plays: Spotify only with the flag on and a user token that
 * can stream (Premium + the `streaming` scope — none exists until Phase 7's
 * Spotify sign-in, and never in mock mode); previews otherwise. `note` says
 * why the flag didn't take, for one quiet line.
 */
export function choosePlayback({ flag, token }: { flag: boolean; token: string | null }): PlaybackChoice {
  if (!flag) return { kind: "preview", note: null };
  if (!token) return { kind: "preview", note: "Spotify playback needs a Spotify Premium sign-in, which isn’t connected yet: playing 30-second previews." };
  return { kind: "spotify", token };
}
