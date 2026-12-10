/**
 * MP4/M4A tags (iTunes `ilst`), for `tags.ts`. Walks atoms by their 8- or
 * 16-byte headers (32- and 64-bit sizes) and reads only the tag items, so
 * `mdat` (wherever it sits, before or after `moov`), the sample tables and
 * `covr` artwork are skipped, never read.
 *
 * Path: `moov` → `udta` → `meta` (a full box: 4 version/flag bytes, unless
 * it's QuickTime-style and starts with `hdlr`) → `ilst`; `moov` → `meta` is
 * tried too. Items: `©nam` title, `©ART` artist, `©alb` album, `tmpo` (a
 * big-endian integer) and freeform `----` atoms whose `name` is
 * `initialkey`/`KEY` (key) or `BPM` (case-insensitive), used when `tmpo` is
 * missing.
 *
 * Key export: `readMp4`.
 */
import { ascii, bytesSource, decode, emptyFields, fill, parseBpm, text, u32be, type Source, type TagFields } from "@/lib/library/bytes";

/** Tag items longer than this (lyrics, odd writers) are cut. */
const MAX_ITEM = 64 * 1024;

interface Atom {
  type: string;
  /** Where its body starts and ends. */
  start: number;
  end: number;
}

async function* atoms(src: Source, pos: number, end: number): AsyncGenerator<Atom> {
  while (pos + 8 <= end) {
    const h = await src.read(pos, 16);
    if (h.length < 8) return;
    let size = u32be(h, 0);
    let header = 8;
    if (size === 1) {
      if (h.length < 16) return;
      size = u32be(h, 8) * 0x100000000 + u32be(h, 12);
      header = 16;
    } else if (size === 0) size = end - pos; // runs to the end
    if (size < header || pos + size > end) return;
    yield { type: ascii(h, 4, 8), start: pos + header, end: pos + size };
    pos += size;
  }
}

async function child(src: Source, parent: Atom | null, type: string): Promise<Atom | null> {
  if (!parent) return null;
  for await (const atom of atoms(src, parent.start, parent.end)) if (atom.type === type) return atom;
  return null;
}

const ITEMS: Record<string, keyof TagFields> = { "©nam": "title", "©ART": "artist", "©alb": "album", tmpo: "bpm" };
const FREEFORM: Record<string, keyof TagFields> = { initialkey: "key", key: "key", bpm: "bpm" };

/** A `data` atom's value: text (UTF-8, UTF-16BE) or, for type 21/0 with 1–4 bytes, a big-endian integer. */
function dataValue(body: Uint8Array): string | null {
  if (body.length < 8) return null;
  const type = u32be(body, 0) & 0xffffff;
  const value = body.subarray(8);
  if (type === 1) return text(decode(value, "utf8"));
  if (type === 2) return text(decode(value, "utf16be"));
  if ((type === 21 || type === 0) && value.length >= 1 && value.length <= 4) return String(value.reduce((n, b) => n * 256 + b, 0));
  return null;
}

export async function readMp4(src: Source): Promise<TagFields> {
  const file: Atom = { type: "", start: 0, end: src.size };
  const moov = await child(src, file, "moov");
  const meta = (await child(src, await child(src, moov, "udta"), "meta")) ?? (await child(src, moov, "meta"));
  if (!meta) return emptyFields();
  const quickTime = ascii(await src.read(meta.start, 8), 4, 8) === "hdlr";
  const ilst = await child(src, { ...meta, start: quickTime ? meta.start : meta.start + 4 }, "ilst");
  if (!ilst) return emptyFields();

  const fields = emptyFields();
  const freeform = emptyFields();
  for await (const item of atoms(src, ilst.start, ilst.end)) {
    const field = ITEMS[item.type];
    if (!field && item.type !== "----") continue;
    const body = await src.read(item.start, Math.min(item.end - item.start, MAX_ITEM));
    const parts: Record<string, Uint8Array> = {};
    const inner = bytesSource(body);
    for await (const part of atoms(inner, 0, body.length)) parts[part.type] ??= body.subarray(part.start, part.end);
    const value = parts.data ? dataValue(parts.data) : null;
    if (field) set(fields, field, value);
    else if (parts.name) set(freeform, FREEFORM[text(decode(parts.name.subarray(4), "utf8"))?.toLowerCase() ?? ""], value);
  }
  return fill(fields, freeform);
}

function set(fields: TagFields, field: keyof TagFields | undefined, value: string | null) {
  if (!field || fields[field] != null || value == null) return;
  if (field === "bpm") fields.bpm = parseBpm(value);
  else fields[field] = value;
}
