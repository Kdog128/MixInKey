import { Worker } from "node:worker_threads";
import { describe, expect, it } from "vitest";
import { createEssentiaPool } from "./essentia";

/** Stand-in worker: answers like essentia-worker.mjs, throws on "crash", exits on "exit". */
const fakeWorker = () =>
  new Worker(
    `const { parentPort } = require("node:worker_threads");
     parentPort.on("message", ({ url }) => {
       if (url === "crash") setImmediate(() => { throw new Error("boom"); });
       else if (url === "exit") process.exit(3);
       else parentPort.postMessage({ bpm: 124.04, key: "A minor", strength: 0.9 });
     });`,
    { eval: true }
  );

describe("createEssentiaPool", () => {
  it("fails only the job whose worker crashed or exited, replaces the worker, and keeps going", async () => {
    const pool = createEssentiaPool(1, fakeWorker);
    try {
      expect(await pool.analyze("crash")).toBeNull();
      expect(await pool.analyze("exit")).toBeNull();
      expect(await pool.analyze("ok")).toEqual({ bpm: 124, camelot: "8A", strength: 0.9 });
      const results = await Promise.all(["ok", "crash", "ok", "exit", "ok"].map((url) => pool.analyze(url)));
      expect(results.map((r) => r?.camelot ?? null)).toEqual(["8A", null, "8A", null, "8A"]);
    } finally {
      await pool.close();
    }
  });
});
