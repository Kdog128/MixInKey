"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { OwnedLookup } from "@/components/prep/export-dialog";
import type { Gig, UpdateGigInput } from "@/lib/gigs/model";
import { isOwned, matchLibrary, type LibraryMatch } from "@/lib/library/match";
import { scanDirectory, scanFiles, type DirectoryHandle, type LibraryScan, type ScanProgress } from "@/lib/library/scan";
import { forgetLibrary, lastLibrary, saveLibrary, type StoredLibrary } from "@/lib/library/store";
import { trackKey, type Track } from "@/lib/track";

type PermissionedHandle = DirectoryHandle & { queryPermission?: (d: { mode: "read" }) => Promise<PermissionState>; requestPermission?: (d: { mode: "read" }) => Promise<PermissionState> };
type PickerWindow = Window & { showDirectoryPicker?: (options?: { id?: string; mode?: "read" }) => Promise<PermissionedHandle> };

export type LibraryStatus =
  | { kind: "loading" }
  | { kind: "none" }
  | { kind: "scanning"; progress: ScanProgress | null }
  | { kind: "ready" }
  | { kind: "error"; message: string };

export interface LibraryMatchState {
  status: LibraryStatus;
  /** The current scan (from this visit, or the cached one for this browser). */
  library: StoredLibrary | null;
  /** Per track key: its best file, or null; empty before a scan. */
  matches: Map<string, LibraryMatch | null>;
  lookup: OwnedLookup;
  /** The File System Access picker exists (Chrome, Edge); otherwise a folder `<input>` is used. */
  canPickFolder: boolean;
  /** Asks for a folder with the File System Access picker and scans it. */
  pickFolder: () => Promise<void>;
  /** Scans the files of a folder `<input webkitdirectory>`. */
  scanPicked: (files: FileList) => Promise<void>;
  /** Scans the remembered folder again (unchanged files reuse their tags); false when it has to be picked again. */
  rescan: () => Promise<boolean>;
  forget: () => Promise<void>;
}

/**
 * The local library match: scan the DJ's music folder in the browser (tags
 * only, nothing uploaded; `lib/library/`), keep the scan in IndexedDB per
 * folder, and match it against `tracks`. With a `gig`, the owned tracks and
 * the scan's summary are saved on the gig (`prep.owned`, `prep.scanned`) for
 * its checklist; without one (the Set Planner) the match is only used here.
 */
export function useLibraryMatch(gig: Gig | null, tracks: readonly Track[], onSave?: (patch: UpdateGigInput) => Promise<void>): LibraryMatchState {
  const [library, setLibrary] = useState<StoredLibrary | null>(null);
  const [status, setStatus] = useState<LibraryStatus>({ kind: "loading" });
  const abort = useRef<AbortController | null>(null);
  const canPickFolder = typeof window !== "undefined" && typeof (window as PickerWindow).showDirectoryPicker === "function";

  useEffect(() => {
    let live = true;
    void lastLibrary().then((stored) => {
      if (!live) return;
      setLibrary(stored);
      setStatus(stored ? { kind: "ready" } : { kind: "none" });
    });
    return () => {
      live = false;
      abort.current?.abort();
    };
  }, []);

  const run = useCallback(
    async (scan: (options: { previous?: LibraryScan["files"]; signal: AbortSignal; onProgress: (p: ScanProgress) => void }) => Promise<LibraryScan>, handle: PermissionedHandle | null, previous: StoredLibrary | null) => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setStatus({ kind: "scanning", progress: null });
      try {
        const result = await scan({ previous: previous?.files, signal: controller.signal, onProgress: (progress) => setStatus({ kind: "scanning", progress }) });
        const stored: StoredLibrary = { ...result, handle };
        await saveLibrary(stored);
        setLibrary(stored);
        setStatus({ kind: "ready" });
      } catch (err) {
        if (controller.signal.aborted) return;
        setStatus({ kind: "error", message: err instanceof Error ? err.message : "Couldn't read that folder." });
      }
    },
    []
  );

  const pickFolder = useCallback(async () => {
    const picker = (window as PickerWindow).showDirectoryPicker;
    if (!picker) return;
    let handle: PermissionedHandle;
    try {
      handle = await picker({ id: "mixinkey-library", mode: "read" });
    } catch {
      return; // Cancelled.
    }
    const previous = library?.folder === handle.name ? library : null;
    await run((options) => scanDirectory(handle, options), handle, previous);
  }, [library, run]);

  const scanPicked = useCallback(
    async (files: FileList) => {
      const folder = files[0]?.webkitRelativePath.split("/")[0] ?? "";
      await run((options) => scanFiles(files, options), null, library?.folder === folder ? library : null);
    },
    [library, run]
  );

  const rescan = useCallback(async () => {
    const handle = library?.handle as PermissionedHandle | null | undefined;
    if (!handle) return false;
    const permission = (await handle.queryPermission?.({ mode: "read" })) ?? "granted";
    if (permission !== "granted" && (await handle.requestPermission?.({ mode: "read" })) !== "granted") return false;
    await run((options) => scanDirectory(handle, options), handle, library);
    return true;
  }, [library, run]);

  const forget = useCallback(async () => {
    if (library) await forgetLibrary(library.folder);
    setLibrary(null);
    setStatus({ kind: "none" });
  }, [library]);

  const matches = useMemo(
    () => (library ? matchLibrary(tracks.map((t) => ({ key: trackKey(t), title: t.title, artist: t.artist, mix: t.mix, bpm: t.bpm })), library.files) : new Map<string, LibraryMatch | null>()),
    [library, tracks]
  );

  const lookup = useCallback<OwnedLookup>(
    (track) => {
      if (!library) return null;
      const match = matches.get(trackKey(track)) ?? null;
      return { owned: isOwned(match), path: isOwned(match) ? match!.file.path : null };
    },
    [library, matches]
  );

  // Save what this scan owns on the gig, when it differs from what the gig has.
  const gigId = gig?.id ?? null;
  const storedOwned = gig?.prep.owned.join("\n") ?? "";
  const storedAt = gig?.prep.scanned?.at ?? null;
  useEffect(() => {
    if (!gigId || !onSave || !library || tracks.length === 0) return;
    const owned = tracks.map(trackKey).filter((key, i, all) => all.indexOf(key) === i && isOwned(matches.get(key)));
    if (owned.join("\n") === storedOwned && storedAt === library.scannedAt) return;
    void onSave({ prep: { owned, scanned: { folder: library.folder, at: library.scannedAt, owned: owned.length, total: new Set(tracks.map(trackKey)).size } } }).catch(() => undefined);
  }, [gigId, onSave, library, matches, tracks, storedOwned, storedAt]);

  return { status, library, matches, lookup, canPickFolder, pickFolder, scanPicked, rescan, forget };
}
