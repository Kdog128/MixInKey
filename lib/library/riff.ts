/**
 * WAV and AIFF tags, for `tags.ts`. Both are chunk lists padded to even
 * sizes (WAV little-endian, AIFF big-endian); chunk headers are walked and
 * the audio (`data`, `SSND`) is skipped, never read.
 *
 * - WAV (`RIFF`…`WAVE`): `LIST`/`INFO` → `INAM` title, `IART` artist, `IPRD`
 *   album.
 * - AIFF/AIFC (`FORM`…`AIFF`/`AIFC`): `NAME` title, `AUTH` artist.
 * - Either: an `id3 `/`ID3 ` chunk goes through the ID3 reader and wins; the
 *   text chunks fill in what it lacks. Text chunks are read as UTF-8 when
 *   valid, else Latin-1.
 *
 * Key exports: `readWav`, `readAiff`.
 */
import { ascii, emptyFields, fill, loose, text, u32be, u32le, type Source, type TagFields } from "@/lib/library/bytes";
import { readId3v2 } from "@/lib/library/id3";

/** A text chunk longer than this is cut. */
const MAX_TEXT = 64 * 1024;

const TEXT: Record<string, "title" | "artist" | "album"> = { INAM: "title", IART: "artist", IPRD: "album", NAME: "title", AUTH: "artist" };

interface Chunk {
  id: string;
  start: number;
  size: number;
}

/** Chunk headers from `pos`, with the sub-chunks of a `LIST`/`INFO` in place of the list. */
async function* chunks(src: Source, pos: number, end: number, littleEndian: boolean): AsyncGenerator<Chunk> {
  while (pos + 8 <= end) {
    const h = await src.read(pos, 8);
    if (h.length < 8) return;
    const chunk = { id: ascii(h, 0, 4), start: pos + 8, size: littleEndian ? u32le(h, 4) : u32be(h, 4) };
    if (chunk.id === "LIST" && ascii(await src.read(chunk.start, 4), 0, 4) === "INFO") {
      yield* chunks(src, chunk.start + 4, Math.min(chunk.start + chunk.size, end), littleEndian);
    } else yield chunk;
    pos = chunk.start + chunk.size + (chunk.size % 2);
  }
}

async function readChunks(src: Source, littleEndian: boolean): Promise<TagFields> {
  const fields = emptyFields();
  let id3: TagFields | null = null;
  for await (const chunk of chunks(src, 12, src.size, littleEndian)) {
    const field = TEXT[chunk.id];
    if (chunk.id === "id3 " || chunk.id === "ID3 ") id3 ??= (await readId3v2(src, chunk.start))?.fields ?? null;
    else if (field) fields[field] ??= text(loose(await src.read(chunk.start, Math.min(chunk.size, MAX_TEXT))));
  }
  return id3 ? fill(id3, fields) : fields;
}

/** The tags of a WAV file (`RIFF`…`WAVE` header already checked). */
export const readWav = (src: Source) => readChunks(src, true);

/** The tags of an AIFF/AIFC file (`FORM`…`AIFF`/`AIFC` header already checked). */
export const readAiff = (src: Source) => readChunks(src, false);
