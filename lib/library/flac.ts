/**
 * FLAC tags, for `tags.ts`: walks the metadata blocks after `fLaC` until the
 * last-block flag and reads the VORBIS_COMMENT block (type 4, little-endian
 * lengths, `NAME=value` UTF-8 comments); STREAMINFO, SEEKTABLE and PICTURE
 * blocks are skipped, never read.
 *
 * Fields (names case-insensitive): TITLE, ARTIST (several are joined with
 * ", "), ALBUM, BPM (else TEMPO), INITIALKEY (else KEY).
 *
 * Key export: `readFlac`.
 */
import { ascii, decode, emptyFields, parseBpm, text, u24be, u32le, type Source, type TagFields } from "@/lib/library/bytes";

/** A VORBIS_COMMENT block is read up to this size. */
const MAX_COMMENTS = 1024 * 1024;

/** The tags of the FLAC stream whose `fLaC` marker is at `at`. */
export async function readFlac(src: Source, at = 0): Promise<TagFields> {
  if (ascii(await src.read(at, 4), 0, 4) !== "fLaC") return emptyFields();
  for (let pos = at + 4; pos + 4 <= src.size; ) {
    const h = await src.read(pos, 4);
    const length = u24be(h, 1);
    if ((h[0] & 0x7f) === 4) return vorbisComments(await src.read(pos + 4, Math.min(length, MAX_COMMENTS)));
    if (h[0] & 0x80) break;
    pos += 4 + length;
  }
  return emptyFields();
}

/** A Vorbis comment block: the vendor string, a count, then `NAME=value` comments. */
function vorbisComments(b: Uint8Array): TagFields {
  const values = new Map<string, string[]>();
  let pos = b.length >= 4 ? 4 + u32le(b, 0) : b.length;
  const count = pos + 4 <= b.length ? u32le(b, pos) : 0;
  pos += 4;
  for (let i = 0; i < count && pos + 4 <= b.length; i++) {
    const length = u32le(b, pos);
    if (pos + 4 + length > b.length) break;
    const comment = decode(b.subarray(pos + 4, pos + 4 + length), "utf8");
    pos += 4 + length;
    const eq = comment.indexOf("=");
    const value = text(comment.slice(eq + 1));
    if (eq <= 0 || !value) continue;
    const name = comment.slice(0, eq).toUpperCase();
    // Appended in place: copying the list per comment is quadratic in a block of many repeats.
    const list = values.get(name);
    if (list) list.push(value);
    else values.set(name, [value]);
  }
  const first = (...names: string[]) => names.map((n) => values.get(n)?.[0]).find(Boolean) ?? null;
  return {
    title: first("TITLE"),
    artist: values.get("ARTIST")?.join(", ") ?? null,
    album: first("ALBUM"),
    bpm: parseBpm(first("BPM", "TEMPO")),
    key: first("INITIALKEY", "KEY"),
  };
}
