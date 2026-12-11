/**
 * The stem model's bytes for the separation worker: from Cache Storage when
 * they're there, otherwise downloaded (reporting progress), checked against
 * their SHA-256 and cached. The cache is best-effort: when Cache Storage is
 * unavailable or full, the verified download is still used, so separation
 * works and only the next visit downloads again.
 *
 * Used by `separator.worker.ts`. Key export: `modelBytes`.
 */

const MODEL_CACHE = "mixinkey-stem-models";

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function modelBytes(
  url: string,
  expected: string,
  onProgress: (done: number, total: number) => void = () => undefined
): Promise<ArrayBuffer> {
  const cache = await caches.open(MODEL_CACHE).catch(() => null);
  const cached = await cache?.match(url).catch(() => undefined);
  if (cached) return cached.arrayBuffer();

  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Model download failed (${response.status})`);
  const total = Number(response.headers.get("Content-Length")) || 0;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let done = 0;
  for (;;) {
    const { done: finished, value } = await reader.read();
    if (finished) break;
    chunks.push(value);
    done += value.length;
    onProgress(done, total);
  }
  const bytes = new Uint8Array(done);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  if ((await sha256(bytes.buffer)) !== expected) throw new Error("The stem model didn't match its checksum, so it wasn't used.");
  await cache?.put(url, new Response(bytes.buffer, { headers: { "Content-Type": "application/octet-stream" } })).catch(() => undefined);
  return bytes.buffer;
}
