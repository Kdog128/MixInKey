/**
 * Title, artist, album, BPM and key from an audio file's tags, read in the
 * browser from a `File`/`Blob` without uploading it. Only the byte ranges
 * the tags need are read (`blob.slice(a, b).arrayBuffer()`, a 64 KB window
 * at a time): headers are walked and audio and artwork skipped, so a scan of
 * thousands of files reads a few KB from each. Pure; browser and Node.
 *
 * The container is recognised from its first bytes, not the file extension:
 *
 * | Format | Magic | Tags read (see each reader) |
 * | --- | --- | --- |
 * | `mp3` | `ID3` or an MPEG frame sync | ID3v2.2/2.3/2.4 (`id3.ts`), ID3v1 for a missing title/artist |
 * | `mp4` | `ftyp` at byte 4 | iTunes `ilst` (`mp4.ts`) |
 * | `flac` | `fLaC` (also after an ID3v2 tag) | VORBIS_COMMENT (`flac.ts`), a leading ID3v2 tag fills in |
 * | `wav` | `RIFF`…`WAVE` | `id3 ` chunk, then `LIST`/`INFO` (`riff.ts`) |
 * | `aiff` | `FORM`…`AIFF`/`AIFC` | `ID3 ` chunk, then `NAME`/`AUTH` (`riff.ts`) |
 *
 * Unknown, garbage or truncated data gives an empty result (`format: null`
 * when the container isn't recognised); the only rejection is the blob
 * itself failing to read (e.g. the file was moved), at any point. `key` is kept as written
 * ("Am", "8A", "A minor"); parse it with `parseMusicalKeyString`.
 *
 * Used by `scan.ts`. Key exports: `readTags`, `AudioTags`, `AudioFormat`.
 */
import { ascii, blobSource, emptyFields, fill, type Source, type TagFields } from "@/lib/library/bytes";
import { readFlac } from "@/lib/library/flac";
import { readId3v1, readId3v2 } from "@/lib/library/id3";
import { readMp4 } from "@/lib/library/mp4";
import { readAiff, readWav } from "@/lib/library/riff";

export type AudioFormat = "mp3" | "mp4" | "flac" | "wav" | "aiff";

export interface AudioTags extends TagFields {
  /** The recognised container; `mp3` also covers ADTS AAC with ID3 tags. Null when unknown. */
  format: AudioFormat | null;
}

const isMpegSync = (b: Uint8Array) => b[0] === 0xff && (b[1] & 0xe0) === 0xe0;

export async function readTags(blob: Blob): Promise<AudioTags> {
  const file = blobSource(blob);
  // A read that fails (the file moved, a disk error) is passed on, so the scan counts the file as failed and retries it
  // next time; only data that doesn't parse gives an empty result, which the scan keeps.
  const failed: { error?: unknown } = {};
  const src: Source = {
    size: file.size,
    read: (offset, length) =>
      file.read(offset, length).catch((error: unknown) => {
        failed.error ??= error;
        throw error;
      }),
  };
  const head = await src.read(0, 12);
  try {
    return await parse(src, head);
  } catch {
    if ("error" in failed) throw failed.error;
    return { format: null, ...emptyFields() };
  }
}

async function parse(src: Source, head: Uint8Array): Promise<AudioTags> {
  const magic = ascii(head, 0, 4);
  const kind = ascii(head, 8, 12);
  if (magic === "fLaC") return { format: "flac", ...(await readFlac(src)) };
  if (ascii(head, 4, 8) === "ftyp") return { format: "mp4", ...(await readMp4(src)) };
  if (magic === "RIFF" && kind === "WAVE") return { format: "wav", ...(await readWav(src)) };
  if (magic === "FORM" && (kind === "AIFF" || kind === "AIFC")) return { format: "aiff", ...(await readAiff(src)) };
  const id3 = await readId3v2(src);
  if (id3 && ascii(await src.read(id3.end, 4), 0, 4) === "fLaC") return { format: "flac", ...fill(await readFlac(src, id3.end), id3.fields) };
  if (!id3 && !isMpegSync(head)) return { format: null, ...emptyFields() };
  const fields = id3?.fields ?? emptyFields();
  return { format: "mp3", ...(fields.title && fields.artist ? fields : fill(fields, await readId3v1(src))) };
}
