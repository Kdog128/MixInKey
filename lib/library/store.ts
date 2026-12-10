/**
 * The library scan, cached in this browser's IndexedDB (`mixinkey-library`)
 * per folder name — only the tag index (paths, sizes, dates, title, artist,
 * BPM, key), never audio — plus the File System Access handle when the
 * folder was picked with one, so a rescan doesn't ask for the folder again
 * (the browser still asks for permission). The last folder used is
 * remembered in localStorage, so pages match against it without a scan.
 * Remembering is a convenience: where the browser blocks storage, there's
 * no last library and a scan still works for the page, it just isn't kept.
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

/** localStorage, or null on the server or where the browser blocks it (reading the property throws there). */
function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export async function saveLibrary(library: StoredLibrary): Promise<void> {
  await store.set(library.folder, library);
  try {
    storage()?.setItem(LAST_KEY, library.folder);
  } catch {
    // Full or blocked: this scan isn't remembered as the last one.
  }
}

/** The most recent scan in this browser, or null. */
export async function lastLibrary(): Promise<StoredLibrary | null> {
  const folder = storage()?.getItem(LAST_KEY) ?? null;
  return folder != null ? ((await store.get(folder)) ?? null) : null;
}

export async function forgetLibrary(folder: string): Promise<void> {
  await store.delete(folder);
  const local = storage();
  if (local?.getItem(LAST_KEY) === folder) local.removeItem(LAST_KEY);
}
