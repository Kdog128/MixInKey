"use client";

import { useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Disc3, Download, FileSpreadsheet, ListMusic, ShoppingCart, Usb, X, type LucideIcon } from "lucide-react";
import { toast } from "@/components/ui/toast";
import { SpotifyExport } from "@/components/prep/spotify-export";
import { useExportSettings } from "@/components/prep/use-export-settings";
import { BEATPORT_LIMIT, toBuy } from "@/lib/export/buy-list";
import { exportList } from "@/lib/export/formats";
import type { ExportFile, ExportFormat, ExportSettings, ExportTrack } from "@/lib/export/model";
import { filePathFor } from "@/lib/export/paths";
import type { Track } from "@/lib/track";
import { COHESIVE_CARD_CLASS, EYEBROW_CLASS, FIELD_CLASS, SECONDARY_BUTTON_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** What the library scan knows about a track: in the DJ's folder (and where), or not; null before a scan. */
export type OwnedLookup = (track: Track) => { owned: boolean; path: string | null } | null;

/** Tracks in play order as the export model wants them. */
export function toExportTracks(tracks: readonly Track[], lookup: OwnedLookup): ExportTrack[] {
  return tracks.map((track, i) => {
    const found = lookup(track);
    return { ...track, position: i + 1, owned: found?.owned ?? null, libraryPath: found?.path ?? null };
  });
}

/** One thing the dialog can export: the set, the pool, the planner's working set. */
export interface ExportSource {
  id: string;
  label: string;
  tracks: ExportTrack[];
}

const FORMATS: { format: ExportFormat; label: string; hint: (toBuy: number) => string; icon: LucideIcon }[] = [
  { format: "rekordbox", label: "Rekordbox XML", hint: () => "A playlist for Rekordbox, with BPM, key and file paths", icon: Disc3 },
  { format: "m3u8", label: "M3U8 playlist", hint: () => "Rekordbox, Serato, Traktor, VLC", icon: ListMusic },
  { format: "csv", label: "CSV, all fields", hint: () => "Every field, for a spreadsheet", icon: FileSpreadsheet },
  { format: "buylist-html", label: "Buy list", hint: (n) => `${n} to buy, as a page of Beatport search links`, icon: ShoppingCart },
  { format: "buylist-csv", label: "Buy list CSV", hint: (n) => `The same ${n}, as a spreadsheet`, icon: ShoppingCart },
];

function download(file: ExportFile) {
  const url = URL.createObjectURL(new Blob([file.text], { type: `${file.mime};charset=utf-8` }));
  const link = Object.assign(document.createElement("a"), { href: url, download: file.filename });
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * "Export": the set (or pool) as Rekordbox XML, M3U8, a CSV with every
 * field, or a Beatport buy list of what the DJ doesn't own — built in the
 * browser from the DJ's export settings (library folder, filename pattern,
 * DJ name; saved per visitor). Tracks the library scan found keep their
 * real file path. With Spotify connected (Phase 7) it also sends the list to
 * a Spotify playlist (`spotify-export.tsx`). Used on the gig page's Prep
 * section and the Set Planner.
 */
export function ExportButton({ name, sources, onExported, className }: { name: string; sources: ExportSource[]; onExported?: (format: ExportFormat) => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const empty = sources.every((s) => s.tracks.length === 0);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger disabled={empty} className={cn(SECONDARY_BUTTON_CLASS, "disabled:opacity-40", className)} style={cohesiveSurfaceStyle()}>
        <Download className="size-4" />
        Export
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-[150] bg-black/70 backdrop-blur-sm" />
        <Dialog.Popup
          className={cn(
            COHESIVE_CARD_CLASS,
            "fixed left-1/2 top-1/2 z-[160] flex max-h-[calc(100dvh-2rem)] w-[min(40rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto bg-popover p-5 shadow-2xl outline-none sm:p-6"
          )}
          style={cohesiveCardStyle()}
        >
          {open && <ExportPanel name={name} sources={sources} onExported={onExported} />}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ExportPanel({ name, sources, onExported }: { name: string; sources: ExportSource[]; onExported?: (format: ExportFormat) => void }) {
  const settings = useExportSettings();
  const [sourceId, setSourceId] = useState(sources.find((s) => s.tracks.length > 0)?.id ?? sources[0]?.id);
  const source = sources.find((s) => s.id === sourceId) ?? sources[0];
  const tracks = source?.tracks ?? [];
  const scanned = tracks.some((t) => t.owned != null);
  const buy = toBuy(tracks).length;
  const real = tracks.filter((t) => t.libraryPath).length;
  const invalid = Object.keys(settings.errors).length > 0;

  function exportAs(format: ExportFormat) {
    const file = exportList(format, { name, tracks }, settings.settings);
    download(file);
    onExported?.(format);
    toast({ title: "Downloaded", description: file.filename });
  }

  return (
    <>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <Dialog.Title className="text-lg font-semibold text-foreground">Export {name}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Built in your browser from your settings below. {scanned ? `${real} of ${tracks.length} tracks use the real file from your library scan; the rest follow the filename pattern.` : "Scan your music folder in Prep and tracks you own keep their real file path."}
          </Dialog.Description>
        </div>
        <Dialog.Close aria-label="Close" className="flex size-8 flex-shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground">
          <X className="size-4" />
        </Dialog.Close>
      </div>

      {sources.length > 1 && (
        <div role="radiogroup" aria-label="What to export" className="mb-4 flex gap-1 rounded-xl border border-border p-1" style={cohesiveSurfaceStyle()}>
          {sources.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={s.id === source?.id}
              onClick={() => setSourceId(s.id)}
              disabled={s.tracks.length === 0}
              className={cn(
                "flex-1 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-40",
                s.id === source?.id ? "bg-[#a855f7]/20 text-[#e9d5ff]" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {s.label} · {s.tracks.length}
            </button>
          ))}
        </div>
      )}

      <SettingsFields state={settings} preview={tracks.find((t) => !t.libraryPath) ?? tracks[0] ?? null} />

      <h3 className={cn(EYEBROW_CLASS, "mt-5 mb-2")}>Download</h3>
      <ul className="grid gap-2 sm:grid-cols-2">
        {FORMATS.map(({ format, label, hint, icon: Icon }) => {
          const nothingToBuy = format.startsWith("buylist") && buy === 0;
          return (
            <li key={format} className={format === "rekordbox" ? "sm:col-span-2" : undefined}>
              <button
                type="button"
                onClick={() => exportAs(format)}
                disabled={invalid || tracks.length === 0 || nothingToBuy}
                className={cn(
                  "flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                  format === "rekordbox"
                    ? "border-[#a855f7]/50 bg-[#a855f7]/15 hover:bg-[#a855f7]/25"
                    : "border-border hover:border-[#a855f7]/40 hover:bg-[#a855f7]/10"
                )}
              >
                <Icon className={cn("size-5 flex-shrink-0", format === "rekordbox" ? "text-[#d8b4fe]" : "text-[#c084fc]")} />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-foreground">{label}</span>
                  <span className="block text-xs text-muted-foreground">{nothingToBuy ? "You own every track" : hint(buy)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
        {!scanned && "No library scan yet, so the buy list has every track. "}
        {BEATPORT_LIMIT}
      </p>

      <SpotifyExport key={source?.id} name={name} sourceLabel={source?.label ?? "Tracks"} tracks={tracks} />

      <div className="mt-5 flex gap-3 rounded-xl border border-border/70 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground" style={cohesiveSurfaceStyle()}>
        <Usb className="mt-0.5 size-4 flex-shrink-0 text-[#c084fc]" />
        <p>
          <span className="font-semibold text-foreground">Getting it onto the XDJ-XZ:</span> in Rekordbox, load the XML through its rekordbox xml view (Preferences → Advanced → Database → rekordbox xml, or File → Import; names vary by version), import the playlist, then export it to your USB drive. The XDJ-XZ reads Rekordbox’s USB database, not M3U files. Rekordbox finds tracks by file path: if a path doesn’t match, it shows the track as missing until you relocate it.
        </p>
      </div>
    </>
  );
}

const TOKENS = ["{artist}", "{title}", "{mix}", "{bpm}", "{key}"];

function SettingsFields({ state, preview }: { state: ReturnType<typeof useExportSettings>; preview: ExportTrack | null }) {
  const { draft, errors, update, saved, isDefault, settings } = state;
  const field = (key: keyof ExportSettings, label: string, hint: string, placeholder: string) => (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-foreground">{label}</span>
      <input
        value={draft[key]}
        onChange={(e) => update({ [key]: e.target.value })}
        placeholder={placeholder}
        spellCheck={false}
        aria-invalid={errors[key] ? true : undefined}
        className={cn(FIELD_CLASS, "font-mono text-xs", errors[key] && "border-red-500/60")}
      />
      <span className={cn("text-[11px]", errors[key] ? "text-red-400" : "text-muted-foreground")}>{errors[key] ?? hint}</span>
    </label>
  );
  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="mb-2 flex w-full items-baseline justify-between gap-3">
        <span className={EYEBROW_CLASS}>Rekordbox settings</span>
        <span className="text-[11px] text-muted-foreground">{saved === "saving" ? "Saving…" : saved === "server" ? "Saved for you" : "Saved in this browser"}</span>
      </legend>
      {field(
        "libraryPath",
        "Library folder",
        isDefault ? "Set this to your music folder's full path; browsers can't read it for you." : "Your music folder's full path, as Rekordbox sees it.",
        "/Users/you/Music"
      )}
      {field("filenamePattern", "Filename pattern", `For tracks the library scan didn't find. Tokens: ${TOKENS.join(" ")}`, "{artist} - {title} ({mix}).mp3")}
      {field("djName", "DJ name", "Names the Rekordbox folder the playlist goes in, and the buy list.", "DJ KYN")}
      {preview && (
        <p className="truncate rounded-lg bg-black/30 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground" title={filePathFor(preview, settings)}>
          <span className="text-foreground/70">#{preview.position}</span> {filePathFor(preview, settings)}
        </p>
      )}
    </fieldset>
  );
}
