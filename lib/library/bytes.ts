/**
 * Byte-level helpers shared by the tag readers (`id3.ts`, `mp4.ts`, `flac.ts`,
 * `riff.ts`, `tags.ts`): a windowed `Source` over a `Blob` that reads only the
 * ranges asked for, big/little-endian integers, text decoding, and the
 * `TagFields` record every container fills. Pure; browser and Node.
 *
 * Key exports: `Source`, `blobSource`, `bytesSource`, `TagFields`,
 * `emptyFields`, `fill`, `parseBpm`, `ascii`, `u16be`, `u24be`, `u32be`,
 * `u32le`, `text`, `decode`, `loose`.
 */

/** The fields read from a file's tags; null when the file doesn't carry it. */
export interface TagFields {
  title: string | null;
  /** Several artists joined with ", ". */
  artist: string | null;
  album: string | null;
  bpm: number | null;
  /** As written, e.g. "Am", "8A", "F#m". */
  key: string | null;
}

/** Random access to a file's bytes. `read` returns fewer bytes at the end of the file, none past it. */
export interface Source {
  size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

/** Reads are served from a 64 KB window, so walking headers costs one `slice().arrayBuffer()` per region. */
const WINDOW = 64 * 1024;

export function blobSource(blob: Blob): Source {
  let start = 0;
  let cached = new Uint8Array(0);
  return {
    size: blob.size,
    async read(offset, length) {
      const end = Math.min(offset + length, blob.size);
      if (offset < 0 || end <= offset) return new Uint8Array(0);
      if (offset >= start && end <= start + cached.length) return cached.subarray(offset - start, end - start);
      cached = new Uint8Array(await blob.slice(offset, Math.min(blob.size, offset + Math.max(length, WINDOW))).arrayBuffer());
      start = offset;
      return cached.subarray(0, end - offset);
    },
  };
}

export function bytesSource(bytes: Uint8Array): Source {
  return { size: bytes.length, read: async (offset, length) => bytes.subarray(Math.max(0, offset), Math.max(0, offset + length)) };
}

export const emptyFields = (): TagFields => ({ title: null, artist: null, album: null, bpm: null, key: null });

/** `a` with its missing fields taken from `b`. */
export function fill(a: TagFields, b: TagFields | null): TagFields {
  if (!b) return a;
  return { title: a.title ?? b.title, artist: a.artist ?? b.artist, album: a.album ?? b.album, bpm: a.bpm ?? b.bpm, key: a.key ?? b.key };
}

/** "124", "124.00", "124,5" → a tempo; anything else, ≤ 0 or > 300 → null. */
export function parseBpm(value: string | number | null | undefined): number | null {
  const raw = typeof value === "string" ? value.trim().replace(",", ".") : value;
  if (raw == null || (typeof raw === "string" && !/^\d+(?:\.\d+)?$/.test(raw))) return null;
  const bpm = Number(raw);
  return bpm > 0 && bpm <= 300 ? Math.round(bpm * 100) / 100 : null;
}

export const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
export const u24be = (b: Uint8Array, i: number) => (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
export const u32be = (b: Uint8Array, i: number) => b[i] * 0x1000000 + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
export const u32le = (b: Uint8Array, i: number) => b[i + 3] * 0x1000000 + ((b[i + 2] << 16) | (b[i + 1] << 8) | b[i]);

/** Four-character codes and magic numbers, byte for byte ("©nam" keeps its 0xA9). */
export const ascii = (b: Uint8Array, start: number, end: number) => String.fromCharCode(...b.subarray(start, end));

const decoders = {
  latin1: new TextDecoder("latin1"),
  utf8: new TextDecoder("utf-8"),
  utf16le: new TextDecoder("utf-16le"),
  utf16be: new TextDecoder("utf-16be"),
};
const strictUtf8 = new TextDecoder("utf-8", { fatal: true });

export const decode = (bytes: Uint8Array, encoding: keyof typeof decoders) => decoders[encoding].decode(bytes);

/** UTF-8 when the bytes are valid UTF-8, else Latin-1: for formats whose text encoding is unspecified (RIFF INFO, AIFF, ID3v1). */
export function loose(bytes: Uint8Array): string {
  try {
    return strictUtf8.decode(bytes);
  } catch {
    return decoders.latin1.decode(bytes);
  }
}

/** A tag value cleaned up: NULs and surrounding whitespace removed, "" → null. */
export function text(value: string | null | undefined): string | null {
  const clean = value?.replace(/\0/g, "").trim();
  return clean || null;
}
