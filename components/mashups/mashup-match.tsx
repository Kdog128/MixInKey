"use client";

import { useState } from "react";
import { Check, ExternalLink, Loader2, Music, Plus, SlidersVertical } from "lucide-react";
import { getKeyCompatStyle } from "@/lib/camelot";
import { formatSemitones } from "@/lib/key-shift";
import { saveIdea } from "@/lib/mashups/client";
import { PART_LABEL, storableImage, type FindResult, type IdeaTrack, type MashupIdea, type MashupMatch, type MashupTrack, type Part } from "@/lib/mashups/model";
import { COHESIVE_INNER_CARD_CLASS, FIELD_CLASS, SECONDARY_BUTTON_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Where an idea can be saved: the visitor's gigs and saved sets. */
export interface SaveTargets {
  gigs: Array<{ id: string; name: string }>;
  sets: Array<{ id: string; name: string }>;
  /** `gig:<id>` or `set:<id>` to preselect (the finder opened from a gig). */
  initial: string | null;
}

const CHIP_CLASS = "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-[3px] text-[10px] font-semibold leading-none";
const NEUTRAL_CHIP_CLASS = cn(CHIP_CLASS, "border-border bg-zinc-950/60 text-muted-foreground");
const LINK_CLASS = "inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-[#c084fc]";

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "±0");

export function Artwork({ track, className }: { track: Pick<MashupTrack, "image" | "title">; className?: string }) {
  return track.image ? (
    // eslint-disable-next-line @next/next/no-img-element -- artwork from Spotify or the mock catalog, like the rest of the app
    <img src={track.image} alt="" className={cn("size-12 flex-shrink-0 rounded-lg object-cover", className)} />
  ) : (
    <span className={cn("flex size-12 flex-shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-muted-foreground", className)}>
      <Music className="size-4" />
    </span>
  );
}

export function PartChip({ part }: { part: Part | null }) {
  if (!part) return null;
  const vocal = part === "acapella" || part === "vocal_mix" || part === "vocal_track";
  return (
    <span className={cn(CHIP_CLASS, vocal ? "border-[#a855f7]/35 bg-[#a855f7]/10 text-[#c084fc]" : "border-sky-400/30 bg-sky-400/10 text-sky-300")}>
      {PART_LABEL[part]}
    </span>
  );
}

function KeyChip({ fit }: { fit: MashupMatch["key"] }) {
  const style = getKeyCompatStyle(fit.type);
  const label = fit.type === "perfect" ? "Same key" : fit.type === "energy_boost" || fit.type === "energy_drop" ? "Adjacent key" : fit.label;
  return (
    <span
      className={CHIP_CLASS}
      style={{ color: style.color, backgroundColor: style.bg, borderColor: style.border }}
      title={fit.shift ? `Pitch the vocal ${formatSemitones(fit.shift.semitones)} (key lock on): ${label.toLowerCase()}` : undefined}
    >
      {fit.shift && <SlidersVertical className="size-3" aria-hidden />}
      {fit.shift ? `Vocal ${formatSemitones(fit.shift.semitones)} → ${fit.shift.key}` : label}
    </span>
  );
}

/** The idea for a match: the picked track and the match, each as the half it gives. */
function ideaFor(match: MashupMatch, result: FindResult): { instrumental: IdeaTrack; vocal: IdeaTrack; key_shift: number | null } {
  const ready = match.versions.find((v) => v.kind === match.part);
  const other: IdeaTrack = {
    ...match.track,
    image: storableImage(match.track.image),
    ...(ready ? { spotify_id: ready.spotify_id, title: ready.title, artist: ready.artist } : {}),
    part: match.part,
  };
  const { spotify_id, title, artist, bpm, camelot, image } = result.seed;
  const picked: IdeaTrack = { spotify_id, title, artist, bpm, camelot, image: storableImage(image), part: null };
  return {
    instrumental: result.want === "vocals" ? picked : other,
    vocal: result.want === "vocals" ? other : picked,
    key_shift: match.key.shift?.semitones ?? null,
  };
}

/** One candidate: the track, why it fits, where to get the part, and saving it as an idea. */
export function MashupMatchRow({
  match,
  result,
  targets,
  savedIds,
  onSaved,
}: {
  match: MashupMatch;
  result: FindResult;
  targets: SaveTargets;
  /** Ideas that exist now; a removed idea turns this row back into "Save idea". */
  savedIds: ReadonlySet<string>;
  onSaved: (idea: MashupIdea) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<MashupIdea | null>(null);
  const saved = lastSaved && savedIds.has(lastSaved.id) ? lastSaved : null;

  return (
    <li className={cn(COHESIVE_INNER_CARD_CLASS, "flex flex-col gap-3 px-4 py-3")} style={cohesiveSurfaceStyle()}>
      <div className="flex items-start gap-3">
        <Artwork track={match.track} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{match.track.title}</p>
          <p className="truncate text-xs text-muted-foreground">
            {match.track.artist} · {match.track.bpm} BPM · {match.track.camelot}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <PartChip part={match.part} />
            <KeyChip fit={match.key} />
            <span className={NEUTRAL_CHIP_CLASS}>{signed(match.bpm_gap)} BPM</span>
            {match.genres.slice(0, 2).map((g) => (
              <span key={g} className={NEUTRAL_CHIP_CLASS}>
                {g}
              </span>
            ))}
            {match.energy != null && <span className={NEUTRAL_CHIP_CLASS}>Energy {Math.round(match.energy * 100)}</span>}
          </div>
        </div>
        <span className="flex flex-shrink-0 flex-col items-end">
          <span className="font-mono text-base font-semibold text-foreground">{match.score}</span>
          <span className="text-[10px] text-muted-foreground">fit</span>
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {match.versions.map((v) => (
          <a key={v.spotify_id} href={v.url} target="_blank" rel="noreferrer" className={LINK_CLASS}>
            {PART_LABEL[v.kind]} on Spotify
            <ExternalLink className="size-3" />
          </a>
        ))}
        <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          Beatport:
          {match.beatport.map((link) => (
            <a key={link.kind} href={link.url} target="_blank" rel="noreferrer" className={LINK_CLASS} aria-label={`Search Beatport for the ${PART_LABEL[link.kind].toLowerCase()}`}>
              {PART_LABEL[link.kind]}
              <ExternalLink className="size-3" />
            </a>
          ))}
        </span>
        <span className="ml-auto">
          {saved ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400" role="status">
              <Check className="size-3.5" />
              Saved to {saved.gig_name ?? saved.setlist_name}
            </span>
          ) : (
            !saving && (
              <button type="button" onClick={() => setSaving(true)} className={cn(SECONDARY_BUTTON_CLASS, "h-8 px-3 text-xs")} style={cohesiveSurfaceStyle()}>
                <Plus className="size-3.5" />
                Save idea
              </button>
            )
          )}
        </span>
      </div>

      {saving && !saved && (
        <SaveIdeaForm
          targets={targets}
          label={match.track.title}
          onCancel={() => setSaving(false)}
          onSave={async (target, note) => {
            const idea = await saveIdea({ ...ideaFor(match, result), ...target, note });
            setSaving(false);
            setLastSaved(idea);
            onSaved(idea);
          }}
        />
      )}
    </li>
  );
}

function SaveIdeaForm({
  targets,
  label,
  onCancel,
  onSave,
}: {
  targets: SaveTargets;
  label: string;
  onCancel: () => void;
  onSave: (target: { gig_id?: string; setlist_id?: string }, note: string) => Promise<void>;
}) {
  const [target, setTarget] = useState(targets.initial ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const none = targets.gigs.length === 0 && targets.sets.length === 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const [kind, id] = target.split(":");
    if (!id) return setError("Pick a gig or a set");
    setBusy(true);
    setError(null);
    try {
      await onSave(kind === "gig" ? { gig_id: id } : { setlist_id: id }, note.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the idea");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} aria-label={`Save ${label} as an idea`} className="flex flex-col gap-2 border-t border-border/60 pt-3 sm:flex-row sm:items-end">
      {none ? (
        <p className="flex-1 text-xs text-muted-foreground">Make a gig or save a set first, then save ideas to it.</p>
      ) : (
        <>
          <label className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">Save to</span>
            <select value={target} onChange={(e) => setTarget(e.target.value)} className={FIELD_CLASS}>
              <option value="">Pick a gig or a set</option>
              {targets.gigs.length > 0 && (
                <optgroup label="Gigs">
                  {targets.gigs.map((g) => (
                    <option key={g.id} value={`gig:${g.id}`}>
                      {g.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {targets.sets.length > 0 && (
                <optgroup label="Saved sets">
                  {targets.sets.map((s) => (
                    <option key={s.id} value={`set:${s.id}`}>
                      {s.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          <label className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">Note (optional)</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. over the second drop" className={FIELD_CLASS} />
          </label>
        </>
      )}
      <div className="flex items-center gap-2">
        {!none && (
          <button type="submit" disabled={busy} className={cn(SECONDARY_BUTTON_CLASS, "h-9 px-3 text-xs")} style={cohesiveSurfaceStyle()}>
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
            Save
          </button>
        )}
        <button type="button" onClick={onCancel} className="h-9 px-2 text-xs font-medium text-muted-foreground hover:text-foreground">
          Cancel
        </button>
      </div>
      {error && <p className="text-xs text-red-400 sm:basis-full">{error}</p>}
    </form>
  );
}
