/**
 * WAV (RIFF PCM) encoding for Studio exports: stereo, 16- or 24-bit, with a
 * LIST/INFO chunk for title, artist and comment, which Rekordbox reads.
 * Import-free so Node tests and scripts can use it through type stripping.
 */

export interface WavInfo {
  title?: string;
  artist?: string;
  comment?: string;
}

const INFO_IDS: Record<keyof WavInfo, string> = { title: "INAM", artist: "IART", comment: "ICMT" };

function infoChunk(info: WavInfo): Uint8Array {
  const encoder = new TextEncoder();
  const entries = (Object.keys(INFO_IDS) as (keyof WavInfo)[])
    .filter((key) => info[key])
    .map((key) => {
      const text = encoder.encode(`${info[key]}\0`);
      const padded = new Uint8Array(text.length + (text.length % 2));
      padded.set(text);
      return { id: INFO_IDS[key], text, padded };
    });
  if (entries.length === 0) return new Uint8Array(0);
  const size = 4 + entries.reduce((n, e) => n + 8 + e.padded.length, 0);
  const out = new Uint8Array(8 + size);
  const view = new DataView(out.buffer);
  const ascii = (offset: number, s: string) => [...s].forEach((c, i) => (out[offset + i] = c.charCodeAt(0)));
  ascii(0, "LIST");
  view.setUint32(4, size, true);
  ascii(8, "INFO");
  let offset = 12;
  for (const e of entries) {
    ascii(offset, e.id);
    view.setUint32(offset + 4, e.text.length, true);
    out.set(e.padded, offset + 8);
    offset += 8 + e.padded.length;
  }
  return out;
}

/** Interleaved PCM WAV bytes for one or more equal-length channels in −1…1. */
export function encodeWav(
  channels: Float32Array[],
  sampleRate: number,
  { bitDepth = 24, info = {} }: { bitDepth?: 16 | 24; info?: WavInfo } = {}
): Uint8Array {
  const frames = channels[0]?.length ?? 0;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = channels.length * bytesPerSample;
  const dataSize = frames * blockAlign;
  const list = infoChunk(info);
  const out = new Uint8Array(44 + list.length + dataSize);
  const view = new DataView(out.buffer);
  const ascii = (offset: number, s: string) => [...s].forEach((c, i) => (out[offset + i] = c.charCodeAt(0)));

  ascii(0, "RIFF");
  view.setUint32(4, out.length - 8, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels.length, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  out.set(list, 36);
  const data = 36 + list.length;
  ascii(data, "data");
  view.setUint32(data + 4, dataSize, true);

  const max = 2 ** (bitDepth - 1) - 1;
  let offset = data + 8;
  for (let i = 0; i < frames; i++) {
    for (const channel of channels) {
      const value = Math.round(Math.max(-1, Math.min(1, channel[i])) * max);
      if (bitDepth === 16) view.setInt16(offset, value, true);
      else {
        out[offset] = value & 0xff;
        out[offset + 1] = (value >> 8) & 0xff;
        out[offset + 2] = (value >> 16) & 0xff;
      }
      offset += bytesPerSample;
    }
  }
  return out;
}
