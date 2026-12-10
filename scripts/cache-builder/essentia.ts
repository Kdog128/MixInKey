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

const essentiaWorker = () => new Worker(new URL("./essentia-worker.mjs", import.meta.url));

/**
 * `size` workers, one job each at a time. A worker that throws or exits fails
 * only its own job (`analyze` returns null) and is replaced.
 */
export function createEssentiaPool(size: number, spawnWorker: () => Worker = essentiaWorker) {
  let closing = false;
  const live = new Set<Worker>();
  const idle: Worker[] = [];
  const waiting: Array<() => void> = [];
  const jobs = new Map<Worker, (reply: Reply) => void>();

  const release = (worker: Worker) => {
    idle.push(worker);
    waiting.shift()?.();
  };

  function spawn(): Worker {
    const worker = spawnWorker();
    live.add(worker);
    const settle = (reply: Reply) => {
      const job = jobs.get(worker);
      jobs.delete(worker);
      job?.(reply);
    };
    const die = (error: string) => {
      if (!live.delete(worker)) return; // "error" is followed by "exit"
      const i = idle.indexOf(worker);
      if (i >= 0) idle.splice(i, 1);
      settle({ error });
      if (!closing) release(spawn());
    };
    worker.on("message", settle);
    worker.on("error", (err) => die(err.message));
    worker.on("exit", (code) => die(`exited ${code}`));
    return worker;
  }

  for (let i = 0; i < size; i++) release(spawn());

  async function analyze(url: string): Promise<EssentiaReading | null> {
    while (idle.length === 0) await new Promise<void>((resolve) => waiting.push(resolve));
    const worker = idle.pop()!;
    try {
      const reply = await new Promise<Reply>((resolve) => {
        jobs.set(worker, resolve);
        worker.postMessage({ url, profile: ESSENTIA_PROFILE });
      });
      const key = reply.key ? parseMusicalKeyString(reply.key) : null;
      return reply.bpm && key ? { bpm: Math.round(reply.bpm * 10) / 10, camelot: key.label, strength: reply.strength ?? 0 } : null;
    } finally {
      // A worker that died was already replaced.
      if (live.has(worker)) release(worker);
    }
  }

  async function close(): Promise<void> {
    closing = true;
    await Promise.all([...live].map((w) => w.terminate()));
  }

  return { analyze, close };
}
