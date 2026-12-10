/**
 * The library scan, cached in this browser's IndexedDB (`mixinkey-library`)
 * per folder name — only the tag index (paths, sizes, dates, title, artist,
 * BPM, key), never audio — plus the File System Access handle when the
 * folder was picked with one, so a rescan doesn't ask for the folder again
 * (the browser still asks for permission). The last folder used is
 * remembered in localStorage, so pages match against it without a scan.
 *
 * Used by `components/prep/use-library-match.ts`. Key exports:
 * `StoredLibrary`, `saveLibrary`, `lastLibrary`, `forgetLibrary`.
 */
import { keyValueStore } from "@/lib/idb-store";
import type { DirectoryHandle, LibraryScan } from "@/lib/library/scan";

export interface StoredLibrary extends LibraryScan {
  /** The picked folder's handle (File System Access API), or null for a folder `<input>`. */
  handle: DirectoryHandle | null;
}

const LAST_KEY = "mixinkey-library-folder";
const store = keyValueStore<StoredLibrary>("mixinkey-library");

export async function saveLibrary(library: StoredLibrary): Promise<void> {
  await store.set(library.folder, library);
  localStorage.setItem(LAST_KEY, library.folder);
}

/** The most recent scan in this browser, or null. */
export async function lastLibrary(): Promise<StoredLibrary | null> {
  const folder = typeof localStorage === "undefined" ? null : localStorage.getItem(LAST_KEY);
  return folder != null ? ((await store.get(folder)) ?? null) : null;
}

export async function forgetLibrary(folder: string): Promise<void> {
  await store.delete(folder);
  if (localStorage.getItem(LAST_KEY) === folder) localStorage.removeItem(LAST_KEY);
}
