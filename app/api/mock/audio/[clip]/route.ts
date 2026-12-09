/**
 * Mock-mode preview audio for the browser: `GET /api/mock/audio/<clip>[.wav]`
 * streams a synthesized clip from `lib/mock/audio.ts` (same bytes the mock
 * Deezer preview CDN serves), with single-range support so `<audio>` can seek.
 * 404 outside mock mode and for unknown clips.
 */
import { isMockAudioClip, mockClipWav } from "@/lib/mock/audio";
import { isMockMode } from "@/lib/mock/env";

export async function GET(request: Request, context: { params: Promise<{ clip: string }> }) {
  const clip = (await context.params).clip.replace(/\.wav$/, "");
  if (!isMockMode() || !isMockAudioClip(clip)) return new Response("Not found", { status: 404 });

  const wav = mockClipWav(clip);
  const headers = { "content-type": "audio/wav", "accept-ranges": "bytes", "cache-control": "public, max-age=3600" };
  const range = request.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
  if (!range || (!range[1] && !range[2])) {
    return new Response(new Uint8Array(wav), { headers: { ...headers, "content-length": String(wav.length) } });
  }

  const start = range[1] ? Number(range[1]) : Math.max(0, wav.length - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), wav.length - 1) : wav.length - 1;
  if (start > end || start >= wav.length) {
    return new Response(null, { status: 416, headers: { "content-range": `bytes */${wav.length}` } });
  }
  return new Response(wav.slice(start, end + 1), {
    status: 206,
    headers: { ...headers, "content-length": String(end - start + 1), "content-range": `bytes ${start}-${end}/${wav.length}` },
  });
}
