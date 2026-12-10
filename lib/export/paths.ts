/**
 * Where a set's tracks sit on the DJ's disk, as Rekordbox and M3U8 need it:
 * the file name from the DJ's pattern, the absolute path under the library
 * folder, Rekordbox's `Location` URI and `Kind`. Pure; client and server.
 *
 * File names from the pattern (Krate's tokens):
 * - `{artist}`, `{title}`; `{mix}` is the mix credit, empty when the title
 *   already carries it (`mixCredit`); `{bpm}` the rounded BPM; `{key}` the
 *   Camelot label. Unknown values are empty, and the empty brackets ("()",
 *   "[]"), doubled or dangling " - " and extra spaces they leave are
 *   removed: the default `{artist} - {title} ({mix}).mp3` gives
 *   "Artist - Title.mp3" for a track without a mix.
 * - Safe on macOS, Windows and FAT32/exFAT USB sticks: `/ \ : |` become "-",
 *   `* ? " < >` are dropped, control characters become spaces, leading and
 *   trailing dots and spaces are trimmed. Unicode stays, normalised to NFC.
 * - ".mp3" is added when the pattern doesn't end in an audio extension.
 *
 * A track the library match found keeps its real relative path instead
 * (`libraryPath`, as found: not sanitised or normalised). The library folder
 * may be POSIX ("/Users/dj/Music") or Windows ("C:\Users\dj\Music", "C:/…"),
 * with or without a trailing separator; the path uses its separator.
 *
 * Used by the Rekordbox, M3U8 and CSV exports. Key exports: `fileNameFor`,
 * `filePathFor`, `locationUri`, `kindFor`.
 */
import { camelotKeyOf, mixCredit, type ExportSettings, type ExportTrack } from "@/lib/export/model";
import type { Track } from "@/lib/track";

/** The extensions the library scan reads (`AUDIO_EXTENSIONS` in `lib/library/scan.ts`; a test keeps them in step). */
const AUDIO_EXTENSION = /\.(mp3|wav|aiff?|aifc|m4a|mp4|aac|alac|flac|ogg|opus)$/i;
const TOKEN = /\{(artist|title|mix|bpm|key)\}/g;

export function fileNameFor(track: Track, pattern: string): string {
  const trimmed = pattern.trim();
  const extension = AUDIO_EXTENSION.exec(trimmed)?.[0] ?? "";
  const values: Record<string, string> = {
    artist: track.artist,
    title: track.title,
    mix: mixCredit(track),
    bpm: track.bpm ? String(Math.round(track.bpm)) : "",
    key: camelotKeyOf(track)?.label ?? "",
  };
  const name = trimmed
    .slice(0, trimmed.length - extension.length)
    .replace(TOKEN, (_, token: string) => values[token])
    .normalize("NFC")
    .replace(/[/\\:|]/g, "-")
    .replace(/[*?"<>]/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\(\s*\)|\[\s*\]/g, "")
    .replace(/\s+/g, " ")
    .replace(/ ([-–—])(?: [-–—])+ /g, " $1 ")
    .replace(/^[\s.\-–—]+|[\s.\-–—]+$/g, "");
  return `${name || "Untitled"}${extension || ".mp3"}`;
}

/** The absolute path, with the library folder's separator: "/Users/dj/Music/Amani Sol - Umoya (Extended Mix).mp3". */
export function filePathFor(track: ExportTrack, { libraryPath, filenamePattern }: Pick<ExportSettings, "libraryPath" | "filenamePattern">): string {
  const windows = /^[A-Za-z]:/.test(libraryPath.trim());
  const separator = windows ? "\\" : "/";
  const base = libraryPath.trim().replace(windows ? /[\\/]+/g : /\/+/g, separator).replace(/[\\/]+$/, "");
  const relative = track.libraryPath ?? fileNameFor(track, filenamePattern);
  return [base, ...relative.split("/").filter((part) => part && part !== ".")].join(separator);
}

/** A path as Rekordbox's `Location`: "file://localhost/Users/dj/Amani%20Sol.mp3", "file://localhost/C:/Music/…". */
export function locationUri(path: string): string {
  const windows = /^[A-Za-z]:/.test(path);
  const segments = (windows ? path.replace(/\\/g, "/") : path).split("/");
  const encoded = segments.map((segment, i) => (i === 0 && windows ? segment : encodeURIComponent(segment))).join("/");
  return `file://localhost${encoded.startsWith("/") ? "" : "/"}${encoded}`;
}

/** Rekordbox's `Kind` for a file: "MP3 File", "WAV File", "AIFF File", "M4A File", "FLAC File"; "" without an extension. */
export function kindFor(path: string): string {
  const extension = /\.([A-Za-z0-9]+)$/.exec(path)?.[1].toUpperCase();
  return extension ? `${extension === "AIF" ? "AIFF" : extension} File` : "";
}
