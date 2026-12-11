/**
 * Waveform overviews of 30-second previews, made in the browser: fetch the
 * preview, decode it with Web Audio (an OfflineAudioContext, so nothing
 * plays and no user gesture is needed), reduce it to `WAVEFORM_BINS` peaks
 * (0–255, the loudest bin at 255) and cache them in memory and IndexedDB
 * (`mixinkey-waveforms`, about 100 bytes a track; no audio is stored).
 *
 * Previews come from `preview_url` (Spotify, or mock mode's synthesized
 * clips) or, for Deezer-backed tracks, from `POST /api/deezer/preview`,
 * the same route the preview player and Essentia use. At most two loads run
 * at once, a track loads once however many rows ask, and a track with no
 * preview is remembered for the session.
 *
 * Used by `components/waveform-peek.tsx` (pool rows, set rows, track cards);
 * the visualizer's preview source (`lib/visualizer/audio.ts`) fetches its
 * audio through `previewBytes`. Key exports: `computePeaks` (pure),
 * `loadWaveform`, `cachedWaveform`, `previewBytes`, `WaveformSource`,
 * `WAVEFORM_BINS`.
 */
import { keyValueStore } from "@/lib/idb-store";

export const WAVEFORM_BINS = 96;
const DECODE_RATE = 22050;
const MAX_LOADS = 2;

export interface WaveformSource {
  /** The track's id (Spotify id); the cache key. */
  id: string;
  title: string;
  artist: string;
  preview_url: string | null;
  isrc?: string | null;
  duration_ms?: number | null;
}

/** Max |sample| per bin across channels, scaled so the loudest bin is 255. */
export function computePeaks(channels: readonly Float32Array[], bins = WAVEFORM_BINS): Uint8Array {
  const length = channels[0]?.length ?? 0;
  const peaks = new Float32Array(bins);
  if (length === 0) return new Uint8Array(bins);
  for (let b = 0; b < bins; b++) {
    const from = Math.floor((b * length) / bins);
    const to = Math.max(from + 1, Math.floor(((b + 1) * length) / bins));
    let peak = 0;
    for (const channel of channels) {
      for (let i = from; i < to && i < length; i++) {
        const v = Math.abs(channel[i]);
        if (v > peak) peak = v;
      }
    }
    peaks[b] = peak;
  }
  const max = Math.max(...peaks);
  return Uint8Array.from(peaks, (p) => (max > 0 ? Math.round((p / max) * 255) : 0));
}

const memory = new Map<string, Uint8Array | null>();
const inFlight = new Map<string, Promise<Uint8Array | null>>();
const store = keyValueStore<Uint8Array>("mixinkey-waveforms");
let active = 0;
const waiting: (() => void)[] = [];

async function limited<T>(task: () => Promise<T>): Promise<T> {
  if (active >= MAX_LOADS) await new Promise<void>((resolve) => waiting.push(resolve));
  active++;
  try {
    return await task();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

/** The preview's bytes: its URL when it has one (falling back if the CDN refuses a cross-origin read), else the Deezer route. */
export async function previewBytes(source: WaveformSource): Promise<ArrayBuffer | null> {
  if (source.preview_url) {
    const res = await fetch(source.preview_url).catch(() => null);
    if (res?.ok) return res.arrayBuffer();
  }
  const res = await fetch("/api/deezer/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: source.title,
      artist: source.artist,
      isrc: source.isrc ?? null,
      spotify_id: source.id,
      duration_ms: source.duration_ms ?? undefined,
    }),
  }).catch(() => null);
  return res?.ok ? res.arrayBuffer() : null;
}

async function decodePeaks(bytes: ArrayBuffer): Promise<Uint8Array> {
  const audio = await new OfflineAudioContext(1, 1, DECODE_RATE).decodeAudioData(bytes);
  return computePeaks(Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i)));
}

/** Peaks already in memory: an array, null when the track has no preview, undefined when not loaded yet. */
export const cachedWaveform = (id: string) => memory.get(id);

/** The track's peaks (memory → IndexedDB → fetch and decode), or null when it has no usable preview. */
export function loadWaveform(source: WaveformSource): Promise<Uint8Array | null> {
  const known = memory.get(source.id);
  if (known !== undefined) return Promise.resolve(known);
  let pending = inFlight.get(source.id);
  if (!pending) {
    pending = (async () => {
      const stored = await store.get(source.id);
      if (stored) return stored;
      const peaks = await limited(async () => {
        const bytes = await previewBytes(source);
        return bytes && bytes.byteLength > 0 ? decodePeaks(bytes).catch(() => null) : null;
      });
      if (peaks) void store.set(source.id, peaks);
      return peaks;
    })().then(
      (peaks) => {
        memory.set(source.id, peaks);
        inFlight.delete(source.id);
        return peaks;
      },
      // A failed read (a dropped connection mid-body) isn't remembered: the peek settles empty and the next ask retries.
      () => {
        inFlight.delete(source.id);
        return null;
      }
    );
    inFlight.set(source.id, pending);
  }
  return pending;
}
