/**
 * Indexes the music folder a DJ picks in the browser: walks it, reads each
 * audio file's tags (`tags.ts`) with the filename as fallback
 * (`filename.ts`), and returns one `LibraryFile` per track. Only tags are
 * kept, never audio; files never leave the browser. Browser APIs, but
 * structurally typed so tests drive it with fakes.
 *
 * - `scanDirectory(handle)`: a File System Access directory handle
 *   (`showDirectoryPicker()`), walked recursively with `values()`.
 * - `scanFiles(input.files)`: an `<input type="file" webkitdirectory
 *   multiple>` selection; paths come from `webkitRelativePath` minus its top
 *   folder, which names the folder.
 *
 * Audio is recognised by extension (`AUDIO_EXTENSIONS`; Ogg/Opus by filename
 * only); hidden files and folders and `._*` AppleDouble files are skipped.
 * Tags are read 8 files at a time, with `onProgress` after each file and an
 * `AbortSignal` (the scan rejects with its reason). Incremental: a file
 * whose path, size and lastModified match an entry of `previous` reuses it
 * without being read. Files that can't be opened or read are counted in
 * `stats.failed` and left out, so the next scan retries them.
 *
 * Merge rule (`libraryFile`): tags win per field; the filename fills a
 * missing title, artist or mix. Titles are split into title and `mix`
 * (`splitTitle`), and `source` says whether the title came from the tags.
 *
 * Used by the library match UI (it stores the result in IndexedDB) and
 * `match.ts`. Key exports: `scanDirectory`, `scanFiles`, `libraryFile`,
 * `LibraryFile`, `LibraryScan`, `ScanStats`, `ScanOptions`, `ScanProgress`,
 * `DirectoryHandle`, `FileHandle`, `AUDIO_EXTENSIONS`.
 */
import { parseMusicalKeyString } from "@/lib/camelot";
import { parseFilename, splitTitle } from "@/lib/library/filename";
import { readTags, type AudioTags } from "@/lib/library/tags";

export interface LibraryFile {
  /** Relative to the picked folder, "/" separators. */
  path: string;
  size: number;
  lastModified: number;
  /** Without its version credit, which is in `mix`. */
  title: string;
  /** "" when neither the tags nor the filename name one. */
  artist: string;
  mix: string | null;
  album: string | null;
  bpm: number | null;
  /** As tagged, e.g. "Am" or "8A". */
  key: string | null;
  /** `key` as a Camelot label, e.g. "8A". */
  camelot: string | null;
  /** Where the title came from. */
  source: "tags" | "filename";
}

/** Where the scan is: `done` of `total` files, `path` the last one finished. */
export interface ScanProgress {
  done: number;
  total: number;
  path: string;
}

export interface ScanOptions {
  /** The last scan's files, reused when unchanged. */
  previous?: readonly LibraryFile[];
  signal?: AbortSignal;
  onProgress?: (progress: ScanProgress) => void;
  /** Files read at once; 8 by default. */
  concurrency?: number;
}

/** `total` = `reused` + `tagged` + `filenameOnly` + `failed`. */
export interface ScanStats {
  total: number;
  /** Unchanged since `previous`, not read. */
  reused: number;
  /** Read, title from the tags. */
  tagged: number;
  /** Read (or a filename-only format), title from the filename. */
  filenameOnly: number;
  /** Couldn't be opened or read; not in `files`. */
  failed: number;
  ms: number;
}

export interface LibraryScan {
  /** The picked folder's name. */
  folder: string;
  /** Sorted by path. */
  files: LibraryFile[];
  /** When the scan started (ISO). */
  scannedAt: string;
  stats: ScanStats;
}

/** The parts of `FileSystemFileHandle` the scan uses. */
export interface FileHandle {
  readonly kind: "file";
  readonly name: string;
  getFile(): Promise<File>;
}

/**
 * The parts of `FileSystemDirectoryHandle` the scan uses. TypeScript's DOM
 * lib types neither `showDirectoryPicker` nor `values()` (without
 * `dom.asynciterable`), so type the picker's result as this.
 */
export interface DirectoryHandle {
  readonly kind: "directory";
  readonly name: string;
  values(): AsyncIterable<FileHandle | DirectoryHandle>;
}

/** Extensions scanned; the tags of those in `FILENAME_ONLY` aren't read. */
export const AUDIO_EXTENSIONS: ReadonlySet<string> = new Set(["mp3", "m4a", "mp4", "aac", "alac", "flac", "wav", "aif", "aiff", "aifc", "ogg", "opus"]);
const FILENAME_ONLY = new Set(["ogg", "opus"]);

const extension = (name: string) => name.slice(name.lastIndexOf(".") + 1).toLowerCase();
const isAudio = (name: string) => name.includes(".") && AUDIO_EXTENSIONS.has(extension(name));
const isHidden = (name: string) => name.startsWith(".");

interface Entry {
  path: string;
  open: () => Promise<File>;
}

/** One library entry from a file's tags (null when not read) and its path. */
export function libraryFile(path: string, file: { size: number; lastModified: number }, tags: AudioTags | null): LibraryFile {
  const name = parseFilename(path);
  const tagged = tags?.title ? splitTitle(tags.title) : null;
  const key = tags?.key ?? null;
  return {
    path,
    size: file.size,
    lastModified: file.lastModified,
    title: tagged?.title ?? name.title,
    artist: tags?.artist ?? name.artist ?? "",
    mix: tagged?.mix ?? name.mix,
    album: tags?.album ?? null,
    bpm: tags?.bpm ?? null,
    key,
    camelot: key ? (parseMusicalKeyString(key)?.label ?? null) : null,
    source: tagged ? "tags" : "filename",
  };
}

export async function scanDirectory(root: DirectoryHandle, options: ScanOptions = {}): Promise<LibraryScan> {
  const started = Date.now();
  const entries: Entry[] = [];
  const walk = async (dir: DirectoryHandle, prefix: string) => {
    for await (const handle of dir.values()) {
      options.signal?.throwIfAborted();
      if (isHidden(handle.name)) continue;
      if (handle.kind === "directory") await walk(handle, `${prefix}${handle.name}/`);
      else if (isAudio(handle.name)) entries.push({ path: prefix + handle.name, open: () => handle.getFile() });
    }
  };
  await walk(root, "");
  return scan(root.name, entries, options, started);
}

export async function scanFiles(files: Iterable<File> | ArrayLike<File>, options: ScanOptions = {}): Promise<LibraryScan> {
  const started = Date.now();
  let folder = "";
  const entries: Entry[] = [];
  for (const file of Array.from(files)) {
    const [top, ...rest] = (file.webkitRelativePath || file.name).split("/");
    const segments = rest.length ? rest : [top];
    if (rest.length) folder ||= top;
    if (segments.some(isHidden) || !isAudio(file.name)) continue;
    entries.push({ path: segments.join("/"), open: async () => file });
  }
  return scan(folder, entries, options, started);
}

async function scan(folder: string, entries: Entry[], options: ScanOptions, started: number): Promise<LibraryScan> {
  const { signal, onProgress, concurrency = 8 } = options;
  const previous = new Map(options.previous?.map((f) => [f.path, f]));
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const stats: ScanStats = { total: entries.length, reused: 0, tagged: 0, filenameOnly: 0, failed: 0, ms: 0 };
  const results: (LibraryFile | null)[] = new Array(entries.length).fill(null);
  let next = 0;
  let done = 0;

  const work = async (entry: Entry, i: number) => {
    try {
      const file = await entry.open();
      const old = previous.get(entry.path);
      if (old && old.size === file.size && old.lastModified === file.lastModified) {
        results[i] = old;
        stats.reused++;
      } else {
        const item = libraryFile(entry.path, file, FILENAME_ONLY.has(extension(entry.path)) ? null : await readTags(file));
        results[i] = item;
        stats[item.source === "tags" ? "tagged" : "filenameOnly"]++;
      }
    } catch {
      stats.failed++;
    }
    onProgress?.({ done: ++done, total: entries.length, path: entry.path });
  };

  const worker = async () => {
    while (next < entries.length) {
      signal?.throwIfAborted();
      const i = next++;
      await work(entries[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, entries.length)) }, worker));
  signal?.throwIfAborted();
  return {
    folder,
    files: results.filter((f): f is LibraryFile => f != null),
    scannedAt: new Date(started).toISOString(),
    stats: { ...stats, ms: Date.now() - started },
  };
}
