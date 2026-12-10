"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loader2, Save, Disc3, FolderOpen, Trash2, FilePlus, ChevronDown, CheckCircle2, Pencil, ListMusic, ArrowRight, CalendarDays, Undo2, X } from "lucide-react";
import { TrackSearch, type TrackResult } from "@/components/track-search";
import { SetlistTrackList } from "@/components/setlist-track-list";
import { SetlistRecommendedNext } from "@/components/setlist-recommended-next";
import { usePlannerFeedback } from "@/components/use-planner-feedback";
import { EnergyArc } from "@/components/energy-arc";
import { RmxPanel } from "@/components/rmx/rmx-panel";
import { FitRecommendations } from "@/components/plan/fit-recommendations";
import { GapFill, type GapRequest } from "@/components/plan/gap-fill";
import { PacingAlerts } from "@/components/plan/pacing-alerts";
import { RekordboxImportButton } from "@/components/plan/rekordbox-import";
import { PlannerExportButton } from "@/components/prep/planner-export";
import { usePlaceholderPool } from "@/components/use-placeholder-pool";
import { PageHeader } from "@/components/page-header";
import { SourceBadgesFooter } from "@/components/source-badges-footer";
import {
  addTrackToSetlist,
  applyBpmChange,
  buildSetlistTrack,
  clearSetlistTracks,
  formatSetDuration,
  getSetlistTracks,
  pacingUndoRows,
  removeTrackFromSetlist,
  reorderSetlistTracks,
  setlistSavePayload,
  setSetlistTracks,
  normalizeSetlistTrack,
  type PacingUndo,
  type SetlistTrack,
} from "@/lib/setlist";
import type { TrackFeatures } from "@/components/compatibility-card";
import type { NextTrackPick } from "@/lib/recs/next-track";
import {
  DEFAULT_EXAMPLE_TRACK,
  pickExampleTrack,
  type ExampleTrackPlaceholder,
} from "@/lib/example-track-placeholders";
import { PLACEHOLDER_ROTATE_MS } from "@/lib/example-artist-placeholders";
import { performHref } from "@/lib/perform-pick";
import { readPlannerLink } from "@/lib/planner-link";
import { autoBuild, peakCurve } from "@/lib/plan/auto-build";
import { planTrackFromRow } from "@/lib/plan/client";
import type { PacingAlert } from "@/lib/plan/pacing";
import { visitorFetch, visitorRequestHeaders } from "@/lib/visitor-id";
import {
  ACCENT_BUTTON_CLASS,
  COHESIVE_CARD_CLASS,
  COHESIVE_CONTROL_SURFACE_CLASS,
  COHESIVE_ENERGY_SHADOW,
  COHESIVE_INNER_CARD_CLASS,
  PAGE_CONTENT_CLASS,
  PAGE_SECTION_CARD_CLASS,
  cohesiveCardStyle,
  cohesiveSurfaceStyle,
} from "@/lib/ui-surfaces";
import { analyzeTrackWithEssentia } from "@/lib/essentia-client";
import { STILL_ANALYZING_COPY } from "@/lib/analysis-timing";
import { requestFeatures } from "@/lib/features-client";
import { useStillAnalyzing } from "@/lib/use-still-analyzing";
import { useDocumentVisible } from "@/lib/use-document-visible";
import { cn } from "@/lib/utils";

async function fetchTrackFeatures(track: TrackResult): Promise<TrackFeatures> {
  const fallback: TrackFeatures = {
    popularity: track.popularity ?? 0,
    duration_ms: track.duration_ms ?? 0,
    explicit: track.explicit ?? false,
    genres: [],
    release_date: track.release_date ?? null,
    bpm: null,
    musical_key: null,
    camelot: null,
    source: null,
    needs_audio_analysis: Boolean(track.id),
  };

  // Waits up to CLIENT_ANALYSIS_TIMEOUT_MS (~12 s); Add Track says "Still analyzing…" meanwhile.
  const reply = await requestFeatures<TrackFeatures>([track]);
  if (reply.features?.[0]) return reply.features[0];
  console.warn("[features] No setlist features in response, using unavailable state:", {
    error: reply.error,
    timedOut: reply.timedOut,
    rateLimited: reply.rateLimited,
  });
  return fallback;
}

interface SavedSetlist {
  id: string;
  name: string;
  created_at: string;
  track_count: number;
}

/** A saved set's rows from `/api/setlists/[id]`, normalized; throws with the API's message. */
async function fetchSavedSet(id: string, name = ""): Promise<{ id: string; name: string; tracks: SetlistTrack[] }> {
  const res = await visitorFetch(`/api/setlists/${encodeURIComponent(id)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Failed to load setlist");
  const tracks = ((data.tracks ?? []) as SetlistTrack[]).map((track) => normalizeSetlistTrack({ ...track, image: track.image?.trim() || null }));
  return { id: data.id ?? id, name: data.name ?? name, tracks };
}

function formatSavedDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function SetlistPage() {
  const [tracks, setTracks] = useState<SetlistTrack[]>([]);
  /** The order while a track-list row is being dragged, so the Energy Arc follows live. */
  const [dragPreview, setDragPreview] = useState<SetlistTrack[] | null>(null);
  const feedback = usePlannerFeedback();
  const { link: linkGig } = feedback;
  const [setlistName, setSetlistName] = useState("");
  const [loadedSetlistId, setLoadedSetlistId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const stillAdding = useStillAnalyzing(adding);
  const [saving, setSaving] = useState(false);
  const [loadingSaved, setLoadingSaved] = useState(true);
  const [savedSets, setSavedSets] = useState<SavedSetlist[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searchKey, setSearchKey] = useState(0);
  const [loadingSetId, setLoadingSetId] = useState<string | null>(null);
  const [deletingSetId, setDeletingSetId] = useState<string | null>(null);
  const [showNewSetConfirm, setShowNewSetConfirm] = useState(false);
  const [savedSetsOpen, setSavedSetsOpen] = useState(false);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [saveModalName, setSaveModalName] = useState("");
  const [saveModalError, setSaveModalError] = useState<string | null>(null);
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [renameModalName, setRenameModalName] = useState("");
  const [renameModalError, setRenameModalError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [showSaveSuccess, setShowSaveSuccess] = useState(false);
  const [saveSuccessFading, setSaveSuccessFading] = useState(false);
  const [saveSuccessMessage, setSaveSuccessMessage] = useState("Saved to Supabase ✓");
  const savedSetsRef = useRef<HTMLDivElement>(null);
  const saveNameInputRef = useRef<HTMLInputElement>(null);
  const renameNameInputRef = useRef<HTMLInputElement>(null);
  const [exampleTrack, setExampleTrack] =
    useState<ExampleTrackPlaceholder>(DEFAULT_EXAMPLE_TRACK);
  const documentVisible = useDocumentVisible();
  const [audioAnalyzingIds, setAudioAnalyzingIds] = useState<Set<string>>(new Set());
  const placeholderPool = usePlaceholderPool();
  /** Rows a pacing alert points at ("Show me"). */
  const [highlight, setHighlight] = useState<{ from: number; to: number } | null>(null);
  /** A pacing fix's search for a track of a kind (breather, tempo or key change) at a slot. */
  const [gapRequest, setGapRequest] = useState<GapRequest | null>(null);
  /** The order before the last pacing fix, for Undo. */
  const [pacingUndo, setPacingUndo] = useState<PacingUndo | null>(null);

  useEffect(() => {
    setExampleTrack((current) => pickExampleTrack(current, placeholderPool));
  }, [placeholderPool]);

  useEffect(() => {
    if (!documentVisible) return;

    const timer = window.setInterval(() => {
      setExampleTrack((current) => pickExampleTrack(current, placeholderPool));
    }, PLACEHOLDER_ROTATE_MS);

    return () => window.clearInterval(timer);
  }, [documentVisible, placeholderPool]);

  useEffect(() => {
    if (!highlight) return;
    const timer = window.setTimeout(() => setHighlight(null), 4000);
    return () => window.clearTimeout(timer);
  }, [highlight]);

  const loadSavedSetlists = useCallback(async () => {
    setLoadingSaved(true);
    try {
      const res = await visitorFetch("/api/setlists");
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to load saved sets");
      }
      setSavedSets(data.setlists ?? []);
    } catch {
      setSavedSets([]);
    } finally {
      setLoadingSaved(false);
    }
  }, []);

  // The working set's generation (`WorkingSet`): bumped by every change to its rows except an in-place edit of one row.
  const [generation, setGeneration] = useState(0);
  const generationRef = useRef(0);
  const shownRef = useRef<SetlistTrack[]>([]);

  /** Shows `rows` as the working set; anything but an in-place edit starts a new generation (stale arc drags and the pacing undo stop applying). */
  const showTracks = useCallback((rows: SetlistTrack[], { inPlace = false }: { inPlace?: boolean } = {}) => {
    shownRef.current = rows;
    setTracks(rows);
    if (!inPlace) setGeneration(++generationRef.current);
  }, []);

  useEffect(() => {
    showTracks(getSetlistTracks());
    void loadSavedSetlists();

    // Another tab or page may have changed the set; refocusing with nothing changed keeps the generation.
    function syncFromStorage() {
      const rows = getSetlistTracks();
      if (JSON.stringify(rows) !== JSON.stringify(shownRef.current.map(normalizeSetlistTrack))) showTracks(rows);
    }

    window.addEventListener("focus", syncFromStorage);
    window.addEventListener("storage", syncFromStorage);
    return () => {
      window.removeEventListener("focus", syncFromStorage);
      window.removeEventListener("storage", syncFromStorage);
    };
  }, [loadSavedSetlists, showTracks]);

  useEffect(() => {
    if (!savedSetsOpen) return;

    function handleClickOutside(e: MouseEvent) {
      if (savedSetsRef.current && !savedSetsRef.current.contains(e.target as Node)) {
        setSavedSetsOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [savedSetsOpen]);

  useEffect(() => {
    if (!showSaveModal) return;
    saveNameInputRef.current?.focus();
    saveNameInputRef.current?.select();
  }, [showSaveModal]);

  useEffect(() => {
    if (!showRenameModal) return;
    renameNameInputRef.current?.focus();
    renameNameInputRef.current?.select();
  }, [showRenameModal]);

  useEffect(() => {
    if (!showSaveSuccess || saveSuccessFading) return;

    const fadeTimer = window.setTimeout(() => setSaveSuccessFading(true), 3000);
    const hideTimer = window.setTimeout(() => {
      setShowSaveSuccess(false);
      setSaveSuccessFading(false);
    }, 3500);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, [showSaveSuccess, saveSuccessFading]);

  const pageTitle = setlistName.trim() || "Set Planner";
  const undoRows = pacingUndoRows(pacingUndo, generation);
  const hasNamedSet = setlistName.trim().length > 0;

  useEffect(() => {
    document.title =
      pageTitle === "Set Planner"
        ? "Set Planner | DJ Mix Compatibility"
        : `${pageTitle} | Set Planner`;
  }, [pageTitle]);

  /** Stores the working set and shows it, positions renumbered from its order. */
  const persistTracks = useCallback(
    (next: SetlistTrack[], options?: { inPlace?: boolean }) => {
      const rows = setSetlistTracks(next);
      showTracks(rows, options);
      return rows;
    },
    [showTracks]
  );

  const applyBackgroundAnalysis = useCallback((track: TrackResult) => {
    if (!track.id) return;
    setAudioAnalyzingIds((prev) => {
      const next = new Set(prev);
      next.add(track.id);
      return next;
    });
    void analyzeTrackWithEssentia(track)
      .then(async () => {
        const nextFeatures = await fetchTrackFeatures(track);
        const current = getSetlistTracks();
        if (!current.some((item) => item.spotify_id === track.id)) return;
        persistTracks(
          current.map((item) =>
            item.spotify_id === track.id
              ? {
                  ...item,
                  bpm: nextFeatures.bpm,
                  original_bpm: item.original_bpm ?? nextFeatures.bpm,
                  musical_key: nextFeatures.musical_key,
                  camelot_label: nextFeatures.camelot?.label ?? item.camelot_label,
                }
              : item
          ),
          { inPlace: true }
        );
      })
      .catch(() => undefined)
      .finally(() => {
        setAudioAnalyzingIds((prev) => {
          const next = new Set(prev);
          next.delete(track.id);
          return next;
        });
      });
  }, [persistTracks]);

  const handleAddTrack = useCallback(async (track: TrackResult) => {
    setAdding(true);
    setError(null);
    setMessage(null);
    try {
      const features = await fetchTrackFeatures(track);
      const entry = buildSetlistTrack(track, features);
      const { tracks: updated, added } = addTrackToSetlist(entry);
      persistTracks(updated);
      if (added) {
        setMessage(`Added "${track.name}" to set`);
        setSearchKey((k) => k + 1);
        if (
          features.needs_audio_analysis &&
          (features.bpm == null || !features.musical_key)
        ) {
          applyBackgroundAnalysis(track);
        }
      } else {
        setError(`"${track.name}" is already in the set`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add track");
    } finally {
      setAdding(false);
    }
  }, [applyBackgroundAnalysis, persistTracks]);

  const handleAddRecommended = useCallback((track: NextTrackPick) => {
    setError(null);
    setMessage(null);
    const { tracks: updated, added } = addTrackToSetlist(buildSetlistTrack(track));
    persistTracks(updated);
    if (added) setMessage(`Added "${track.name}" to set`);
    else setError(`"${track.name}" is already in the set`);
  }, [persistTracks]);

  /** One-click adds from the Plan panels: at the end ("Tracks that would fit") or at a slot (gap filling). */
  const handleInsert = useCallback(
    (row: SetlistTrack, index = Number.POSITIVE_INFINITY) => {
      setError(null);
      const current = getSetlistTracks();
      if (current.some((t) => t.spotify_id === row.spotify_id)) {
        setError(`"${row.name}" is already in the set`);
        return false;
      }
      const at = Math.max(0, Math.min(index, current.length));
      persistTracks([...current.slice(0, at), row, ...current.slice(at)]);
      setGapRequest(null);
      setMessage(`Added "${row.name}" ${at < current.length ? `as #${at + 1}` : "to set"}`);
      return true;
    },
    [persistTracks]
  );

  const showRows = useCallback((from: number, to: number) => {
    setHighlight({ from, to });
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.querySelector(`[data-set-index="${from}"]`)?.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
  }, []);

  // `/setlist?set=<id>&gig=<id>&at=<n>` (`lib/planner-link.ts`): load a saved set, link the working set
  // to the gig (its 🔥/🧊 go to the gig's pool too) and point out the transition at row n (Prep's fixes).
  useEffect(() => {
    const url = new URL(window.location.href);
    const link = readPlannerLink(url.searchParams);
    if (!link.set && !link.gig) return;
    for (const key of ["set", "gig", "at"]) url.searchParams.delete(key);
    window.history.replaceState(window.history.state, "", url);
    void (async () => {
      if (link.set) {
        try {
          const saved = await fetchSavedSet(link.set);
          persistTracks(saved.tracks);
          setSetlistName(saved.name);
          setLoadedSetlistId(saved.id);
        } catch (err) {
          setError(err instanceof Error ? err.message : "Failed to load setlist");
          return;
        }
      }
      if (link.gig) linkGig({ id: link.gig, name: "" });
      if (link.at != null) window.requestAnimationFrame(() => showRows(link.at!, link.at! + 1));
    })();
  }, [linkGig, persistTracks, showRows]);

  /** A pacing alert's suggested fix: move a track into the run, reorder for the peak hour, search for a track, or show the spot. */
  function handlePacingFix(alert: PacingAlert) {
    const fix = alert.fix;
    if (!fix) return;
    if (fix.kind === "jump") return showRows(fix.index, alert.to);
    if (fix.kind === "gap_fill") {
      setGapRequest({ index: fix.index, label: fix.label, accept: alert.contrast ?? (() => true) });
      window.requestAnimationFrame(() => document.getElementById("gap-fill")?.scrollIntoView({ block: "start" }));
      return;
    }
    if (fix.kind === "move") {
      persistTracks(reorderSetlistTracks(fix.from, fix.to));
      setPacingUndo({ before: tracks, generation: generationRef.current });
      showRows(fix.to, fix.to);
      return;
    }
    const built = autoBuild(tracks.map(planTrackFromRow), { shape: "custom", curve: peakCurve(fix.peakAt), length: { tracks: tracks.length } });
    persistTracks(built.tracks.map((t) => t.row));
    setPacingUndo({ before: tracks, generation: generationRef.current });
  }

  async function handleLoadSet(id: string, name: string) {
    setLoadingSetId(id);
    setError(null);
    setMessage(null);

    try {
      const saved = await fetchSavedSet(id, name);
      persistTracks(saved.tracks);
      linkGig(null);
      setSetlistName(saved.name);
      setLoadedSetlistId(saved.id);
      setMessage(`Loaded "${saved.name}" with ${saved.tracks.length} tracks`);
      setSavedSetsOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load setlist");
    } finally {
      setLoadingSetId(null);
    }
  }

  async function handleDeleteSet(id: string, e?: React.MouseEvent) {
    e?.stopPropagation();
    setDeletingSetId(id);
    setError(null);
    setMessage(null);

    try {
      const res = await visitorFetch(`/api/setlists/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to delete setlist");
      }

      setSavedSets((prev) => prev.filter((set) => set.id !== id));
      if (loadedSetlistId === id) {
        setLoadedSetlistId(null);
        setSetlistName("");
      }
      setMessage(`Deleted "${data.name ?? "setlist"}"`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete setlist");
    } finally {
      setDeletingSetId(null);
    }
  }

  function handleRemove(spotifyId: string) {
    persistTracks(removeTrackFromSetlist(spotifyId));
    setMessage(null);
    setError(null);
  }

  function handleReorder(fromIndex: number, toIndex: number) {
    persistTracks(reorderSetlistTracks(fromIndex, toIndex));
  }

  // The arc's last flush can land after a background analysis (applied to the stored rows) or after the set changed (dropped).
  const handleBpmChange = useCallback(
    (trackIndex: number, newBpm: number) => {
      const rows = applyBpmChange({ rows: getSetlistTracks(), generation: generationRef.current }, { generation, index: trackIndex, bpm: newBpm });
      if (rows) persistTracks(rows, { inPlace: true });
    },
    [generation, persistTracks]
  );

  function handleNewSetClick() {
    if (tracks.length === 0 && !setlistName.trim()) return;
    setShowNewSetConfirm(true);
  }

  function handleConfirmNewSet() {
    clearSetlistTracks();
    linkGig(null);
    showTracks([]);
    setSetlistName("");
    setLoadedSetlistId(null);
    setSaveModalName("");
    setRenameModalName("");
    setShowRenameModal(false);
    setSearchKey((k) => k + 1);
    setMessage(null);
    setError(null);
    setShowNewSetConfirm(false);
  }

  function handleSaveClick() {
    if (tracks.length === 0) {
      setError("Add at least one track before saving");
      return;
    }

    if (loadedSetlistId !== null) {
      if (!setlistName.trim()) {
        setError("Name your setlist before saving");
        return;
      }
      void performSave(setlistName.trim());
      return;
    }

    setSaveModalError(null);
    setSaveModalName(setlistName);
    setShowSaveModal(true);
  }

  function handleRenameClick() {
    setRenameModalError(null);
    setRenameModalName(setlistName);
    setShowRenameModal(true);
  }

  async function performSave(name: string, options?: { closeSaveModal?: boolean }) {
    const trimmedName = name.trim();
    if (!trimmedName) {
      if (options?.closeSaveModal) {
        setSaveModalError("Enter a name for your setlist");
      } else {
        setError("Enter a name for your setlist");
      }
      return;
    }
    if (tracks.length === 0) {
      if (options?.closeSaveModal) {
        setSaveModalError("Add at least one track before saving");
      } else {
        setError("Add at least one track before saving");
      }
      return;
    }

    setSaving(true);
    setSaveModalError(null);
    setError(null);
    setMessage(null);

    try {
      const trackPayload = setlistSavePayload(tracks);

      const isUpdate = loadedSetlistId !== null;
      const res = isUpdate
        ? await visitorFetch(`/api/setlists/${encodeURIComponent(loadedSetlistId)}`, {
            method: "PUT",
            headers: visitorRequestHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({ name: trimmedName, tracks: trackPayload }),
          })
        : await visitorFetch("/api/setlists", {
            method: "POST",
            headers: visitorRequestHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({ name: trimmedName, tracks: trackPayload }),
          });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? (isUpdate ? "Failed to update setlist" : "Failed to save setlist"));
      }

      setSetlistName(trimmedName);
      setLoadedSetlistId(typeof data.id === "string" ? data.id : loadedSetlistId);
      if (options?.closeSaveModal) {
        setShowSaveModal(false);
        setSaveModalName("");
      }
      setSaveSuccessMessage(isUpdate ? "Updated in Supabase ✓" : "Saved to Supabase ✓");
      setSaveSuccessFading(false);
      setShowSaveSuccess(true);
      void loadSavedSetlists();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save setlist";
      if (options?.closeSaveModal) {
        setSaveModalError(msg);
      } else {
        setError(msg);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleSave() {
    await performSave(saveModalName, { closeSaveModal: true });
  }

  async function handleRename() {
    const name = renameModalName.trim();
    if (!name) {
      setRenameModalError("Enter a name for your setlist");
      return;
    }

    setRenaming(true);
    setRenameModalError(null);
    setError(null);
    setMessage(null);

    try {
      if (loadedSetlistId !== null && tracks.length > 0) {
        const trackPayload = setlistSavePayload(tracks);
        const res = await visitorFetch(`/api/setlists/${encodeURIComponent(loadedSetlistId)}`, {
          method: "PUT",
          headers: visitorRequestHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ name, tracks: trackPayload }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error ?? "Failed to rename setlist");
        }
        void loadSavedSetlists();
      }

      setSetlistName(name);
      setShowRenameModal(false);
      setRenameModalName("");
    } catch (err) {
      setRenameModalError(err instanceof Error ? err.message : "Failed to rename setlist");
    } finally {
      setRenaming(false);
    }
  }

  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "gap-4 lg:max-w-5xl")}>
        <header className="flex flex-col gap-2">
          <PageHeader
            icon="list-music"
            title={pageTitle}
            titleExtra={
              hasNamedSet ? (
                <button
                  type="button"
                  onClick={handleRenameClick}
                  aria-label="Rename setlist"
                  className={cn(
                    "inline-flex size-8 flex-shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:border-[#a855f7]/40 hover:bg-[#a855f7]/10 hover:text-[#c084fc]",
                    COHESIVE_CONTROL_SURFACE_CLASS
                  )}
                  style={cohesiveSurfaceStyle()}
                >
                  <Pencil className="size-3.5" />
                </button>
              ) : null
            }
          />

          <div
            className={cn(
              COHESIVE_INNER_CARD_CLASS,
              "flex min-w-0 max-w-full flex-col gap-3 px-3 py-3 md:flex-row md:flex-wrap md:items-center md:justify-between md:px-4"
            )}
            style={cohesiveSurfaceStyle()}
          >
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2 text-sm">
                <Disc3 className="size-4 text-muted-foreground" />
                <span className="text-muted-foreground">Tracks:</span>
                <span className="font-semibold text-foreground">{tracks.length}</span>
              </div>
              <div className="h-4 w-px bg-border hidden sm:block" />
              <div className="text-sm">
                <span className="text-muted-foreground">Est. duration:</span>{" "}
                <span className="font-semibold text-foreground">
                  {formatSetDuration(tracks.length)}
                </span>
                <span className="text-xs text-muted-foreground/60 ml-1">(~6 min/track)</span>
              </div>
              {feedback.gig && (
                <>
                  <div className="h-4 w-px bg-border hidden sm:block" />
                  <div className="flex min-w-0 items-center gap-1.5 text-sm">
                    <CalendarDays className="size-4 flex-shrink-0 text-muted-foreground" />
                    <span className="text-muted-foreground">Gig:</span>
                    <Link href={`/gigs/${feedback.gig.id}`} className="truncate font-semibold text-foreground hover:text-[#c084fc]">
                      {feedback.gig.name || "Linked gig"}
                    </Link>
                    <button
                      type="button"
                      onClick={() => linkGig(null)}
                      aria-label="Unlink this set from the gig"
                      className="flex size-6 flex-shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative" ref={savedSetsRef}>
                <button
                  type="button"
                  onClick={() => {
                    setSavedSetsOpen((open) => {
                      const next = !open;
                      if (next) void loadSavedSetlists();
                      return next;
                    });
                  }}
                  aria-expanded={savedSetsOpen}
                  aria-haspopup="listbox"
                  className={cn(
                    "inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                    savedSetsOpen
                      ? "border-[#a855f7]/40 bg-[#a855f7]/10 text-[#c084fc]"
                      : cn(COHESIVE_CONTROL_SURFACE_CLASS, "hover:border-[#a855f7]/40 hover:bg-[#a855f7]/10 hover:text-[#c084fc]")
                  )}
                  style={savedSetsOpen ? undefined : cohesiveSurfaceStyle()}
                >
                  <FolderOpen className="size-4" />
                  Saved Sets
                  <ChevronDown
                    className={cn(
                      "size-3.5 opacity-60 transition-transform",
                      savedSetsOpen && "rotate-180"
                    )}
                  />
                </button>

                {savedSetsOpen && (
                  <div
                    className="absolute right-0 top-[calc(100%+8px)] z-50 w-[min(20rem,calc(100vw-2rem))] rounded-xl border border-border bg-popover shadow-2xl overflow-hidden"
                    role="listbox"
                    aria-label="Saved sets"
                  >
                    <div className="px-3 py-2 border-b border-border/50">
                      <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                        Saved Sets
                      </p>
                    </div>

                    {loadingSaved ? (
                      <div className="flex items-center justify-center py-8">
                        <Loader2 className="size-5 animate-spin text-muted-foreground" />
                      </div>
                    ) : savedSets.length === 0 ? (
                      <p className="text-sm text-muted-foreground text-center px-4 py-6">
                        No saved sets yet — save your current setlist with the Save button.
                      </p>
                    ) : (
                      <div className="max-h-72 overflow-y-auto divide-y divide-border/50">
                        {savedSets.map((set) => {
                          const isLoading = loadingSetId === set.id;
                          const isDeleting = deletingSetId === set.id;

                          return (
                            <div
                              key={set.id}
                              className="flex items-center gap-2 px-3 py-2.5"
                              role="option"
                            >
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-semibold text-foreground truncate">
                                  {set.name}
                                </p>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                  {formatSavedDate(set.created_at)} · {set.track_count}{" "}
                                  {set.track_count === 1 ? "track" : "tracks"}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleLoadSet(set.id, set.name)}
                                disabled={isLoading || isDeleting}
                                className="flex-shrink-0 inline-flex items-center justify-center rounded-lg border border-[#a855f7]/40 bg-[#a855f7]/15 px-2.5 py-1.5 text-xs font-semibold text-[#c084fc] hover:bg-[#a855f7]/25 transition-colors disabled:opacity-40 disabled:cursor-not-allowed min-w-[3.25rem]"
                              >
                                {isLoading ? (
                                  <Loader2 className="size-3.5 animate-spin" />
                                ) : (
                                  "Load"
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleDeleteSet(set.id, e)}
                                disabled={isLoading || isDeleting}
                                aria-label={`Delete ${set.name}`}
                                className="flex-shrink-0 size-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-red-400 hover:bg-red-400/10 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                {isDeleting ? (
                                  <Loader2 className="size-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="size-3.5" />
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleSaveClick}
                disabled={tracks.length === 0 || saving}
                className={cn(
                  "inline-flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm font-medium text-emerald-400 transition-colors",
                  "hover:border-emerald-400/50 hover:bg-emerald-500/20 hover:text-emerald-300",
                  "disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-emerald-500/30 disabled:hover:bg-emerald-500/10 disabled:hover:text-emerald-400"
                )}
              >
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                Save
              </button>

              <RekordboxImportButton
                defaultTarget={{ kind: "set", mode: tracks.length > 0 ? "append" : "replace" }}
                onDone={(summary) => {
                  showTracks(getSetlistTracks());
                  if (summary.target.kind === "set" && summary.target.mode === "replace") linkGig(null);
                }}
              />

              <PlannerExportButton rows={tracks} name={setlistName.trim() || feedback.gig?.name || "Set"} gigId={feedback.gig?.id ?? null} />

              <button
                type="button"
                onClick={handleNewSetClick}
                disabled={tracks.length === 0 && !setlistName.trim()}
                className={cn(
                  "inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  COHESIVE_CONTROL_SURFACE_CLASS,
                  "hover:border-[#a855f7]/40 hover:bg-[#a855f7]/10 hover:text-[#c084fc]",
                  "disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-border disabled:hover:text-muted-foreground"
                )}
                style={cohesiveSurfaceStyle()}
              >
                <FilePlus className="size-4" />
                New Set
              </button>

              {tracks.length > 0 ? (
                <Link href={performHref({ kind: "local" }, setlistName)} className={ACCENT_BUTTON_CLASS}>
                  Perform this set
                  <ArrowRight className="size-4" />
                </Link>
              ) : (
                <button type="button" disabled className={ACCENT_BUTTON_CLASS}>
                  Perform this set
                  <ArrowRight className="size-4" />
                </button>
              )}
            </div>
          </div>
        </header>

        <section
          className={cn(
            PAGE_SECTION_CARD_CLASS,
            "relative z-20 overflow-visible"
          )}
          style={cohesiveCardStyle()}
        >
          <div className="relative overflow-visible">
            <TrackSearch
              key={searchKey}
              label="Add Track"
              accentColor="purple"
              animatePlaceholder
              animatedPlaceholderExample={exampleTrack}
              selectedTrack={null}
              onSelect={handleAddTrack}
              onClear={() => {}}
              enableFavoritesFilter
            />
            {adding && (
              <div
                className="absolute inset-0 flex items-center justify-center gap-2 rounded-xl bg-background/60 px-3 text-xs text-muted-foreground backdrop-blur-sm"
                role="status"
                aria-live="polite"
                title={stillAdding ? STILL_ANALYZING_COPY.detail : undefined}
              >
                <Loader2 className="size-4 shrink-0 animate-spin text-[#a855f7]" />
                <span className="truncate">{stillAdding ? STILL_ANALYZING_COPY.title : "Looking up BPM and key…"}</span>
              </div>
            )}
          </div>
        </section>

        <section
          className={cn(PAGE_SECTION_CARD_CLASS, "min-w-0")}
          style={cohesiveCardStyle(COHESIVE_ENERGY_SHADOW)}
        >
          <EnergyArc tracks={dragPreview ?? tracks} onBpmChange={handleBpmChange} />
          <PacingAlerts tracks={dragPreview ?? tracks} timing={feedback.timing} onShow={showRows} onFix={handlePacingFix} />
          {undoRows && (
            <button
              type="button"
              onClick={() => {
                persistTracks(undoRows);
                setPacingUndo(null);
              }}
              className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-medium text-[#c084fc] hover:underline"
            >
              <Undo2 className="size-3.5" />
              Undo the last pacing fix
            </button>
          )}
        </section>

        <section
          className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col overflow-hidden p-0")}
          style={cohesiveCardStyle()}
        >
          <div className="flex min-w-0 items-center gap-2.5 border-b border-border/50 px-5 pt-5 pr-10 pb-3 md:px-6 md:pt-6">
            <ListMusic className="size-5 flex-shrink-0 text-[#a855f7]" />
            <h3 className="truncate text-sm font-semibold tracking-wide text-foreground">
              Track List
            </h3>
            <span className="hidden flex-shrink-0 text-xs text-muted-foreground sm:inline">
              Reorder, favorite, or remove tracks
            </span>
          </div>

          <div className="px-5 pb-4 md:px-6">
            <SetlistTrackList
              tracks={tracks}
              audioAnalyzingIds={audioAnalyzingIds}
              onReorder={handleReorder}
              onRemove={handleRemove}
              onDragPreview={setDragPreview}
              feedback={feedback}
              highlight={highlight}
            />
            {tracks.length > 0 && (
              <SetlistRecommendedNext
                lastTrack={tracks[tracks.length - 1]}
                excludeIds={tracks.map((track) => track.spotify_id)}
                onAdd={handleAddRecommended}
              />
            )}
          </div>

          <div className="px-4 pb-3 pt-1">
            <SourceBadgesFooter />
          </div>
        </section>

        {tracks.length > 1 && <GapFill tracks={tracks} pool={feedback.pool} bench={feedback.bench} request={gapRequest} onInsert={handleInsert} />}

        {tracks.length > 0 && <FitRecommendations tracks={tracks} pool={feedback.pool} bench={feedback.bench} onAdd={(row) => handleInsert(row)} />}

        {tracks.length > 1 && (
          <section aria-label="RMX this set" className={PAGE_SECTION_CARD_CLASS} style={cohesiveCardStyle()}>
            <RmxPanel tracks={tracks} />
          </section>
        )}

        {message && (
          <p className="text-sm text-center text-emerald-400">{message}</p>
        )}
        {error && (
          <p className="text-sm text-center text-red-400">{error}</p>
        )}
      </div>

      {showSaveSuccess && (
        <div
          className={cn(
            "save-success-toast fixed top-4 left-1/2 z-[60] pointer-events-none flex items-center gap-2 rounded-lg border border-emerald-400/35 bg-emerald-950/90 px-3 py-2 backdrop-blur-sm",
            saveSuccessFading && "save-success-toast-fade-out"
          )}
          role="status"
          aria-live="polite"
        >
          <CheckCircle2 className="save-success-check size-4 text-emerald-400 flex-shrink-0" />
          <span className="text-sm font-medium text-emerald-100">
            {saveSuccessMessage}
          </span>
        </div>
      )}

      {showSaveModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="save-set-dialog-title"
        >
          <button
            type="button"
            aria-label="Close dialog"
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => {
              if (!saving) {
                setShowSaveModal(false);
                setSaveModalError(null);
              }
            }}
          />
          <div className={cn("relative w-full max-w-sm p-6 shadow-2xl", COHESIVE_CARD_CLASS)} style={cohesiveCardStyle()}>
            <h2
              id="save-set-dialog-title"
              className="text-lg font-semibold text-foreground"
            >
              Save Set
            </h2>
            <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
              Name your set before saving {tracks.length}{" "}
              {tracks.length === 1 ? "track" : "tracks"} to Supabase.
            </p>
            <input
              ref={saveNameInputRef}
              type="text"
              value={saveModalName}
              onChange={(e) => {
                setSaveModalName(e.target.value);
                setSaveModalError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !saving) void handleSave();
              }}
              placeholder="Setlist name (e.g. Friday Warm-Up)"
              disabled={saving}
              className={cn(
                "mt-4 w-full rounded-xl px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-emerald-500/60 focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60",
                COHESIVE_CONTROL_SURFACE_CLASS
              )}
              style={cohesiveSurfaceStyle()}
            />
            {saveModalError && (
              <p className="mt-2 text-sm text-red-400">{saveModalError}</p>
            )}
            <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowSaveModal(false);
                  setSaveModalError(null);
                }}
                disabled={saving}
                className={cn(
                  "inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-medium text-foreground hover:border-[#a855f7]/30 transition-colors disabled:opacity-60",
                  COHESIVE_CONTROL_SURFACE_CLASS
                )}
                style={cohesiveSurfaceStyle()}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2.5 text-sm font-semibold text-emerald-400 hover:bg-emerald-500/25 transition-colors disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Save className="size-4" />
                )}
                Save to Supabase
              </button>
            </div>
          </div>
        </div>
      )}

      {showRenameModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="rename-set-dialog-title"
        >
          <button
            type="button"
            aria-label="Close dialog"
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => {
              if (!renaming) {
                setShowRenameModal(false);
                setRenameModalError(null);
              }
            }}
          />
          <div className={cn("relative w-full max-w-sm p-6 shadow-2xl", COHESIVE_CARD_CLASS)} style={cohesiveCardStyle()}>
            <h2
              id="rename-set-dialog-title"
              className="text-lg font-semibold text-foreground"
            >
              Rename setlist
            </h2>
            <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
              Update the name shown in the header
              {loadedSetlistId ? " and in Supabase" : ""}.
            </p>
            <input
              ref={renameNameInputRef}
              type="text"
              value={renameModalName}
              onChange={(e) => {
                setRenameModalName(e.target.value);
                setRenameModalError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !renaming) void handleRename();
              }}
              placeholder="Setlist name"
              disabled={renaming}
              className={cn(
                "mt-4 w-full rounded-xl px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-[#a855f7]/60 focus:ring-2 focus:ring-[#a855f7]/20 disabled:opacity-60",
                COHESIVE_CONTROL_SURFACE_CLASS
              )}
              style={cohesiveSurfaceStyle()}
            />
            {renameModalError && (
              <p className="mt-2 text-sm text-red-400">{renameModalError}</p>
            )}
            <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowRenameModal(false);
                  setRenameModalError(null);
                }}
                disabled={renaming}
                className={cn(
                  "inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-medium text-foreground hover:border-[#a855f7]/30 transition-colors disabled:opacity-60",
                  COHESIVE_CONTROL_SURFACE_CLASS
                )}
                style={cohesiveSurfaceStyle()}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleRename()}
                disabled={renaming}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#a855f7]/40 bg-[#a855f7]/15 px-4 py-2.5 text-sm font-semibold text-[#c084fc] hover:bg-[#a855f7]/25 transition-colors disabled:opacity-60"
              >
                {renaming ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Pencil className="size-4" />
                )}
                Save name
              </button>
            </div>
          </div>
        </div>
      )}

      {showNewSetConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-set-dialog-title"
        >
          <button
            type="button"
            aria-label="Close dialog"
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setShowNewSetConfirm(false)}
          />
          <div className={cn("relative w-full max-w-sm p-6 shadow-2xl", COHESIVE_CARD_CLASS)} style={cohesiveCardStyle()}>
            <h2
              id="new-set-dialog-title"
              className="text-lg font-semibold text-foreground"
            >
              Start a new set?
            </h2>
            <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
              This will clear your current setlist
              {setlistName.trim() ? ` "${setlistName.trim()}"` : ""} with{" "}
              {tracks.length} {tracks.length === 1 ? "track" : "tracks"}. Unsaved
              changes will be lost.
            </p>
            <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewSetConfirm(false)}
                className={cn(
                  "inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-medium text-foreground hover:border-[#a855f7]/30 transition-colors",
                  COHESIVE_CONTROL_SURFACE_CLASS
                )}
                style={cohesiveSurfaceStyle()}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmNewSet}
                className="inline-flex items-center justify-center rounded-xl border border-red-500/40 bg-red-500/15 px-4 py-2.5 text-sm font-semibold text-red-400 hover:bg-red-500/25 transition-colors"
              >
                Clear &amp; Start New
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
