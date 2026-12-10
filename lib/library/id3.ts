/**
 * ID3 tags: ID3v2.2/2.3/2.4 (MP3s, and the `ID3 ` chunks of AIFF and WAV
 * files) and ID3v1 (the last 128 bytes of an MP3). Used by `tags.ts` and
 * `riff.ts`; reads frame headers and only the text frames it needs, so cover
 * art is skipped, never read.
 *
 * - Frames: TIT2/TT2 title, TPE1/TP1 artist, TALB/TAL album, TBPM/TBP bpm,
 *   TKEY/TKE key; TXXX/TXX with description INITIALKEY or KEY (key) and BPM
 *   (bpm), case-insensitive, used when the standard frame is missing.
 * - Text encodings 0 (ISO-8859-1, read as windows-1252 like browsers do),
 *   1 (UTF-16 with BOM), 2 (UTF-16BE), 3 (UTF-8). Several values (v2.4's NUL
 *   separator): artists are joined with ", ", other fields keep the first.
 * - Syncsafe tag sizes; v2.4 syncsafe frame sizes, falling back to plain
 *   32-bit sizes when those are what lead to the next frame (iTunes); v2.3/2.4
 *   extended headers; unsynchronisation (whole tag in 2.2/2.3, undone as the
 *   frames are walked so cover art before the text frames is scanned past,
 *   never buffered; per frame in 2.4); compressed or encrypted frames are
 *   skipped.
 *
 * Key exports: `readId3v2` (fields + where the tag ends), `readId3v1`.
 */
import { ascii, decode, emptyFields, fill, loose, parseBpm, text, u24be, u32be, type Source, type TagFields } from "@/lib/library/bytes";

/** Raw bytes undone at a time in a whole-tag-unsynchronised tag. */
const UNSYNC_CHUNK = 64 * 1024;
/** Text frames longer than this are cut. */
const MAX_FRAME = 64 * 1024;

const FRAMES: Record<string, keyof TagFields | "user"> = {
  TIT2: "title", TT2: "title",
  TPE1: "artist", TP1: "artist",
  TALB: "album", TAL: "album",
  TBPM: "bpm", TBP: "bpm",
  TKEY: "key", TKE: "key",
  TXXX: "user", TXX: "user",
};
const USER_FRAMES: Record<string, keyof TagFields> = { initialkey: "key", key: "key", bpm: "bpm" };

const syncsafe = (b: Uint8Array, i: number) => ((b[i] & 0x7f) << 21) | ((b[i + 1] & 0x7f) << 14) | ((b[i + 2] & 0x7f) << 7) | (b[i + 3] & 0x7f);

/** Undoes unsynchronisation: every 0xFF 0x00 becomes 0xFF. */
function resync(b: Uint8Array): Uint8Array {
  const out = new Uint8Array(b.length);
  let n = 0;
  for (let i = 0; i < b.length; i++) {
    out[n++] = b[i];
    if (b[i] === 0xff && b[i + 1] === 0) i++;
  }
  return out.subarray(0, n);
}

/**
 * A whole-tag-unsynchronised tag body (raw bytes `start`–`end` of `src`),
 * undone as it's read. Reads only go forward, as the frames are walked in
 * order, so only what's being read is kept: a large frame such as cover art
 * is undone and dropped chunk by chunk, and the frames after it are still
 * read. `size` is the raw size, an upper bound on the undone one.
 */
function resyncSource(src: Source, start: number, end: number): Source {
  let raw = start;
  /** The last byte undone was 0xFF, so a 0x00 next is unsynchronisation padding. */
  let afterFF = false;
  /** Undone bytes, starting at undone offset `at`. */
  let kept = new Uint8Array(0);
  let at = 0;

  async function undoMore(): Promise<boolean> {
    if (raw >= end) return false;
    const chunk = await src.read(raw, Math.min(UNSYNC_CHUNK, end - raw));
    if (chunk.length === 0) return false;
    raw += chunk.length;
    const out = new Uint8Array(kept.length + chunk.length);
    out.set(kept);
    let n = kept.length;
    for (const b of chunk) {
      if (afterFF && b === 0) {
        afterFF = false;
        continue;
      }
      out[n++] = b;
      afterFF = b === 0xff;
    }
    kept = out.subarray(0, n);
    return true;
  }

  return {
    size: end - start,
    async read(offset, length) {
      const from = Math.max(offset, at);
      for (;;) {
        const drop = Math.min(from - at, kept.length);
        kept = kept.subarray(drop);
        at += drop;
        if (at + kept.length >= from + length || !(await undoMore())) break;
      }
      return kept.subarray(from - at, from - at + length);
    },
  };
}

/** Splits on NUL code units of `width` bytes (UTF-16's at even offsets). */
function split(b: Uint8Array, width: 1 | 2): Uint8Array[] {
  const parts: Uint8Array[] = [];
  let start = 0;
  for (let i = 0; i + width <= b.length; i += width) {
    if (b[i] === 0 && b[i + width - 1] === 0) {
      parts.push(b.subarray(start, i));
      start = i + width;
    }
  }
  parts.push(b.subarray(start, b.length - ((b.length - start) % width)));
  return parts;
}

/** A text frame's values (the bytes after its encoding byte). */
function strings(encoding: number, b: Uint8Array): string[] {
  if (encoding !== 1 && encoding !== 2) return split(b, 1).map((p) => decode(p, encoding === 3 ? "utf8" : "latin1"));
  // Each UTF-16 value may carry its own BOM; without one, the previous value's byte order holds.
  let littleEndian = false;
  return split(b, 2).map((p) => {
    const bom = encoding === 1 && p.length >= 2 ? (p[0] << 8) | p[1] : 0;
    if (bom === 0xfffe || bom === 0xfeff) {
      littleEndian = bom === 0xfffe;
      p = p.subarray(2);
    }
    return decode(p, littleEndian ? "utf16le" : "utf16be");
  });
}

const isFrameId = (b: Uint8Array, i: number, n: number) => b.length >= i + n && /^[A-Z0-9]+$/.test(ascii(b, i, i + n));

/** What starts at `pos` in a v2.4 tag: a frame, the padding (a zero byte), the tag's end, or nothing that fits (null). */
async function startAt(src: Source, pos: number, stop: number): Promise<"frame" | "padding" | "end" | null> {
  if (pos >= stop) return pos === stop ? "end" : null;
  const b = await src.read(pos, 4);
  return b[0] === 0 ? "padding" : isFrameId(b, 0, 4) ? "frame" : null;
}

/** The ID3v2 tag starting at `at`, or null when there is none. `end` is the offset just past it (footer included). */
export async function readId3v2(src: Source, at = 0): Promise<{ fields: TagFields; end: number } | null> {
  const header = await src.read(at, 10);
  if (header.length < 10 || ascii(header, 0, 3) !== "ID3") return null;
  const version = header[3];
  const flags = header[5];
  if (version < 2 || version > 4) return null;
  const size = syncsafe(header, 6);
  const end = at + 10 + size + (version === 4 && flags & 0x10 ? 10 : 0);
  // ID3v2.2's compression flag: no compression scheme was ever defined, so the tag can't be read.
  if (version === 2 && flags & 0x40) return { fields: emptyFields(), end };

  let source = src;
  let pos = at + 10;
  let stop = Math.min(pos + size, src.size);
  const tagUnsync = (flags & 0x80) !== 0;
  if (tagUnsync && version < 4) {
    source = resyncSource(src, pos, stop);
    stop -= pos;
    pos = 0;
  }
  if (version > 2 && flags & 0x40) {
    const ext = await source.read(pos, 4);
    pos += version === 3 ? 4 + u32be(ext, 0) : syncsafe(ext, 0);
  }

  const idLength = version === 2 ? 3 : 4;
  const headerLength = version === 2 ? 6 : 10;
  const fields = emptyFields();
  const user = emptyFields();
  while (pos + headerLength <= stop) {
    const h = await source.read(pos, headerLength);
    if (h.length < headerLength || !isFrameId(h, 0, idLength)) break;
    const id = ascii(h, 0, idLength);
    const bodyStart = pos + headerLength;
    let frameSize = version === 2 ? u24be(h, 3) : version === 3 ? u32be(h, 4) : syncsafe(h, 4);
    if (version === 4) {
      const plain = u32be(h, 4);
      if (h.subarray(4, 8).some((b) => b & 0x80)) frameSize = plain; // can't be syncsafe
      else if (plain !== frameSize) {
        // iTunes wrote plain sizes. Take the plain one when the syncsafe one leads nowhere and the plain one leads somewhere,
        // or when the syncsafe one only lands on a zero (often just the frame's own text padding) and the plain one on the next frame.
        const viaSyncsafe = await startAt(source, bodyStart + frameSize, stop);
        if (viaSyncsafe !== "frame" && viaSyncsafe !== "end") {
          const viaPlain = await startAt(source, bodyStart + plain, stop);
          if (viaSyncsafe === null ? viaPlain !== null : viaPlain === "frame" || viaPlain === "end") frameSize = plain;
        }
      }
    }
    if (bodyStart + frameSize > stop) break;
    pos = bodyStart + frameSize;

    const target = FRAMES[id];
    if (!target) continue;
    let body = await source.read(bodyStart, Math.min(frameSize, MAX_FRAME));
    if (version === 3) {
      if (h[9] & 0xc0) continue; // compressed or encrypted
      if (h[9] & 0x20) body = body.subarray(1); // group id
    } else if (version === 4) {
      if (h[9] & 0x0c) continue; // compressed or encrypted
      if (h[9] & 0x40) body = body.subarray(1); // group id
      if (h[9] & 0x01) body = body.subarray(4); // data length indicator
      if (h[9] & 0x02 || tagUnsync) body = resync(body);
    }
    if (body.length < 2) continue;
    const values = strings(body[0], body.subarray(1));
    if (target === "user") {
      const field = USER_FRAMES[values[0].trim().toLowerCase()];
      if (field) setField(user, field, values.slice(1));
    } else setField(fields, target, values);
  }
  return { fields: fill(fields, user), end };
}

/** Keeps the first frame of each kind; artists from one frame are joined with ", ". */
function setField(fields: TagFields, field: keyof TagFields, values: string[]) {
  if (fields[field] != null) return;
  const clean = values.map(text).filter((v): v is string => v != null);
  if (field === "bpm") fields.bpm = parseBpm(clean[0]);
  else fields[field] = field === "artist" ? clean.join(", ") || null : (clean[0] ?? null);
}

/** ID3v1 (`TAG` in the last 128 bytes): title, artist and album, or null when there is none. */
export async function readId3v1(src: Source): Promise<TagFields | null> {
  if (src.size < 128) return null;
  const b = await src.read(src.size - 128, 128);
  if (ascii(b, 0, 3) !== "TAG") return null;
  const field = (start: number) => {
    const raw = b.subarray(start, start + 30);
    const nul = raw.indexOf(0);
    return text(loose(nul < 0 ? raw : raw.subarray(0, nul)));
  };
  return { ...emptyFields(), title: field(3), artist: field(33), album: field(63) };
}
