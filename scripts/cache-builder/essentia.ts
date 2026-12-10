/**
 * Essentia.js BPM/key on Deezer previews, in a pool of worker threads (each
 * one downloads, decodes with ffmpeg and analyses). An independent check on
 * the providers' readings; needs `ffmpeg` on PATH.
 */
import { Worker } from "node:worker_threads";
import { parseMusicalKeyString } from "@/lib/camelot";

export interface EssentiaReading {
  bpm: number;
  camelot: string;
  strength: number;
}

interface Reply {
  id: number;
  bpm?: number;
  key?: string;
  strength?: number;
  error?: string;
}

/**
 * Key profile. On 294 round-1 tracks, agreement with ReccoBeats' key was shaath 41 %,
 * edma 38 %, krumhansl 38 %, bgate (the browser worker's) 36 %, edmm 34 %.
 */
export const ESSENTIA_PROFILE = process.env.CACHE_BUILDER_ESSENTIA_PROFILE?.trim() || "shaath";

export function createEssentiaPool(size: number) {
  const workers = Array.from({ length: size }, () => new Worker(new URL("./essentia-worker.mjs", import.meta.url)));
  const idle = [...workers];
  const waiting: Array<() => void> = [];
  const pending = new Map<number, (reply: Reply) => void>();
  let nextId = 0;
  for (const worker of workers) {
    worker.on("message", (reply: Reply) => {
      pending.get(reply.id)?.(reply);
      pending.delete(reply.id);
    });
  }

  async function analyze(url: string): Promise<EssentiaReading | null> {
    if (idle.length === 0) await new Promise<void>((resolve) => waiting.push(resolve));
    const worker = idle.pop()!;
    const id = nextId++;
    try {
      const reply = await new Promise<Reply>((resolve) => {
        pending.set(id, resolve);
        worker.postMessage({ id, url, profile: ESSENTIA_PROFILE });
      });
      const key = reply.key ? parseMusicalKeyString(reply.key) : null;
      return reply.bpm && key ? { bpm: Math.round(reply.bpm * 10) / 10, camelot: key.label, strength: reply.strength ?? 0 } : null;
    } finally {
      idle.push(worker);
      waiting.shift()?.();
    }
  }

  return { analyze, close: () => Promise.all(workers.map((w) => w.terminate())) };
}
