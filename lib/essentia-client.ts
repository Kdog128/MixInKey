"use client";

/**
 * Essentia.js (WASM) BPM/key analysis in a Web Worker (`public/essentia/worker.js`).
 *
 * - `analyzeTrackWithEssentia`: the pipeline's fallback — fetch a track's
 *   30-second preview, analyse it, cache the result (`/api/tracks/essentia`).
 * - `detectBpmAndKey`: in-memory samples (the Studio's files).
 * - `analyzeFile`: an audio file the DJ dropped in (Prep), decoded and
 *   analysed in the browser with progress; nothing is uploaded.
 *
 * The worker posts `{ type: "progress", stage }` messages before its result.
 * Key exports: `analyzeTrackWithEssentia`, `detectBpmAndKey`, `analyzeFile`,
 * `FileAnalysis`, `FileAnalysisProgress`, `ANALYSIS_WINDOW_S`.
 */
import { parseMusicalKeyString } from "@/lib/camelot";

export interface EssentiaTrackInput {
  id: string;
  name: string;
  artist: string;
  image?: string | null;
  isrc?: string | null;
  duration_ms?: number;
}

type WorkerResponse =
  | {
      requestId?: number;
      ok: true;
      bpm: number;
      key: string;
      scale: string;
      strength: number;
      fingerprint?: string;
    }
  | { requestId?: number; ok: false; error: string };

type WorkerStage = "loading" | "tempo" | "key";
type WorkerMessage = WorkerResponse | { requestId?: number; type: "progress"; stage: WorkerStage };

let workerPromise: Promise<Worker> | null = null;
let nextRequestId = 0;

function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = Promise.resolve(new Worker("/essentia/worker.js?v=3"));
  }
  return workerPromise;
}

async function decodeMono(arrayBuffer: ArrayBuffer): Promise<{ samples: Float32Array; sampleRate: number }> {
  const ctx = new AudioContext();
  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const channel = audioBuffer.getChannelData(0);
    return { samples: new Float32Array(channel), sampleRate: audioBuffer.sampleRate };
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

function analyzeInWorker(samples: Float32Array, sampleRate: number, onStage?: (stage: WorkerStage) => void): Promise<WorkerResponse> {
  const requestId = ++nextRequestId;
  return getWorker().then(
    (worker) =>
      new Promise<WorkerResponse>((resolve, reject) => {
        const handleMessage = (event: MessageEvent<WorkerMessage>) => {
          if (event.data?.requestId !== requestId) return;
          if ("type" in event.data) {
            onStage?.(event.data.stage);
            return;
          }
          worker.removeEventListener("message", handleMessage);
          worker.removeEventListener("error", handleError);
          resolve(event.data as WorkerResponse);
        };
        const handleError = (event: ErrorEvent) => {
          worker.removeEventListener("message", handleMessage);
          worker.removeEventListener("error", handleError);
          reject(event.error ?? new Error(event.message || "Essentia worker failed"));
        };
        worker.addEventListener("message", handleMessage);
        worker.addEventListener("error", handleError);
        worker.postMessage({ type: "analyze", requestId, samples, sampleRate }, [samples.buffer]);
      })
  );
}

async function markEssentiaFailed(track: EssentiaTrackInput): Promise<void> {
  await fetch("/api/tracks/essentia", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      spotify_id: track.id,
      artist: track.artist,
      title: track.name,
      artwork_url: track.image ?? null,
      failed: true,
    }),
  });
}

/**
 * BPM and key of in-memory audio (mono samples), via the same worker.
 * Used by the Studio for files the user picks; nothing is cached server-side.
 */
export async function detectBpmAndKey(
  samples: Float32Array,
  sampleRate: number
): Promise<{ bpm: number; key: string } | null> {
  const result = await analyzeInWorker(samples, sampleRate);
  return result.ok ? { bpm: result.bpm, key: `${result.key} ${result.scale}` } : null;
}

/** Returns true when BPM/key were detected and cached. */
export async function analyzeTrackWithEssentia(track: EssentiaTrackInput): Promise<boolean> {
  if (!track.id) return false;

  try {
    const previewRes = await fetch("/api/deezer/preview", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: track.name,
        artist: track.artist,
        isrc: track.isrc ?? null,
        spotify_id: track.id,
        duration_ms: track.duration_ms,
      }),
    });

    if (!previewRes.ok) {
      console.warn("[essentia] Preview request failed:", {
        spotifyId: track.id,
        status: previewRes.status,
      });
      await markEssentiaFailed(track);
      return false;
    }

    const previewUrl = previewRes.headers.get("x-deezer-preview-url");
    const deezerTitle = decodeURIComponent(previewRes.headers.get("x-deezer-title") ?? "");
    const deezerArtist = decodeURIComponent(previewRes.headers.get("x-deezer-artist") ?? "");
    const audio = await previewRes.arrayBuffer();
    console.log("[essentia] Preview fetched:", {
      spotifyId: track.id,
      title: track.name,
      artist: track.artist,
      previewUrl,
      deezerTitle,
      deezerArtist,
      byteLength: audio.byteLength,
    });

    if (audio.byteLength === 0) {
      await markEssentiaFailed(track);
      return false;
    }

    const decoded = await decodeMono(audio);
    console.log("[essentia] Decoded audio:", {
      spotifyId: track.id,
      sampleRate: decoded.sampleRate,
      samples: decoded.samples.length,
    });
    const result = await analyzeInWorker(decoded.samples, decoded.sampleRate);
    console.log("[essentia] Raw output:", {
      spotifyId: track.id,
      result,
    });
    if (!result.ok) {
      await markEssentiaFailed(track);
      return false;
    }

    const musicalKey = `${result.key} ${result.scale}`;
    const saveRes = await fetch("/api/tracks/essentia", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        spotify_id: track.id,
        artist: track.artist,
        title: track.name,
        artwork_url: track.image ?? null,
        bpm: result.bpm,
        musical_key: musicalKey,
      }),
    });

    if (!saveRes.ok) {
      await markEssentiaFailed(track);
      return false;
    }

    const saved = (await saveRes.json()) as { cached?: string };
    return saved.cached === "essentia";
  } catch (err) {
    console.warn("[essentia] Fallback failed:", err);
    try {
      await markEssentiaFailed(track);
    } catch {
      // ignore
    }
    return false;
  }
}

/** At most this much of a dropped file is analysed, from its middle (a full track takes a while, and the middle is where the groove is). */
export const ANALYSIS_WINDOW_S = 120;

export type FileAnalysisStage = "reading" | "decoding" | WorkerStage | "done";

export interface FileAnalysisProgress {
  stage: FileAnalysisStage;
  /** 0–1 across all stages. */
  fraction: number;
}

export interface FileAnalysis {
  bpm: number;
  /** e.g. "A minor". */
  key: string;
  camelot: string;
  /** Essentia's key strength, 0–1. */
  strength: number;
  /** Seconds of audio analysed. */
  seconds: number;
}

const STAGE_START: Record<FileAnalysisStage, number> = { reading: 0, decoding: 0.25, loading: 0.4, tempo: 0.5, key: 0.85, done: 1 };

async function readWithProgress(file: Blob, onFraction: (fraction: number) => void, signal?: AbortSignal): Promise<ArrayBuffer> {
  const reader = file.stream().getReader();
  const out = new Uint8Array(file.size);
  let loaded = 0;
  for (;;) {
    signal?.throwIfAborted();
    const { done, value } = await reader.read();
    if (done) break;
    out.set(value, loaded);
    loaded += value.length;
    onFraction(file.size ? loaded / file.size : 1);
  }
  return out.buffer;
}

/** Mono mixdown of the middle `ANALYSIS_WINDOW_S` seconds. */
function middleWindow(audio: AudioBuffer): Float32Array {
  const length = Math.min(audio.length, Math.round(ANALYSIS_WINDOW_S * audio.sampleRate));
  const start = Math.floor((audio.length - length) / 2);
  const mono = new Float32Array(length);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const channel = audio.getChannelData(c).subarray(start, start + length);
    for (let i = 0; i < length; i++) mono[i] += channel[i] / audio.numberOfChannels;
  }
  return mono;
}

/**
 * BPM and key of an audio file the DJ picked, entirely in the browser:
 * read (with byte progress), decode with Web Audio, then Essentia in the
 * worker. Throws with a message for the DJ when the file can't be decoded
 * or Essentia finds no usable tempo or key.
 */
export async function analyzeFile(file: Blob, onProgress: (progress: FileAnalysisProgress) => void, signal?: AbortSignal): Promise<FileAnalysis> {
  const report = (stage: FileAnalysisStage, within = 0) => {
    const stages = Object.keys(STAGE_START) as FileAnalysisStage[];
    const next = STAGE_START[stages[stages.indexOf(stage) + 1] ?? "done"];
    onProgress({ stage, fraction: STAGE_START[stage] + (next - STAGE_START[stage]) * within });
  };
  report("reading");
  const bytes = await readWithProgress(file, (f) => report("reading", f), signal);
  report("decoding");
  let audio: AudioBuffer;
  try {
    audio = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(bytes);
  } catch {
    throw new Error("Your browser couldn't decode this file. Try an MP3, WAV, AIFF, M4A or FLAC.");
  }
  signal?.throwIfAborted();
  const samples = middleWindow(audio);
  const seconds = samples.length / audio.sampleRate;
  const result = await analyzeInWorker(samples, audio.sampleRate, (stage) => report(stage));
  signal?.throwIfAborted();
  const parsed = result.ok ? parseMusicalKeyString(`${result.key} ${result.scale}`) : null;
  if (!result.ok || !parsed) throw new Error("Essentia couldn't find a steady tempo and key in this file.");
  report("done");
  return { bpm: Math.round(result.bpm * 10) / 10, key: `${result.key} ${result.scale}`, camelot: parsed.label, strength: result.strength, seconds };
}

